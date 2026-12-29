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
  positions: [{ id: "position-ed", tenantId: "irpa", positionUid: "pcu-position-uid-ed", title: "Executive Director", status: "ACTIVE", version: 2 }],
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

const appointment = {
  tenantId: "irpa",
  sourcePortal: "ADMINISTRATIVE_PROFILES",
  appointmentUid: "appointment-ed-2026-001",
  recordRef: "appointments/appointment-ed-2026-001",
  positionUid: "pcu-position-uid-ed",
  personUid: "ed-uid",
  personRef: "people/p-2",
  status: "ACTIVE",
  effectiveFrom: "2026-12-01T00:00:00.000Z",
  effectiveTo: null,
  scope: ["position-mandate"],
  limits: ["as defined by PCU position context"]
};

test("links the PCU Position UID to the exact verified person UID through the appointment record", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated, personnelRecords: personnel,
    appointments: [appointment], tenantId: "irpa"
  });
  const resolved = result.appointmentIdentityLinks[0];
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.positionUid, "pcu-position-uid-ed");
  assert.equal(resolved.personUid, "ed-uid");
  assert.equal(resolved.binding.positionUid, "pcu-position-uid-ed");
  assert.equal(resolved.binding.personUid, "ed-uid");
  assert.equal(resolved.binding.appointmentUid, "appointment-ed-2026-001");
  assert.equal(resolved.binding.positionAuthorityContextRef, "PCU:POSITION:position-ed");
  assert.equal(resolved.binding.appointmentStatus, "ACTIVE");
  assert.equal(resolved.binding.authorityActivated, false);
  assert.equal(result.permissionsActivated, false);
  assert.deepEqual(result.grantedClaims, []);
});

test("an appointment with an unknown Position UID remains unresolved and grants no capacity", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated, personnelRecords: personnel,
    appointments: [{ ...appointment, positionUid: "unknown-position-uid" }], tenantId: "irpa"
  });
  assert.equal(result.appointmentIdentityLinks[0].resolved, false);
  assert.equal(result.appointmentIdentityLinks[0].reason, "POSITION_UID_UNRESOLVED");
  assert.deepEqual(result.unresolvedAppointmentUids, ["appointment-ed-2026-001"]);
});

test("duplicate appointment UIDs are rejected", () => {
  assert.throws(() => distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated, personnelRecords: personnel,
    appointments: [appointment, appointment], tenantId: "irpa"
  }), error => error.code === "DUPLICATE_APPOINTMENT_UID");
});

test("cross-tenant appointment records are rejected before binding", () => {
  assert.throws(() => distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated, personnelRecords: personnel,
    appointments: [{ ...appointment, tenantId: "other" }], tenantId: "irpa"
  }), error => error.code === "INCOMPLETE_APPOINTMENT_PROVENANCE");
});

test("duplicate personnel records for one canonical person reference do not create false appointment ambiguity", () => {
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: translated,
    personnelRecords: [...personnel, { ...personnel[1], recordRef: "employees/e-2-secondary" }],
    appointments: [appointment], tenantId: "irpa"
  });
  assert.equal(result.appointmentIdentityLinks[0].resolved, true);
  assert.equal(result.appointmentIdentityLinks[0].binding.personUid, "ed-uid");
});

test("draft or inactive PCU positions cannot be linked as current appointment capacity", () => {
  const draftContext = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    positions: pcu.positions.map(position => ({ ...position, status: "DRAFT_FOR_EXECUTIVE_DIRECTOR_REVIEW" }))
  });
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: draftContext, personnelRecords: personnel,
    appointments: [appointment], tenantId: "irpa"
  });
  assert.equal(result.appointmentIdentityLinks[0].resolved, false);
  assert.equal(result.appointmentIdentityLinks[0].reason, "POSITION_UID_UNRESOLVED");
  assert.deepEqual(result.unresolvedAppointmentUids, ["appointment-ed-2026-001"]);
});


test("UID distribution includes appointment, PCU duty assignments and position job description for the appointed officer profile", () => {
  const officerContext = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    positions: [{
      ...pcu.positions[0], purpose: "Lead institutional delivery.",
      keyDuties: ["Coordinate work", "Report results"], dailyActions: ["Review delivery status"]
    }],
    dutyAssignments: [
      ...pcu.dutyAssignments,
      { id: "assignment-ed", tenantId: "irpa", assigneeType: "IDENTITY", assigneeId: "ed-uid", dutyId: "duty-1", status: "ASSIGNED" }
    ]
  });
  const result = distributePcuUidContextToAdministrativeProfiles({
    principal, translatedPcuContext: officerContext, personnelRecords: personnel,
    appointments: [appointment], tenantId: "irpa", subjectUid: "ed-uid"
  });
  assert.equal(result.officerProfileDistribution.subjectUid, "ed-uid");
  assert.equal(result.officerProfileDistribution.appointmentRecords[0].appointmentUid, appointment.appointmentUid);
  assert.equal(result.officerProfileDistribution.jobDescriptions[0].purpose, "Lead institutional delivery.");
  assert.equal(result.officerProfileDistribution.dutyAssignments[0].dutyTitle, "Duty");
  assert.equal(result.officerProfileDistribution.permissionsActivated, false);
  assert.equal(result.officerProfileDistribution.authorityActivated, false);
});
