import {
  AUTHORITY_PORTALS,
  createAuthorityInquiry,
  validateAuthorityResponse
} from "../../src/integration/authorityChainContract.mjs";

const fail = (message, code, status = 503) => {
  throw Object.assign(new Error(message), { code, status });
};

/**
 * Builds one server-side, source-authorized inquiry adapter.
 *
 * All I/O and institutional authorization are injected by the owning Gateway
 * route. This function never trusts browser-supplied roles, reads a portal's
 * private store directly, or turns a context response into permission.
 */
export function createAuthorityChainAdapter(deps = {}) {
  return async function handleAuthorityInquiry(input = {}) {
    if (typeof deps.authorizeInquiry !== "function" ||
        typeof deps.recordInquiryAudit !== "function")
      fail("Authority inquiry authorization and audit services are required.", "AUTHORITY_ADAPTER_UNAVAILABLE");

    const inquiry = createAuthorityInquiry(input);
    const authorization = await deps.authorizeInquiry({
      requesterUid: inquiry.requesterUid,
      requesterPortal: inquiry.requesterPortal,
      sourcePortal: inquiry.sourcePortal,
      tenantId: inquiry.tenantId,
      subjectUid: inquiry.subjectUid,
      purpose: inquiry.purpose,
      correlationId: inquiry.correlationId
    });

    if (authorization?.allowed !== true) {
      await deps.recordInquiryAudit({
        ...inquiry,
        outcome: "DENIED",
        sourceRecordRefs: [],
        decisionRef: null
      });
      fail("The source portal denied this purpose-specific inquiry.", "INQUIRY_FORBIDDEN", 403);
    }

    let response;
    if (inquiry.sourcePortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS) {
      if (typeof deps.evaluateAuthorization !== "function")
        fail("Authorization & Approvals decision service is unavailable.", "AUTHORIZATION_SERVICE_UNAVAILABLE");
      const result = await deps.evaluateAuthorization(inquiry);
      response = {
        contractVersion: inquiry.contractVersion,
        sourcePortal: inquiry.sourcePortal,
        requesterUid: inquiry.requesterUid,
        tenantId: inquiry.tenantId,
        subjectUid: inquiry.subjectUid,
        purpose: inquiry.purpose,
        correlationId: inquiry.correlationId,
        evaluatedAt: (deps.now?.() || new Date()).toISOString(),
        responseType: "AUTHORIZATION_DECISION",
        decision: result?.decision,
        decisionRef: result?.decisionRef,
        recordRefs: result?.recordRefs,
        data: { decision: result?.decision, decisionRef: result?.decisionRef },
        permissionsActivated: false,
        grantedClaims: []
      };
    } else {
      if (typeof deps.readContext !== "function")
        fail("The source portal context reader is unavailable.", "SOURCE_CONTEXT_UNAVAILABLE");
      const result = await deps.readContext({
        sourcePortal: inquiry.sourcePortal,
        requesterUid: inquiry.requesterUid,
        tenantId: inquiry.tenantId,
        subjectUid: inquiry.subjectUid,
        purpose: inquiry.purpose,
        requestedFields: inquiry.requestedFields
      });
      response = {
        contractVersion: inquiry.contractVersion,
        sourcePortal: inquiry.sourcePortal,
        requesterUid: inquiry.requesterUid,
        tenantId: inquiry.tenantId,
        subjectUid: inquiry.subjectUid,
        purpose: inquiry.purpose,
        correlationId: inquiry.correlationId,
        evaluatedAt: (deps.now?.() || new Date()).toISOString(),
        responseType: "CONTEXT",
        recordRefs: result?.recordRefs,
        data: result?.data,
        permissionsActivated: false,
        grantedClaims: []
      };
    }

    const validated = validateAuthorityResponse(response, inquiry, {
      now: deps.now?.() || new Date(),
      maxAgeMs: deps.maxAgeMs
    });

    // Audit metadata only; never persist the returned protected payload here.
    await deps.recordInquiryAudit({
      ...inquiry,
      outcome: validated.responseType === "AUTHORIZATION_DECISION" ? validated.decision : "CONTEXT_RETURNED",
      sourceRecordRefs: validated.recordRefs,
      decisionRef: validated.decisionRef || null
    });
    return validated;
  };
}
