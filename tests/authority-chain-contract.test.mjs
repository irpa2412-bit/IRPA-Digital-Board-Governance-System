import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTHORITY_CHAIN,
  AUTHORITY_CHAIN_RESPONSIBILITIES,
  AUTHORITY_CONNECTIONS,
  AUTHORITY_CONNECTION_DEFAULTS,
  AUTHORITY_CHAIN_CONTRACT_VERSION,
  AUTHORITY_PORTALS,
  createAuthorityInquiry,
  validateAuthorityResponse,
  isAuthorityConnectionEnabled
} from "../src/integration/authorityChainContract.mjs";

const baseInquiry = {
  requesterPortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
  sourcePortal: AUTHORITY_PORTALS.PCU,
  requesterUid: "staff-uid-1",
  tenantId: "irpa",
  subjectUid: "staff-uid-2",
  purpose: "Resolve current organisation and duty context",
  requestedFields: ["tenantId", "nodeRefs", "dutyRefs"],
  correlationId: "corr-001",
  requestedAt: "2026-12-29T10:00:00.000Z"
};
const baseResponse = {
  contractVersion: AUTHORITY_CHAIN_CONTRACT_VERSION,
  sourcePortal: AUTHORITY_PORTALS.PCU,
  responseType: "CONTEXT",
  requesterUid: "staff-uid-1",
  tenantId: "irpa",
  subjectUid: "staff-uid-2",
  purpose: baseInquiry.purpose,
  correlationId: baseInquiry.correlationId,
  evaluatedAt: "2026-12-29T10:00:01.000Z",
  recordRefs: ["pcuTenants/irpa/nodes/executive-directorate"],
  data: { tenantId: "irpa", nodeRefs: ["executive-directorate"] },
  permissionsActivated: false,
  grantedClaims: []
};

test("authority chain preserves the owner-selected order", () => {
  assert.deepEqual(AUTHORITY_CHAIN, ["PCU", "ADMINISTRATIVE_PROFILES", "AUTHORIZATION_APPROVALS"]);
});

test("authority chain implements the owner-defined generator, distributor and conduit responsibilities", () => {
  assert.equal(AUTHORITY_CHAIN_RESPONSIBILITIES.PCU.function, "POWER_GENERATOR");
  assert.equal(AUTHORITY_CHAIN_RESPONSIBILITIES.PCU.responsibility, "GENERATE_INSTITUTIONAL_AUTHORITY_CONTEXT");
  assert.equal(AUTHORITY_CHAIN_RESPONSIBILITIES.ADMINISTRATIVE_PROFILES.function, "POWER_DISTRIBUTOR");
  assert.equal(AUTHORITY_CHAIN_RESPONSIBILITIES.ADMINISTRATIVE_PROFILES.responsibility, "FAITHFULLY_DISTRIBUTE_VERIFIED_AUTHORITY_CONTEXT");
  assert.equal(AUTHORITY_CHAIN_RESPONSIBILITIES.AUTHORIZATION_APPROVALS.function, "AUTHORITY_CONDUIT");
  assert.equal(AUTHORITY_CHAIN_RESPONSIBILITIES.AUTHORIZATION_APPROVALS.responsibility, "CHANNEL_AUTHORITY_TO_ACTION_SPECIFIC_DECISIONS");
  for (const responsibility of Object.values(AUTHORITY_CHAIN_RESPONSIBILITIES)) assert.equal(responsibility.mayAlterUpstreamAuthority, false);
});
test("contracts allow only the three explicit authority-chain links", () => {
  assert.deepEqual(AUTHORITY_CONNECTIONS.map(x => x.id), [
    "PCU_TO_ADMINISTRATIVE_PROFILES",
    "ADMINISTRATIVE_PROFILES_TO_AUTHORIZATION_APPROVALS"
  ]);
  assert.throws(() => createAuthorityInquiry({
    ...baseInquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.PCU
  }), error => error.code === "INVALID_CHAIN_DIRECTION");
});
test("every authority connection defaults OFF", () => {
  assert.equal(AUTHORITY_CONNECTION_DEFAULTS.masterEnabled, false);
  for (const [key, value] of Object.entries(AUTHORITY_CONNECTION_DEFAULTS)) assert.equal(value, false, key);
  assert.equal("PCU_TO_AUTHORIZATION_APPROVALS" in AUTHORITY_CONNECTION_DEFAULTS, false);
});
test("creates a bounded inquiry with an explicit field allowlist", () => {
  const inquiry = createAuthorityInquiry(baseInquiry);
  assert.equal(inquiry.contractVersion, AUTHORITY_CHAIN_CONTRACT_VERSION);
  assert.equal(inquiry.connectionId, "PCU_TO_ADMINISTRATIVE_PROFILES");
  assert.deepEqual(inquiry.requestedFields, ["tenantId", "nodeRefs", "dutyRefs"]);
});
test("rejects a reverse or unapproved chain direction", () => {
  assert.throws(() => createAuthorityInquiry({ ...baseInquiry, requesterPortal: AUTHORITY_PORTALS.PCU, sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES }), e => e.code === "INVALID_CHAIN_DIRECTION");
});
test("rejects inquiries without a field allowlist", () => {
  assert.throws(() => createAuthorityInquiry({ ...baseInquiry, requestedFields: [] }), e => e.code === "INVALID_FIELD_ALLOWLIST");
});
test("validates a current PCU context response without granting authority", () => {
  const result = validateAuthorityResponse(baseResponse, {
    sourcePortal: AUTHORITY_PORTALS.PCU,
    requesterUid: baseInquiry.requesterUid,
    tenantId: baseInquiry.tenantId,
    requestedFields: baseInquiry.requestedFields,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId
  }, { now: new Date("2026-12-29T10:00:02.000Z") });
  assert.equal(result.responseType, "CONTEXT");
  assert.equal(result.permissionsActivated, false);
  assert.deepEqual(result.grantedClaims, []);
});
test("rejects a response from the wrong source", () => {
  assert.throws(() => validateAuthorityResponse(baseResponse, {
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requesterUid: baseInquiry.requesterUid,
    tenantId: baseInquiry.tenantId,
    requestedFields: baseInquiry.requestedFields,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId
  }, { now: new Date("2026-12-29T10:00:02.000Z") }), e => e.code === "SOURCE_MISMATCH");
});
test("rejects stale source context and requires fresh evaluation", () => {
  assert.throws(() => validateAuthorityResponse(baseResponse, {
    sourcePortal: AUTHORITY_PORTALS.PCU,
    requesterUid: baseInquiry.requesterUid,
    tenantId: baseInquiry.tenantId,
    requestedFields: baseInquiry.requestedFields,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId
  }, { now: new Date("2026-12-29T10:10:02.000Z"), maxAgeMs: 60_000 }), e => e.code === "STALE_AUTHORITY_RESPONSE");
});
test("rejects PCU context that attempts to issue claims or activate permissions", () => {
  assert.throws(() => validateAuthorityResponse({ ...baseResponse, permissionsActivated: true }, {
    sourcePortal: AUTHORITY_PORTALS.PCU,
    requesterUid: baseInquiry.requesterUid,
    tenantId: baseInquiry.tenantId,
    requestedFields: baseInquiry.requestedFields,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId
  }, { now: new Date("2026-12-29T10:00:02.000Z") }), e => e.code === "PRIVILEGE_ESCALATION");
});
test("rejects an Administrative Profiles context response masquerading as approval", () => {
  assert.throws(() => validateAuthorityResponse({
    ...baseResponse,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    responseType: "AUTHORIZATION_DECISION",
    decision: "ALLOW",
    decisionRef: "decision-1"
  }, {
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requesterUid: baseInquiry.requesterUid,
    tenantId: baseInquiry.tenantId,
    requestedFields: baseInquiry.requestedFields,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId
  }, { now: new Date("2026-12-29T10:00:02.000Z") }), e => e.code === "CONTEXT_IS_NOT_AUTHORITY");
});
test("Authorization & Approvals must return an explicit referenced decision", () => {
  const inquiry = {
    sourcePortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    requesterUid: "authorizer-uid",
    tenantId: "irpa",
    requestedFields: ["decision", "decisionRef"],
    subjectUid: "staff-uid-2",
    positionUid: "pcu-position-uid-ed",
    purpose: "Evaluate requested action",
    correlationId: "corr-auth-1"
  };
  const response = {
    ...baseResponse,
    sourcePortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    requesterUid: "authorizer-uid",
    responseType: "AUTHORIZATION_DECISION",
    subjectUid: inquiry.subjectUid,
    positionUid: inquiry.positionUid,
    purpose: inquiry.purpose,
    correlationId: inquiry.correlationId,
    decision: "ALLOW",
    decisionRef: "auth-decision-1",
    data: { decision: "ALLOW", decisionRef: "auth-decision-1" }
  };
  assert.equal(validateAuthorityResponse(response, inquiry, { now: new Date("2026-12-29T10:00:02.000Z") }).decisionRef, "auth-decision-1");
  assert.throws(() => validateAuthorityResponse({ ...response, decisionRef: "" }, inquiry, { now: new Date("2026-12-29T10:00:02.000Z") }), e => e.code === "INVALID_AUTHORIZATION_DECISION");
});
test("all six release gates are required before a connection can be enabled", () => {
  const complete = { masterEnabled: true, portalEnabled: true, contractCompatible: true, qualificationVerified: true, ownerReleaseAuthorized: true, dependenciesHealthy: true };
  assert.equal(isAuthorityConnectionEnabled(complete), true);
  for (const key of Object.keys(complete)) assert.equal(isAuthorityConnectionEnabled({ ...complete, [key]: false }), false, key);
  assert.equal(isAuthorityConnectionEnabled({ ...complete, ownerReleaseAuthorized: "true" }), false);
});

test("rejects a response that includes fields outside the requested allowlist", () => {
  assert.throws(() => validateAuthorityResponse({
    ...baseResponse,
    data: { tenantId: "irpa", privatePersonnelNotes: "not requested" }
  }, {
    sourcePortal: AUTHORITY_PORTALS.PCU,
    requesterUid: baseInquiry.requesterUid,
    tenantId: baseInquiry.tenantId,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId,
    requestedFields: baseInquiry.requestedFields
  }, { now: new Date("2026-12-29T10:00:02.000Z") }), e => e.code === "FIELD_ALLOWLIST_VIOLATION");
});
test("rejects a response evaluated for a different requester", () => {
  assert.throws(() => validateAuthorityResponse(baseResponse, {
    sourcePortal: AUTHORITY_PORTALS.PCU,
    requesterUid: "different-user",
    tenantId: baseInquiry.tenantId,
    subjectUid: baseInquiry.subjectUid,
    purpose: baseInquiry.purpose,
    correlationId: baseInquiry.correlationId,
    requestedFields: baseInquiry.requestedFields
  }, { now: new Date("2026-12-29T10:00:02.000Z") }), e => e.code === "REQUESTER_MISMATCH");
});

test("Authorization & Approvals requires a Position UID to identify the institutional capacity", () => {
  assert.throws(() => createAuthorityInquiry({
    ...baseInquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    positionUid: ""
  }), error => error.code === "POSITION_UID_REQUIRED");
});

test("rejects Administrative Profiles context returned for a different Position UID", () => {
  const inquiry = {
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requesterUid: "authorizer-uid",
    tenantId: "irpa",
    subjectUid: "staff-uid-2",
    positionUid: "pcu-position-uid-ed",
    purpose: "Evaluate requested action",
    correlationId: "corr-position-1",
    requestedFields: ["subjectIdentityLinks", "appointmentIdentityLinks"]
  };
  assert.throws(() => validateAuthorityResponse({
    ...baseResponse,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requesterUid: inquiry.requesterUid,
    subjectUid: inquiry.subjectUid,
    positionUid: "another-position-uid",
    purpose: inquiry.purpose,
    correlationId: inquiry.correlationId,
    data: { subjectIdentityLinks: [], appointmentIdentityLinks: [] }
  }, inquiry, { now: new Date("2026-12-29T10:00:02.000Z") }), error => error.code === "POSITION_UID_MISMATCH");
});
