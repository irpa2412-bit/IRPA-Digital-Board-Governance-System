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
  positionUid: "pcu-position-uid-ed",
  actionKey: "APPROVE",
  actionScope: "AUTHORIZATION_APPROVALS:APPROVE",
  actionRef: "authorization-request-1",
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
      recordRefs: ["adminProfiles/personnel/subject-1", "people/person-1", "PCU:POSITION:position-1", "adminProfiles/appointments/appointment-1", "adminProfiles/appointments/appointment-previous"],
      data: {
        authorityContext: { positionUid: "pcu-position-uid-ed", positionRef: "PCU:POSITION:position-1", mandateRef: "PCU:MANDATE:mandate-1" },
        subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "adminProfiles/personnel/subject-1", permissionsActivated: false, grantedClaims: [] }],
        appointmentIdentityLinks: [{ resolved: true, binding: { bindingValidated: true, tenantId: "irpa", positionUid: "pcu-position-uid-ed", personUid: "subject-1", appointmentUid: "appointment-1", appointmentStatus: "ACTIVE", effectiveFrom: "2026-12-01T00:00:00.000Z", effectiveTo: null, permissionsActivated: false, authorityActivated: false, grantedClaims: [], positionSourceRef: "PCU:POSITION:position-1", personSourceRef: "adminProfiles/personnel/subject-1", personRef: "people/person-1", appointmentSourceRef: "adminProfiles/appointments/appointment-1", positionAuthorityContextRef: "PCU:POSITION:position-1" } }, { resolved: true, binding: { bindingValidated: true, tenantId: "irpa", positionUid: "pcu-position-uid-ed", personUid: "subject-1", appointmentUid: "appointment-previous", appointmentStatus: "REVOKED", effectiveFrom: "2025-01-01T00:00:00.000Z", effectiveTo: "2026-01-01T00:00:00.000Z", permissionsActivated: false, authorityActivated: false, grantedClaims: [], positionSourceRef: "PCU:POSITION:position-1", personSourceRef: "adminProfiles/personnel/subject-1", personRef: "people/person-1", appointmentSourceRef: "adminProfiles/appointments/appointment-previous", positionAuthorityContextRef: "PCU:POSITION:position-1" } }]
      }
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
    requestedFields: ["authorityContext", "subjectIdentityLinks", "appointmentIdentityLinks"]
  });
  assert.deepEqual(evaluated.authorityContext, {
    authorityContext: { positionUid: "pcu-position-uid-ed", positionRef: "PCU:POSITION:position-1", mandateRef: "PCU:MANDATE:mandate-1" },
    subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "adminProfiles/personnel/subject-1", permissionsActivated: false, grantedClaims: [] }],
    appointmentIdentityLinks: [
      { resolved: true, binding: { bindingValidated: true, tenantId: "irpa", positionUid: "pcu-position-uid-ed", personUid: "subject-1", appointmentUid: "appointment-1", appointmentStatus: "ACTIVE", effectiveFrom: "2026-12-01T00:00:00.000Z", effectiveTo: null, permissionsActivated: false, authorityActivated: false, grantedClaims: [], positionSourceRef: "PCU:POSITION:position-1", personSourceRef: "adminProfiles/personnel/subject-1", personRef: "people/person-1", appointmentSourceRef: "adminProfiles/appointments/appointment-1", positionAuthorityContextRef: "PCU:POSITION:position-1" } },
      { resolved: true, binding: { bindingValidated: true, tenantId: "irpa", positionUid: "pcu-position-uid-ed", personUid: "subject-1", appointmentUid: "appointment-previous", appointmentStatus: "REVOKED", effectiveFrom: "2025-01-01T00:00:00.000Z", effectiveTo: "2026-01-01T00:00:00.000Z", permissionsActivated: false, authorityActivated: false, grantedClaims: [], positionSourceRef: "PCU:POSITION:position-1", personSourceRef: "adminProfiles/personnel/subject-1", personRef: "people/person-1", appointmentSourceRef: "adminProfiles/appointments/appointment-previous", positionAuthorityContextRef: "PCU:POSITION:position-1" } }
    ]
  });
  assert.deepEqual(evaluated.authorityContextRecordRefs, [
    "adminProfiles/personnel/subject-1", "people/person-1", "PCU:POSITION:position-1", "adminProfiles/appointments/appointment-1", "adminProfiles/appointments/appointment-previous"
  ]);
  assert.equal(evaluated.principal.uid, "requester-1");
  assert.equal(evaluated.principal.identityProvider, "FIREBASE_AUTH");
  assert.equal(evaluated.subjectIdentityLink.uid, "subject-1");
  assert.equal(evaluated.positionUid, "pcu-position-uid-ed");
  assert.equal(evaluated.positionAppointmentLinks.length, 2);
  assert.equal(evaluated.positionAppointmentLinks[0].appointmentUid, "appointment-1");
  assert.equal(evaluated.positionAppointmentLinks[0].personUid, "subject-1");
  assert.equal(evaluated.positionAppointmentLinks[1].appointmentStatus, "REVOKED", "A&A receives historical appointment status and must evaluate current validity");
  assert.equal(result.responseType, "AUTHORITY_EVALUATION");
  assert.equal(result.contextSourcePortal, AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES);
  assert.equal(result.decisionPortal, AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS);
  assert.equal(result.decision, "ALLOW");
  assert.equal(result.decisionRef, "auth-decision-1");
  assert.equal(result.permissionsActivated, false);
  assert.deepEqual(result.grantedClaims, []);
  assert.equal(audits[0].outcome, "ALLOW");
  assert.ok(audits[0].sourceRecordRefs.includes("PCU:POSITION:position-1"));
  assert.ok(audits[0].sourceRecordRefs.includes("adminProfiles/appointments/appointment-1"));
  assert.ok(audits[0].sourceRecordRefs.includes("adminProfiles/appointments/appointment-previous"));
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
    readContext: async () => ({ recordRefs: ["admin-profile-ref", "people/person-1", "PCU:POSITION:position-1", "adminProfiles/appointments/appointment-1"], data: { authorityContext: {}, subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "admin-profile-ref", permissionsActivated: false, grantedClaims: [] }], appointmentIdentityLinks: [{ resolved: true, binding: { bindingValidated: true, tenantId: "irpa", positionUid: "pcu-position-uid-ed", personUid: "subject-1", appointmentUid: "appointment-1", appointmentStatus: "ACTIVE", permissionsActivated: false, authorityActivated: false, grantedClaims: [], positionSourceRef: "PCU:POSITION:position-1", personSourceRef: "admin-profile-ref", personRef: "people/person-1", appointmentSourceRef: "adminProfiles/appointments/appointment-1", positionAuthorityContextRef: "PCU:POSITION:position-1" } }] } }),
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle({
    ...inquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requestedFields: ["authorityContext", "subjectIdentityLinks", "appointmentIdentityLinks"]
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

test("Authorization & Approvals fails closed when the subject has no appointment for the requested Position UID", async () => {
  const handle = createAuthorityChainAdapter({
    now: fixedNow, authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({
      recordRefs: ["adminProfiles/personnel/subject-1", "people/person-1"],
      data: {
        subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "adminProfiles/personnel/subject-1", permissionsActivated: false, grantedClaims: [] }],
        appointmentIdentityLinks: []
      }
    }),
    evaluateAuthorization: async () => { throw new Error("must not evaluate without a position appointment"); },
    recordInquiryAudit: async () => {}
  });
  await assert.rejects(handle({
    ...inquiry, requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requestedFields: ["subjectIdentityLinks", "appointmentIdentityLinks"]
  }), error => error.code === "SUBJECT_POSITION_APPOINTMENT_OR_DELEGATION_UNRESOLVED" && error.status === 403);
});

test("Authorization & Approvals permits a source-linked delegation to reach the action evaluator without inventing an appointment", async () => {
  let evaluated = false;
  const handle = createAuthorityChainAdapter({
    now: fixedNow,
    authenticateRequester,
    authorizeInquiry: async () => ({ allowed: true }),
    readContext: async () => ({
      recordRefs: ["adminProfiles/personnel/subject-1", "people/person-1", "PCU:DELEGATION:delegation-1"],
      data: {
        authorityContext: { delegationContext: [{
          sourceRef: "PCU:DELEGATION:delegation-1",
          delegatorUid: "delegator-1",
          delegateUid: "subject-1",
          status: "ACTIVE",
          startsAt: "2026-12-01T00:00:00.000Z",
          endsAt: "2027-01-01T00:00:00.000Z",
          scopes: ["AUTHORIZATION_APPROVALS:APPROVE"],
          permissionsActivated: false,
          grantedClaims: []
        }] },
        subjectIdentityLinks: [{ uid: "subject-1", identityProvider: "FIREBASE_AUTH", identityVerified: true, tenantId: "irpa", recordRef: "adminProfiles/personnel/subject-1", permissionsActivated: false, grantedClaims: [] }],
        appointmentIdentityLinks: []
      }
    }),
    evaluateAuthorization: async value => {
      evaluated = true;
      assert.equal(value.positionAppointmentLinks.length, 0);
      assert.equal(value.authorityContext.authorityContext.delegationContext[0].delegateUid, "subject-1");
      return { decision: "ALLOW", decisionRef: "delegated-decision-1", recordRefs: ["PCU:DELEGATION:delegation-1"] };
    },
    recordInquiryAudit: async () => {}
  });
  const result = await handle({
    ...inquiry,
    requesterPortal: AUTHORITY_PORTALS.AUTHORIZATION_APPROVALS,
    sourcePortal: AUTHORITY_PORTALS.ADMINISTRATIVE_PROFILES,
    requestedFields: ["authorityContext", "subjectIdentityLinks", "appointmentIdentityLinks"]
  });
  assert.equal(evaluated, true);
  assert.equal(result.decision, "ALLOW");
  assert.equal(result.permissionsActivated, false);
});
