import {
  AUTHORITY_PORTALS,
  createAuthorityInquiry,
  validateAuthorityResponse
} from "../../src/integration/authorityChainContract.mjs";
import { createVerifiedUidPrincipal, assertSameUid } from "./uidIdentityContract.mjs";

const fail = (message, code, status = 503) => {
  throw Object.assign(new Error(message), { code, status });
};
const clean = value => typeof value === "string" ? value.trim() : "";

/**
 * Builds one server-side, source-authorized authority-chain adapter.
 *
 * PCU context is read by Administrative Profiles. Authorization & Approvals
 * receives that validated Administrative Profiles context and evaluates it
 * against its own authoritative appointment/delegation records. The adapter
 * never reads portal stores directly or converts context into permission.
 */
export function createAuthorityChainAdapter(deps = {}) {
  return async function handleAuthorityInquiry(input = {}) {
    if (typeof deps.authorizeInquiry !== "function" ||
        typeof deps.recordInquiryAudit !== "function" ||
        typeof deps.authenticateRequester !== "function")
      fail("Verified UID authentication, inquiry authorization and audit services are required.", "AUTHORITY_ADAPTER_UNAVAILABLE");

    const verifiedAuthContext = await deps.authenticateRequester(input);
    const principal = createVerifiedUidPrincipal(verifiedAuthContext);
    if (input.requesterUid) assertSameUid(principal.uid, input.requesterUid);
    const inquiry = createAuthorityInquiry({ ...input, requesterUid: principal.uid });
    const authorization = await deps.authorizeInquiry({
      principal,
      requesterUid: inquiry.requesterUid,
      requesterPortal: inquiry.requesterPortal,
      sourcePortal: inquiry.sourcePortal,
      tenantId: inquiry.tenantId,
      subjectUid: inquiry.subjectUid,
      positionUid: inquiry.positionUid,
      actionKey: inquiry.actionKey,
      actionScope: inquiry.actionScope,
      actionRef: inquiry.actionRef,
      purpose: inquiry.purpose,
      correlationId: inquiry.correlationId
    });

    if (authorization?.allowed !== true) {
      await deps.recordInquiryAudit({
        ...inquiry,
        authenticatedUid: principal.uid,
        identityProvider: principal.identityProvider,
        outcome: "DENIED",
        sourceRecordRefs: [],
        decisionRef: null
      });
      fail("The source portal denied this purpose-specific inquiry.", "INQUIRY_FORBIDDEN", 403);
    }

    if (typeof deps.readContext !== "function")
      fail("The source portal context reader is unavailable.", "SOURCE_CONTEXT_UNAVAILABLE");

    const sourceResult = await deps.readContext({
      sourcePortal: inquiry.sourcePortal,
      principal,
      requesterUid: inquiry.requesterUid,
      tenantId: inquiry.tenantId,
      subjectUid: inquiry.subjectUid,
      positionUid: inquiry.positionUid,
      purpose: inquiry.purpose,
      requestedFields: inquiry.requestedFields
    });
    const contextResponse = {
      contractVersion: inquiry.contractVersion,
      sourcePortal: inquiry.sourcePortal,
      requesterUid: inquiry.requesterUid,
      tenantId: inquiry.tenantId,
      subjectUid: inquiry.subjectUid,
      ...(inquiry.positionUid ? { positionUid: inquiry.positionUid } : {}),
      ...(inquiry.actionKey ? { actionKey: inquiry.actionKey } : {}),
      ...(inquiry.actionScope ? { actionScope: inquiry.actionScope } : {}),
      ...(inquiry.actionRef ? { actionRef: inquiry.actionRef } : {}),
      purpose: inquiry.purpose,
      correlationId: inquiry.correlationId,
      evaluatedAt: (deps.now?.() || new Date()).toISOString(),
      responseType: "CONTEXT",
      recordRefs: sourceResult?.recordRefs,
      data: sourceResult?.data,
      permissionsActivated: false,
      grantedClaims: []
    };
    const validatedContext = validateAuthorityResponse(contextResponse, inquiry, {
      now: deps.now?.() || new Date(),
      maxAgeMs: deps.maxAgeMs
    });
    let matchingAppointmentLinks = [];

    if (inquiry.requesterPortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS) {
      const subjectLinks = validatedContext.data.subjectIdentityLinks;
      const subjectLink = Array.isArray(subjectLinks) ? subjectLinks.find(link =>
        link?.uid === inquiry.subjectUid &&
        link?.identityProvider === "FIREBASE_AUTH" &&
        link?.identityVerified === true &&
        link?.tenantId === inquiry.tenantId &&
        link?.permissionsActivated === false &&
        Array.isArray(link?.grantedClaims) && link.grantedClaims.length === 0 &&
        validatedContext.recordRefs.includes(clean(link?.recordRef))
      ) : null;
      if (!subjectLink)
        fail("Authorization & Approvals requires an exact, tenant-scoped Administrative Profiles UID identity link for the subject.", "SUBJECT_UID_UNRESOLVED", 403);

      const appointmentLinks = validatedContext.data.appointmentIdentityLinks;
      matchingAppointmentLinks = Array.isArray(appointmentLinks) ? appointmentLinks.filter(item => {
        const binding = item?.binding;
        return item?.resolved === true &&
          binding?.bindingValidated === true &&
          binding?.tenantId === inquiry.tenantId &&
          binding?.positionUid === inquiry.positionUid &&
          binding?.personUid === inquiry.subjectUid &&
          clean(binding?.appointmentUid) &&
          clean(binding?.appointmentStatus) &&
          binding?.permissionsActivated === false &&
          binding?.authorityActivated === false &&
          Array.isArray(binding?.grantedClaims) && binding.grantedClaims.length === 0 &&
          clean(binding?.positionSourceRef) &&
          clean(binding?.personSourceRef) &&
          clean(binding?.personRef) &&
          clean(binding?.appointmentSourceRef) &&
          clean(binding?.appointmentLetterDocumentUid) &&
          clean(binding?.appointmentLetterSourceRef) &&
          clean(binding?.positionAuthorityContextRef) &&
          validatedContext.recordRefs.includes(clean(binding.positionSourceRef)) &&
          validatedContext.recordRefs.includes(clean(binding.personSourceRef)) &&
          validatedContext.recordRefs.includes(clean(binding.personRef)) &&
          validatedContext.recordRefs.includes(clean(binding.appointmentSourceRef)) &&
          validatedContext.recordRefs.includes(clean(binding.appointmentLetterSourceRef)) &&
          validatedContext.recordRefs.includes(clean(binding.positionAuthorityContextRef));
      }) : null;
      const delegationLinks = Array.isArray(validatedContext.data.authorityContext?.delegationContext)
        ? validatedContext.data.authorityContext.delegationContext.filter(item =>
            item?.delegateUid === inquiry.subjectUid &&
            (!clean(item?.positionUid) || clean(item.positionUid) === inquiry.positionUid) &&
            clean(item?.sourceRef) &&
            validatedContext.recordRefs.includes(clean(item.sourceRef))
          )
        : [];
      if (!matchingAppointmentLinks?.length && !delegationLinks.length)
        fail("Authorization & Approvals requires either a source-linked current appointment or a source-linked delegation for this exact Position UID and Firebase Person UID.", "SUBJECT_POSITION_APPOINTMENT_OR_DELEGATION_UNRESOLVED", 403);
    }

    let result = validatedContext;
    let outcome = "CONTEXT_RETURNED";
    let decisionRef = null;
    let sourceRecordRefs = [...validatedContext.recordRefs];

    if (inquiry.requesterPortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS) {
      if (inquiry.sourcePortal !== AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES)
        fail("Authorization & Approvals must receive context through Administrative Profiles.", "INVALID_AUTHORITY_CHAIN");
      if (typeof deps.evaluateAuthorization !== "function")
        fail("Authorization & Approvals decision service is unavailable.", "AUTHORIZATION_SERVICE_UNAVAILABLE");

      const decision = await deps.evaluateAuthorization({
        inquiry,
        principal,
        subjectIdentityLink: validatedContext.data.subjectIdentityLinks.find(link => link.uid === inquiry.subjectUid),
        positionAppointmentLinks: matchingAppointmentLinks.map(item => item.binding),
        positionUid: inquiry.positionUid,
        authorityContext: validatedContext.data,
        authorityContextRecordRefs: validatedContext.recordRefs
      });
      if (!["ALLOW", "DENY", "INDETERMINATE"].includes(decision?.decision) ||
          !clean(decision?.decisionRef) ||
          !Array.isArray(decision?.recordRefs) ||
          decision.recordRefs.length === 0 ||
          decision.recordRefs.some(ref => !clean(ref)))
        fail("Authorization & Approvals must return a referenced, explicit decision.", "INVALID_AUTHORIZATION_DECISION");

      decisionRef = clean(decision.decisionRef);
      outcome = decision.decision;
      sourceRecordRefs = [...new Set([...validatedContext.recordRefs, ...decision.recordRefs])];
      result = Object.freeze({
        contractVersion: inquiry.contractVersion,
        responseType: "AUTHORITY_EVALUATION",
        contextSourcePortal: validatedContext.sourcePortal,
        decisionPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
        requesterUid: inquiry.requesterUid,
        tenantId: inquiry.tenantId,
        subjectUid: inquiry.subjectUid,
        positionUid: inquiry.positionUid,
        actionKey: inquiry.actionKey,
        actionScope: inquiry.actionScope,
        actionRef: inquiry.actionRef,
        purpose: inquiry.purpose,
        correlationId: inquiry.correlationId,
        contextRecordRefs: validatedContext.recordRefs,
        decisionRecordRefs: Object.freeze([...decision.recordRefs]),
        decision: decision.decision,
        decisionRef,
        permissionsActivated: false,
        grantedClaims: Object.freeze([])
      });
    }

    // Audit metadata and source lineage only; never persist protected context data.
    await deps.recordInquiryAudit({
      ...inquiry,
      authenticatedUid: principal.uid,
      identityProvider: principal.identityProvider,
      outcome,
      sourceRecordRefs,
      decisionRef
    });
    return result;
  };
}
