import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePositionActionAuthority } from "../src/integration/positionActionAuthorityEvaluator.mjs";

const now = Date.parse("2026-12-29T12:00:00.000Z");
const appointment = (overrides = {}) => ({
  appointmentUid:"APPT-001", personUid:"person-1", positionUid:"PCU-POS-001",
  status:"ACTIVE", effectiveFrom:"2026-01-01", effectiveTo:"2027-01-01",
  scope:["AUTHORIZATION_APPROVALS:APPROVE"], limits:"",
  appointmentLetterDocumentUid:"IRPA-DOC-001",
  sourceRef:"ADMINISTRATIVE_PROFILES:APPOINTMENT:APPT-001",
  positionSourceRef:"PCU:POSITION:POS-001", personSourceRef:"EMPLOYEES:person-1",
  appointmentLetterSourceRef:"DOCUMENTS:IRPA-DOC-001",
  ...overrides
});
const delegation = (overrides = {}) => ({
  sourceRef:"PCU:DELEGATION:DEL-001", delegatorUid:"person-2", delegateUid:"person-1",
  status:"ACTIVE", startsAt:"2026-12-01", endsAt:"2027-01-01",
  scopes:["AUTHORIZATION_APPROVALS:APPROVE"], limits:"",
  ...overrides
});
const evaluate = input => evaluatePositionActionAuthority({
  actorUid:"person-1", requesterUid:"person-3", positionUid:"PCU-POS-001",
  actionKey:"APPROVE", actionScope:"AUTHORIZATION_APPROVALS:APPROVE",
  authorityVerified:true, now, ...input
});

test("current exact appointment allows only its recorded action scope",()=>{
  const result=evaluate({appointments:[appointment()]});
  assert.equal(result.decision,"ALLOW");
  assert.equal(result.capacity,"APPOINTEE");
  assert.ok(result.recordRefs.includes("ADMINISTRATIVE_PROFILES:APPOINTMENT:APPT-001"));
});
test("historical revoked appointment does not override one current appointment for the same position",()=>{
  const result=evaluate({appointments:[
    appointment({appointmentUid:"APPT-OLD",status:"REVOKED",revokedAt:"2026-11-01",effectiveTo:"2026-11-01",sourceRef:"ADMINISTRATIVE_PROFILES:APPOINTMENT:APPT-OLD"}),
    appointment()
  ]});
  assert.equal(result.decision,"ALLOW");
  assert.equal(result.capacity,"APPOINTEE");
});
test("valid delegated authority requires current delegator appointment and exact scope",()=>{
  const result=evaluate({delegations:[delegation()],delegatorAppointments:[appointment({appointmentUid:"APPT-002",personUid:"person-2",sourceRef:"ADMINISTRATIVE_PROFILES:APPOINTMENT:APPT-002"})]});
  assert.equal(result.decision,"ALLOW");
  assert.equal(result.capacity,"DELEGATE");
});
test("delegated officer remains scoped during the delegator appointment compliance grace period",()=>{
  const result=evaluate({
    delegations:[delegation()],
    delegatorAppointments:[appointment({appointmentUid:"APPT-002",personUid:"person-2",appointmentLetterDocumentUid:""})]
  });
  assert.equal(result.decision,"ALLOW");
  assert.equal(result.reasonCode,"APPOINTMENT_COMPLIANCE_GRACE_PERIOD");
  assert.equal(result.capacity,"DELEGATE");
});
test("delegated officer functions are suspended when the delegator compliance grace period closes",()=>{
  const result=evaluate({
    delegations:[delegation({endsAt:"2027-12-31"})],
    delegatorAppointments:[appointment({appointmentUid:"APPT-002",personUid:"person-2",effectiveTo:"2027-12-31",appointmentLetterDocumentUid:""})],
    now:Date.parse("2027-01-28T00:00:00+03:00")
  });
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"APPOINTMENT_COMPLIANCE_GRACE_EXPIRED");
});
test("undelegated officer is refused",()=>{
  const result=evaluate({appointments:[],delegations:[]});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"NO_CURRENT_APPOINTMENT_OR_DELEGATION");
});
test("expired delegation is refused",()=>{
  const result=evaluate({delegations:[delegation({endsAt:"2026-12-01"})],delegatorAppointments:[appointment({appointmentUid:"APPT-002",personUid:"person-2"})]});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"DELEGATION_EXPIRED");
});
test("revoked delegation is refused",()=>{
  const result=evaluate({delegations:[delegation({status:"REVOKED",revokedAt:"2026-12-20"})],delegatorAppointments:[appointment({appointmentUid:"APPT-002",personUid:"person-2"})]});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"DELEGATION_REVOKED");
});
test("expired direct appointment is refused and not replaced by a title match",()=>{
  const result=evaluate({appointments:[appointment({effectiveTo:"2026-12-01"})]});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"APPOINTMENT_EXPIRED");
});
test("revoked direct appointment is refused",()=>{
  const result=evaluate({appointments:[appointment({status:"REVOKED",revokedAt:"2026-12-20"})]});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"APPOINTMENT_REVOKED");
});
test("self-approval is refused even with a current appointment",()=>{
  const result=evaluate({appointments:[appointment()],requesterUid:"person-1"});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"SELF_AUTHORISATION_FORBIDDEN");
});
test("existing appointed officer remains scoped during the 30-day appointment compliance grace period",()=>{
  const result=evaluate({appointments:[appointment({appointmentLetterDocumentUid:""})]});
  assert.equal(result.decision,"ALLOW");
  assert.equal(result.reasonCode,"APPOINTMENT_COMPLIANCE_GRACE_PERIOD");
  assert.equal(result.capacity,"APPOINTEE_GRACE");
});
test("appointment compliance grace closes at the exact 30-day deadline and suspends appointed-officer functions",()=>{
  const result=evaluate({appointments:[appointment({appointmentLetterDocumentUid:""})],now:Date.parse("2027-01-28T00:00:00+03:00")});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"APPOINTMENT_COMPLIANCE_GRACE_EXPIRED");
});
test("appointment compliance grace does not waive the exact Position UID or current appointment requirements",()=>{
  const result=evaluate({appointments:[appointment({positionUid:"PCU-OTHER-POSITION",appointmentLetterDocumentUid:""})]});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"NO_CURRENT_APPOINTMENT_OR_DELEGATION");
});
test("unverified Gateway authority session is refused",()=>{
  const result=evaluate({appointments:[appointment()],authorityVerified:false});
  assert.equal(result.decision,"DENY");
  assert.equal(result.reasonCode,"GATEWAY_AUTHORITY_SESSION_UNVERIFIED");
});
