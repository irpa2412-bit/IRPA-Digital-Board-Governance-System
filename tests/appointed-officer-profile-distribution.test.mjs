import test from "node:test";
import assert from "node:assert/strict";
import { translatePcuContextForAdministrativeProfiles } from "../src/integration/pcuAdministrativeProfileTranslator.mjs";
import { buildAppointedOfficerProfileDistribution } from "../src/integration/appointedOfficerProfileDistribution.mjs";

const principal = { authenticated: true, identityProvider: "FIREBASE_AUTH", uid: "records-verifier-uid" };
const context = translatePcuContextForAdministrativeProfiles({
  tenantId: "irpa",
  nodeTypes: [{ id: "directorate", label: "Directorate" }],
  nodes: [{ id: "node-programmes", tenantId: "irpa", typeId: "directorate", name: "Programmes", positionUid: "position-programmes", status: "ACTIVE" }],
  positions: [{
    id: "position-programmes", tenantId: "irpa", positionUid: "position-programmes",
    title: "Programme Officer", department: "Programmes", unit: "Field",
    reportingLine: "Executive Director", purpose: "Coordinate programme delivery.",
    keyDuties: ["Plan activities", "Track outputs"], dailyActions: ["Review field updates"],
    weeklyActions: ["Submit progress report"], status: "ACTIVE", version: 4
  }],
  reportingEdges: [],
  duties: [
    { id: "duty-person", tenantId: "irpa", title: "Maintain field records", description: "Maintain complete field evidence.", cadence: "DAILY", status: "ACTIVE" },
    { id: "duty-position", tenantId: "irpa", title: "Coordinate programme delivery", description: "Coordinate assigned programme work.", cadence: "WEEKLY", status: "ACTIVE" }
  ],
  dutyAssignments: [
    { id: "assignment-person", tenantId: "irpa", assigneeType: "IDENTITY", assigneeId: "officer-firebase-uid", dutyId: "duty-person", status: "ASSIGNED", effectiveFrom: "2026-12-01" },
    { id: "assignment-position", tenantId: "irpa", assigneeType: "ORG_NODE", assigneeId: "node-programmes", dutyId: "duty-position", status: "ACKNOWLEDGED" },
    { id: "assignment-other", tenantId: "irpa", assigneeType: "IDENTITY", assigneeId: "other-uid", dutyId: "duty-person", status: "ASSIGNED" }
  ],
  mandates: [], approvalWorkflows: [], delegations: []
});
const personnelRecords = [{
  uid: "officer-firebase-uid", tenantId: "irpa", recordType: "EMPLOYEE",
  recordRef: "employees/programme-officer", personRef: "people/programme-officer"
}];
const appointments = [{
  tenantId: "irpa", sourcePortal: "ADMINISTRATIVE_PROFILES",
  appointmentUid: "appointment-2026-001", recordRef: "appointments/appointment-2026-001",
  positionUid: "position-programmes", personUid: "officer-firebase-uid",
  personRef: "people/programme-officer", status: "ACTIVE",
  effectiveFrom: "2026-12-01", effectiveTo: null,
  appointmentLetterDocumentUid: "IRPA-DOC-2026-0001"
}];

test("appointed officer profile receives exact appointment, position job description and direct plus position duties", () => {
  const result = buildAppointedOfficerProfileDistribution({
    principal, translatedPcuContext: context, personnelRecords, appointments,
    tenantId: "irpa", subjectUid: "officer-firebase-uid"
  });
  assert.equal(result.appointmentRecords[0].appointmentUid, "appointment-2026-001");
  assert.equal(result.appointmentRecords[0].positionUid, "position-programmes");
  assert.equal(result.appointmentRecords[0].appointmentLetterDocumentUid, "IRPA-DOC-2026-0001");
  assert.equal(result.jobDescriptions[0].purpose, "Coordinate programme delivery.");
  assert.deepEqual(result.jobDescriptions[0].keyDuties, ["Plan activities", "Track outputs"]);
  assert.deepEqual(result.dutyAssignments.map(item => item.dutyTitle).sort(), ["Coordinate programme delivery", "Maintain field records"]);
  assert.equal(result.permissionsActivated, false);
  assert.equal(result.authorityActivated, false);
  assert.deepEqual(result.grantedClaims, []);
});

test("profile distribution preserves appointment status and does not infer current authority", () => {
  const historical = appointments.map(item => ({ ...item, status: "ENDED", effectiveTo: "2026-12-20" }));
  const result = buildAppointedOfficerProfileDistribution({
    principal, translatedPcuContext: context, personnelRecords, appointments: historical,
    tenantId: "irpa", subjectUid: "officer-firebase-uid"
  });
  assert.equal(result.appointmentRecords[0].status, "ENDED");
  assert.equal(result.appointmentRecords[0].effectiveTo, "2026-12-20");
  assert.equal(result.authorityActivated, false);
});

test("profile distribution rejects an officer UID that is not linked to a canonical personnel record", () => {
  assert.throws(() => buildAppointedOfficerProfileDistribution({
    principal, translatedPcuContext: context, personnelRecords: [], appointments,
    tenantId: "irpa", subjectUid: "officer-firebase-uid"
  }), error => error.code === "OFFICER_PROFILE_IDENTITY_UNRESOLVED");
});

test("profile distribution rejects mismatched appointment person and tenant provenance", () => {
  assert.throws(() => buildAppointedOfficerProfileDistribution({
    principal, translatedPcuContext: context, personnelRecords,
    appointments: [{ ...appointments[0], personUid: "other-uid" }],
    tenantId: "irpa", subjectUid: "officer-firebase-uid"
  }), error => error.code === "OFFICER_APPOINTMENT_UNRESOLVED");
});

test("profile distribution does not assign another person's UID-targeted duties", () => {
  const result = buildAppointedOfficerProfileDistribution({
    principal, translatedPcuContext: context, personnelRecords, appointments,
    tenantId: "irpa", subjectUid: "officer-firebase-uid"
  });
  assert.equal(result.dutyAssignments.some(item => item.assignmentSourceRef === "PCU:DUTY_ASSIGNMENT:assignment-other"), false);
});

test("cross-tenant profile identity is rejected", () => {
  assert.throws(() => buildAppointedOfficerProfileDistribution({
    principal, translatedPcuContext: context,
    personnelRecords: personnelRecords.map(record => ({ ...record, tenantId: "other" })),
    appointments, tenantId: "irpa", subjectUid: "officer-firebase-uid"
  }), error => error.code === "OFFICER_PROFILE_IDENTITY_UNRESOLVED");
});
