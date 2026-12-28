import test from "node:test";
import assert from "node:assert/strict";
import { translatePcuContextForAdministrativeProfiles } from "../src/integration/pcuAdministrativeProfileTranslator.mjs";
import { createVerifiedUidPrincipal } from "../src/integration/uidIdentityContract.mjs";
import { distributePcuUidContextToAdministrativeProfiles } from "../src/integration/administrativeProfileUidDistributor.mjs";

const principal = createVerifiedUidPrincipal({ verified: true, provider: "FIREBASE_AUTH", uid: "actor-uid" });
const pcu = {
  tenantId: "irpa",
  nodeTypes: [],
  nodes: [],
  reportingEdges: [],
  duties: [{ id: "duty-1", tenantId: "irpa", title: "Duty", status: "ACTIVE" }],
  dutyAssignments: [{ id: "assignment-1", tenantId: "irpa", assigneeType: "IDENTITY", assigneeId: "staff-uid-1", dutyId: "duty-1", status: "ASSIGNED" }],
  mandates: [],
  approvalWorkflows: [],
  delegations: [{ id: "delegation-1", tenantId: "irpa", delegatorId: "ed-uid", delegateId: "delegate-uid", scopes: ["programme-review"], status: "PENDING_APPROVAL" }]
};
const translated = translatePcuContextForAdministrativeProfiles(pcu);
const personnel = [
  { uid: "staff-uid-1", tenantId: "irpa", recordType: "EMPLOYEE", recordRef: "employees/e-1", personRef: "people/p-1", status: "ACTIVE" },
  { uid: "ed-uid", tenantId: "irpa", recordType: "EMPLOYEE", recordRef: "employees/e-2", personRef: "people/p-2", status: "ACTIVE" },
  { uid: "delegate-uid", tenantId: "irpa", recordType: "MEMBER", recordRef: "members/m-3", personRef: "people/p-3", status: "ACTIVE" }
];

test("Administrative Profiles distributes PCU person assignments by exact Firebase UID", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({ principal, translatedPcuContext: translated, personnelRecords: personnel, tenantId: "irpa", subjectUid: "staff-uid-1" });
  assert.equal(result.assignmentIdentityLinks[0].uid, "staff-uid-1");
  assert.equal(result.assignmentIdentityLinks[0].resolved, true);
  assert.equal(result.assignmentIdentityLinks[0].identityLinks[0].recordRef, "employees/e-1");
  assert.equal(result.identityProvider, "FIREBASE_AUTH");
  assert.equal(result.principalUid, "actor-uid");
  assert.equal(result.subjectUid, "staff-uid-1");
  assert.equal(result.subjectIdentityLinks[0].uid, "staff-uid-1");
  assert.equal(result.unresolvedSubjectUid, null);
  assert.strictEqual(result.authorityContext, translated.authorityContext, "Administrative Profiles must preserve the PCU authority context unchanged");
  assert.equal(result.permissionsActivated, false);
  assert.deepEqual(result.grantedClaims, []);
});

test("Administrative Profiles distributes delegation parties by UID while preserving pending authority status", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({ principal, translatedPcuContext: translated, personnelRecords: personnel, tenantId: "irpa" });
  assert.deepEqual(result.delegationIdentityLinks.map(item => [item.party, item.uid, item.resolved]), [
    ["delegator", "ed-uid", true],
    ["delegate", "delegate-uid", true]
  ]);
  assert.equal(result.authorityContext.delegationContext[0].status, "PENDING_APPROVAL");
});

test("unmatched UID remains explicit and is never guessed from email or registration number", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated,
    personnelRecords: [{ email: "staff@example.org", registrationNumber: "IRPA-1", recordRef: "employees/e-1", personRef: "people/p-1", recordType: "EMPLOYEE" }],
    tenantId: "irpa", subjectUid: "staff-uid-1"
  });
  assert.equal(result.unresolvedSubjectUid, "staff-uid-1");
  assert.deepEqual(result.unresolvedAssignmentUids, ["staff-uid-1"]);
  assert.deepEqual(result.unresolvedDelegationUids, ["ed-uid", "delegate-uid"]);
});

test("cross-tenant personnel records are not linked into the IRPA identity distribution", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated,
    personnelRecords: personnel.map(record => ({ ...record, tenantId: "other" })),
    tenantId: "irpa"
  });
  assert.deepEqual(result.unresolvedAssignmentUids, ["staff-uid-1"]);
  assert.equal(result.identityLinks.length, 0);
});

test("distribution rejects incomplete personnel provenance rather than substituting display identifiers", () => {
  assert.throws(() => distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated,
    personnelRecords: [{ uid: "staff-uid-1", tenantId: "irpa", status: "ACTIVE" }],
    tenantId: "irpa"
  }), error => error.code === "INCOMPLETE_PERSONNEL_PROVENANCE");
});
