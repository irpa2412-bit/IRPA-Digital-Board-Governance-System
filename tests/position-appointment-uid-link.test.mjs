import test from "node:test";
import assert from "node:assert/strict";
import { createPositionAppointmentUidLink } from "../src/integration/positionAppointmentUidLink.mjs";
const position = { tenantId:"irpa", positionUid:"pcu-position-uid-ed", identityKey:"PCU_POSITION_UID", sourcePortal:"PCU", sourceRef:"PCU:ORG_NODE:executive-director", authorityContextRef:"PCU:MANDATE:executive-director-mandate" };
const person = { tenantId:"irpa", personUid:"firebase-person-uid", identityKey:"FIREBASE_AUTH_UID", identityProvider:"FIREBASE_AUTH", identityVerified:true, sourceRef:"employees/employee-17", personRef:"people/person-17" };
const appointment = { tenantId:"irpa", appointmentUid:"appointment-uid-2026-001", sourceRef:"ADMIN_PROFILES:APPOINTMENT:appointment-2026-001", sourcePortal:"ADMINISTRATIVE_PROFILES", positionUid:position.positionUid, personUid:person.personUid, status:"ACTIVE", effectiveFrom:"2026-12-01T00:00:00.000Z", effectiveTo:null, scope:["position-mandate"], limits:["subject to institutional delegation rules"], appointmentLetterDocumentUid:"IRPA-DOC-2026-0001", appointmentLetterSourceRef:"DOCUMENTS:IRPA-DOC-2026-0001" };

test("appointment binds stable position UID to Firebase person UID",()=>{
 const link=createPositionAppointmentUidLink({tenantId:"irpa",position,person,appointment});
 assert.equal(link.positionUid,position.positionUid); assert.equal(link.personUid,person.personUid);
 assert.equal(link.appointmentUid,appointment.appointmentUid); assert.equal(link.appointmentLetterDocumentUid,appointment.appointmentLetterDocumentUid); assert.equal(link.appointmentLetterSourceRef,appointment.appointmentLetterSourceRef);
 assert.equal(link.positionAuthorityContextRef,position.authorityContextRef);
 assert.equal(link.appointmentStatus,"ACTIVE"); assert.equal(link.bindingValidated,true); assert.equal(link.authoritativeSourceVerificationRequired,true);
 assert.equal(link.identityVerificationRequired,true); assert.equal(link.authorityActivated,false);
 assert.equal(link.permissionsActivated,false); assert.deepEqual(link.grantedClaims,[]);
});
test("position UID is never inferred from display name or document ID",()=>{
 assert.throws(()=>createPositionAppointmentUidLink({tenantId:"irpa",position:{...position,positionUid:"",name:"Executive Director",id:"executive-director"},person,appointment}),e=>e.code==="INCOMPLETE_POSITION_APPOINTMENT_LINK");
});
test("appointment must bind exact position UID and person UID",()=>{
 assert.throws(()=>createPositionAppointmentUidLink({tenantId:"irpa",position,person,appointment:{...appointment,personUid:"another-person"}}),e=>e.code==="POSITION_APPOINTMENT_UID_MISMATCH");
});
test("all three records must belong to same tenant",()=>{
 assert.throws(()=>createPositionAppointmentUidLink({tenantId:"irpa",position,person:{...person,tenantId:"other"},appointment}),e=>e.code==="POSITION_APPOINTMENT_TENANT_MISMATCH");
});
test("status dates scope and limits are preserved without activating authority",()=>{
 const link=createPositionAppointmentUidLink({tenantId:"irpa",position,person,appointment:{...appointment,status:"PENDING",effectiveTo:"2027-01-01T00:00:00.000Z",scope:["limited"],limits:{amount:100}}});
 assert.equal(link.appointmentStatus,"PENDING"); assert.equal(link.effectiveTo,"2027-01-01T00:00:00.000Z");
 assert.deepEqual(link.appointmentScope,["limited"]); assert.deepEqual(link.appointmentLimits,{amount:100});
 assert.equal(link.authorityActivated,false);
});

test("rejects unverified person identity or missing source-portal provenance",()=>{
 assert.throws(()=>createPositionAppointmentUidLink({tenantId:"irpa",position,person:{...person,identityVerified:false},appointment}),e=>e.code==="POSITION_APPOINTMENT_PROVENANCE_REQUIRED");
 assert.throws(()=>createPositionAppointmentUidLink({tenantId:"irpa",position,person,appointment:{...appointment,sourcePortal:""}}),e=>e.code==="POSITION_APPOINTMENT_PROVENANCE_REQUIRED");
});
