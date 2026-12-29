/**
 * Versioned contract primitives for the institutional authority chain.
 *
 * This module is deliberately transport- and persistence-agnostic. It does not
 * read Firestore, issue permissions, make authority decisions, or activate a
 * portal connection. Runtime wiring belongs behind the separately authorized
 * source-portal and Gateway boundaries.
 */
export const AUTHORITY_CHAIN_CONTRACT_VERSION = "IRPA-AUTHORITY-CHAIN-V1";

export const AUTHORITY_PORTALS = Object.freeze({
  PCU: "PCU",
  ADMINISTRATIVE_PROFILES: "ADMINISTRATIVE_PROFILES",
  AUTHORIZATION_APPROVALS: "AUTHORIZATION_APPROVALS"
});

export const AUTHORITY_CHAIN = Object.freeze([
  AUTHORITY_PORTALS.PCU,
  AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
  AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS
]);

/** Owner-defined power-flow model: PCU generates authority, Administrative Profiles distribute it, and Authorization & Approvals channel it into controlled decisions. */
export const AUTHORITY_CHAIN_RESPONSIBILITIES = Object.freeze({
  [AUTHORITY_PORTALS.PCU]: Object.freeze({ function: "POWER_GENERATOR", responsibility: "GENERATE_INSTITUTIONAL_AUTHORITY_CONTEXT", mayAlterUpstreamAuthority: false }),
  [AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES]: Object.freeze({ function: "POWER_DISTRIBUTOR", responsibility: "FAITHFULLY_DISTRIBUTE_VERIFIED_AUTHORITY_CONTEXT", mayAlterUpstreamAuthority: false }),
  [AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS]: Object.freeze({ function: "AUTHORITY_CONDUIT", responsibility: "CHANNEL_AUTHORITY_TO_ACTION_SPECIFIC_DECISIONS", mayAlterUpstreamAuthority: false })
});

export const AUTHORITY_CONNECTIONS = Object.freeze([
  Object.freeze({ id: "PCU_TO_ADMINISTRATIVE_PROFILES", source: AUTHORITY_PORTALS.PCU, consumer: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES }),
  Object.freeze({ id: "ADMINISTRATIVE_PROFILES_TO_AUTHORIZATION_APPROVALS", source: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES, consumer: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS })
]);

export const AUTHORITY_CONNECTION_DEFAULTS = Object.freeze({
  masterEnabled: false,
  PCU_TO_ADMINISTRATIVE_PROFILES: false,
  ADMINISTRATIVE_PROFILES_TO_AUTHORIZATION_APPROVALS: false
});

const text = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code) => {
  throw Object.assign(new Error(message), { code });
};
const validPortal = value => Object.values(AUTHORITY_PORTALS).includes(value);
const validTimestamp = value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

export function createAuthorityInquiry(input = {}) {
  const requesterPortal = text(input.requesterPortal);
  const sourcePortal = text(input.sourcePortal);
  const requesterUid = text(input.requesterUid);
  const tenantId = text(input.tenantId);
  const subjectUid = text(input.subjectUid);
  const positionUid = text(input.positionUid);
  const actionKey = text(input.actionKey).toUpperCase();
  const actionScope = text(input.actionScope);
  const actionRef = text(input.actionRef);
  const purpose = text(input.purpose);
  const correlationId = text(input.correlationId);
  const requestedAt = validTimestamp(input.requestedAt || new Date().toISOString());

  if (!validPortal(requesterPortal) || !validPortal(sourcePortal))
    fail("Inquiry must identify known authority-chain portals.", "INVALID_PORTAL");
  const connection = AUTHORITY_CONNECTIONS.find(item => item.source === sourcePortal && item.consumer === requesterPortal);
  if (!connection) fail("No authority-chain contract permits this source/consumer direction.", "INVALID_CHAIN_DIRECTION");
  if (!requesterUid || !tenantId || !subjectUid || !purpose || !correlationId || !requestedAt)
    fail("Inquiry identity, subject, purpose, correlation ID and timestamp are required.", "INCOMPLETE_INQUIRY");
  if (requesterPortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS && !positionUid)
    fail("Authorization & Approvals inquiries must identify the PCU Position UID whose capacity is being evaluated.", "POSITION_UID_REQUIRED");
  if (requesterPortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS && (!actionKey || !actionScope || !actionRef))
    fail("Authorization & Approvals inquiries must identify the exact action, action scope and workflow record.", "ACTION_CONTEXT_REQUIRED");
  if (!Array.isArray(input.requestedFields) || input.requestedFields.length === 0 ||
      input.requestedFields.some(field => !text(field)))
    fail("Inquiry must request an explicit, non-empty field allowlist.", "INVALID_FIELD_ALLOWLIST");

  return Object.freeze({
    contractVersion: AUTHORITY_CHAIN_CONTRACT_VERSION,
    connectionId: connection.id,
    requesterPortal,
    sourcePortal,
    requesterUid,
    tenantId,
    subjectUid,
    positionUid: positionUid || null,
    ...(actionKey ? { actionKey } : {}),
    ...(actionScope ? { actionScope } : {}),
    ...(actionRef ? { actionRef } : {}),
    purpose,
    requestedFields: Object.freeze([...new Set(input.requestedFields.map(text))]),
    correlationId,
    requestedAt: requestedAt.toISOString()
  });
}

export function validateAuthorityResponse(response = {}, expected = {}, options = {}) {
  const sourcePortal = text(response.sourcePortal);
  const responseType = text(response.responseType);
  const expectedSourcePortal = text(expected.sourcePortal);
  const evaluatedAt = validTimestamp(response.evaluatedAt);
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const maxAgeMs = Number.isFinite(options.maxAgeMs) && options.maxAgeMs >= 0 ? options.maxAgeMs : 5 * 60 * 1000;

  if (response.contractVersion !== AUTHORITY_CHAIN_CONTRACT_VERSION)
    fail("Authority response contract version is missing or incompatible.", "CONTRACT_VERSION_MISMATCH");
  if (!validPortal(sourcePortal) || sourcePortal !== expectedSourcePortal)
    fail("Authority response source does not match the requested source.", "SOURCE_MISMATCH");
  if (response.requesterUid !== expected.requesterUid || !text(response.requesterUid))
    fail("Authority response requester does not match the authenticated inquiry actor.", "REQUESTER_MISMATCH");
  if (response.tenantId !== expected.tenantId || !text(response.tenantId))
    fail("Authority response tenant does not match the scoped inquiry.", "TENANT_MISMATCH");
  if (response.subjectUid !== expected.subjectUid || !text(response.subjectUid))
    fail("Authority response subject does not match the requested subject.", "SUBJECT_MISMATCH");
  if (expected.positionUid && response.positionUid !== expected.positionUid)
    fail("Authority response Position UID does not match the requested institutional capacity.", "POSITION_UID_MISMATCH");
  for (const key of ["actionKey","actionScope","actionRef"]) {
    if (expected[key] && response[key] !== expected[key])
      fail("Authority response " + key + " does not match the requested action context.", "ACTION_CONTEXT_MISMATCH");
  }
  if (response.purpose !== expected.purpose || !text(response.purpose))
    fail("Authority response purpose does not match the inquiry.", "PURPOSE_MISMATCH");
  if (!text(response.correlationId) || response.correlationId !== expected.correlationId)
    fail("Authority response correlation ID does not match the inquiry.", "CORRELATION_MISMATCH");
  if (!evaluatedAt || evaluatedAt.getTime() > now.getTime() + 30_000)
    fail("Authority response evaluation timestamp is invalid.", "INVALID_EVALUATION_TIME");
  if (now.getTime() - evaluatedAt.getTime() > maxAgeMs)
    fail("Authority response is stale and must be re-evaluated.", "STALE_AUTHORITY_RESPONSE");
  if (response.permissionsActivated !== false ||
      !Array.isArray(response.grantedClaims) || response.grantedClaims.length !== 0)
    fail("Authority context responses must never activate permissions or issue claims.", "PRIVILEGE_ESCALATION");
  if (!response.recordRefs || !Array.isArray(response.recordRefs) ||
      response.recordRefs.some(ref => !text(ref)))
    fail("Authority response must identify its source record references.", "MISSING_SOURCE_REFERENCES");
  if (!response.data || typeof response.data !== "object" || Array.isArray(response.data))
    fail("Authority response data must be a structured object.", "INVALID_RESPONSE_DATA");
  if (!Array.isArray(expected.requestedFields) || expected.requestedFields.length === 0 ||
      Object.keys(response.data).some(field => !expected.requestedFields.includes(field)))
    fail("Authority response contains fields outside the inquiry allowlist.", "FIELD_ALLOWLIST_VIOLATION");

  if (sourcePortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS) {
    if (responseType !== "AUTHORIZATION_DECISION" ||
        !["ALLOW", "DENY", "INDETERMINATE"].includes(response.decision) ||
        !text(response.decisionRef))
      fail("Authorization & Approvals must return a referenced, explicit decision.", "INVALID_AUTHORIZATION_DECISION");
  } else if (responseType !== "CONTEXT" || response.decision !== undefined || response.decisionRef !== undefined) {
    fail("PCU and Administrative Profiles may return context only, never an authorization decision.", "CONTEXT_IS_NOT_AUTHORITY");
  }

  return Object.freeze({
    contractVersion: response.contractVersion,
    sourcePortal,
    requesterUid: response.requesterUid,
    tenantId: response.tenantId,
    subjectUid: response.subjectUid,
    ...(response.positionUid ? { positionUid: response.positionUid } : {}),
    ...(response.actionKey ? { actionKey: response.actionKey } : {}),
    ...(response.actionScope ? { actionScope: response.actionScope } : {}),
    ...(response.actionRef ? { actionRef: response.actionRef } : {}),
    purpose: response.purpose,
    correlationId: response.correlationId,
    evaluatedAt: evaluatedAt.toISOString(),
    responseType,
    ...(responseType === "AUTHORIZATION_DECISION" ? { decision: response.decision, decisionRef: response.decisionRef } : {}),
    recordRefs: Object.freeze([...response.recordRefs]),
    data: Object.freeze({ ...response.data }),
    permissionsActivated: false,
    grantedClaims: Object.freeze([])
  });
}

export function isAuthorityConnectionEnabled(gates = {}) {
  return gates.masterEnabled === true &&
    gates.portalEnabled === true &&
    gates.contractCompatible === true &&
    gates.qualificationVerified === true &&
    gates.ownerReleaseAuthorized === true &&
    gates.dependenciesHealthy === true;
}
