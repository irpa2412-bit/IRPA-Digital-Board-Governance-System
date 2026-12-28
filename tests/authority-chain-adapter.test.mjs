import test from "node:test";
import assert from "node:assert/strict";
import { createAuthorityChainAdapter } from "../src/integration/authorityChainAdapter.mjs";
import { AUTHORITY_PORTALS } from "../src/integration/authorityChainContract.mjs";

const inquiry = {
  requesterPortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
  sourcePortal: AUTHORITY_PORTALS.PCU,
  requesterUid: "requester-1",
  tenantId: "irpa",
  subjectUid: "subject-1",
  purpose: "Resolve organisation context",
  requestedFields: ["nodeRefs", "dutyRefs"],
  correlationId: "corr-1",
  requestedAt: "2026-12-29T10:00:00.000Z"
};
const fixedNow = () => new Date("2026-12-29T10:00:02.000Z");
const authenticateRequester = async () => ({ verified: true, provider: "FIREBASE_AUTH", uid: "requester-1" });

test("PCU inquiry returns only source-authorized context and records metadata audit", async () => {
  const audits = [];
  let readPrincipal;
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async value => ({ allowed: value.requesterUid === "requester-1" }),
    readContext: async value => {
      readPrincipal = value.principal;
      return {
      recordRefs: ["pcuTenants/irpa/nodes/executive-directorate"],
      data: { nodeRefs: ["executive-directorate"], dutyRefs: [] }
    }; },
    recordInquiryAudit: async value => audits.push(value)
  });
  const result = await handle(inquiry);
  assert.equal(result.sourcePortal, AUTHORITY_PORTALS.PCU);
  assert.equal(readPrincipal.uid, "requester-1");
  assert.equal(readPrincipal.identityProvider, "FIREBASE_AUTH");
  assert.equal(result.permissionsActivated, false);
  assert.deepEqual(result.grantedClaims, []);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].outcome, "CONTEXT_RETURNED");
  assert.equal(audits[0].authenticatedUid, "requester-1");
  assert.equal(audits[0].identityProvider, "FIREBASE_AUTH");
  assert.equal("data" in audits[0], false);
});

test("source authorization denial is audited and prevents source reads", async () => {
  let reads = 0, audits = 0;
  const handle = createAuthorityChainAdapter({
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: false }),
    readContext: async () => { reads++; return { recordRefs: [], data: {} }; },
    recordInquiryAudit: async () => { audits++; }
  });
  await assert.rejects(handle(inquiry), error => error.code === "INQUIRY_FORBIDDEN" && error.status === 403);
  assert.equal(reads, 0);
  assert.equal(audits, 1);
});

test("context adapter rejects fields outside the inquiry allowlist", async () => {
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({
      recordRefs: ["pcuTenants/irpa"],
      data: { nodeRefs: [], privatePersonnelNotes: "not requested" }
    }),
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle(inquiry), error => error.code === "FIELD_ALLOWLIST_VIOLATION");
});

test("Authorization & Approvals evaluates the exact validated context received through Administrative Profiles", async () => {
  const audits = [];
  let evaluated;
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async value => ({
      allowed: value.requesterPortal === AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS &&
        value.sourcePortal === AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES
    }),
    readContext: async value => ({
      recordRefs: ["adminProfiles/personnel/subject-1", "PCU:ORG_NODE:executive-directorate"],
      data: { authorityContext: { nodeRef: "PCU:ORG_NODE:executive-directorate", mandateRef: "PCU:MANDATE:mandate-1" }, subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "adminProfiles/personnel/subject-1", permissionsActivated: false, grantedClaims: [] }] }
    }),
    evaluateAuthorization: async value => {
      evaluated = value;
      return {
        decision: "ALLOW",
        decisionRef: "auth-decision-1",
        recordRefs: ["appointments/appointment-1", "delegations/delegation-1"]
      };
    },
    recordInquiryAudit: async value => audits.push(value)
  });
  const result = await handle({
    ...inquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requestedFields: ["authorityContext", "subjectIdentityLinks"]
  });
  assert.deepEqual(evaluated.authorityContext, {
    authorityContext: { nodeRef: "PCU:ORG_NODE:executive-directorate", mandateRef: "PCU:MANDATE:mandate-1" }
  });
  assert.deepEqual(evaluated.authorityContextRecordRefs, [
    "adminProfiles/personnel/subject-1", "PCU:ORG_NODE:executive-directorate"
  ]);
  assert.equal(evaluated.principal.uid, "requester-1");
  assert.equal(evaluated.principal.identityProvider, "FIREBASE_AUTH");
  assert.equal(evaluated.subjectIdentityLink.uid, "subject-1");
  assert.equal(result.responseType, "AUTHORITY_EVALUATION");
  assert.equal(result.contextSourcePortal, AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES);
  assert.equal(result.decisionPortal, AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS);
  assert.equal(result.decision, "ALLOW");
  assert.equal(result.decisionRef, "auth-decision-1");
  assert.equal(result.permissionsActivated, false);
  assert.deepEqual(result.grantedClaims, []);
  assert.equal(audits[0].outcome, "ALLOW");
  assert.ok(audits[0].sourceRecordRefs.includes("PCU:ORG_NODE:executive-directorate"));
  assert.ok(audits[0].sourceRecordRefs.includes("appointments/appointment-1"));
  assert.equal("authorityContext" in audits[0], false);
});

test("Authorization & Approvals cannot bypass Administrative Profiles", async () => {
  const handle = createAuthorityChainAdapter({
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({ recordRefs: ["pcu-ref"], data: { authorityContext: {} } }),
    evaluateAuthorization: async () => ({ decision: "ALLOW", decisionRef: "d-1", recordRefs: ["a-1"] }),
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle({
    ...inquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.PCU,
    requestedFields: ["authorityContext"]
  }), error => error.code === "INVALID_CHAIN_DIRECTION");
});

test("authorization evaluation fails closed when its decision service is absent", async () => {
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({ recordRefs: ["admin-profile-ref"], data: { authorityContext: {}, subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "admin-profile-ref", permissionsActivated: false, grantedClaims: [] }] } }),
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle({
    ...inquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requestedFields: ["authorityContext", "subjectIdentityLinks"]
  }), error => error.code === "AUTHORIZATION_SERVICE_UNAVAILABLE");
});

test("audit failure prevents a response from being returned", async () => {
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({ recordRefs: ["pcuTenants/irpa"], data: { nodeRefs: [] } }),
    recordInquiryAudit: async () => { throw new Error("audit unavailable"); }
  });
  await assert.rejects(handle(inquiry), /audit unavailable/);
});

test("authority inquiry derives requester UID from verified authentication and rejects caller substitution", async () => {
  let authorisedUid = "";
  const handle = createAuthorityChainAdapter({
    authenticateRequester: async () => ({ verified: true, provider: "FIREBASE_AUTH", uid: "verified-uid" }),
    authorizeInquiry: async value => { authorisedUid = value.requesterUid; return { allowed: true }; },
    readContext: async () => ({ recordRefs: ["pcu-ref"], data: { nodeRefs: [] } }),
    recordInquiryAudit: async () => {},
    now: fixedNow
  });
  await assert.rejects(handle({ ...inquiry, requesterUid: "spoofed-uid" }), error => error.code === "UID_MISMATCH");
  assert.equal(authorisedUid, "");
  await handle({ ...inquiry, requesterUid: "verified-uid" });
  assert.equal(authorisedUid, "verified-uid");
});

test("authority adapter refuses to run without trusted Firebase UID authentication", async () => {
  const handle = createAuthorityChainAdapter({
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({ recordRefs: ["pcu-ref"], data: { nodeRefs: [] } }),
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle(inquiry), error => error.code === "AUTHORITY_ADAPTER_UNAVAILABLE");
});

test("Authorization & Approvals fails closed when Administrative Profiles cannot resolve the subject UID", async () => {
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({
      recordRefs: ["adminProfiles/personnel/other-subject"],
      data: { authorityContext: {}, subjectIdentityLinks: [] }
    }),
    evaluateAuthorization: async () => { throw new Error("must not evaluate without subject UID"); },
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle({
    ...inquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requestedFields: ["authorityContext", "subjectIdentityLinks"]
  }), error => error.code === "SUBJECT_UID_UNRESOLVED" && error.status === 403);
});
