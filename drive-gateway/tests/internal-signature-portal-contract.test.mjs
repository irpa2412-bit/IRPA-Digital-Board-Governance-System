import test from "node:test";
import assert from "node:assert/strict";
import {
 INTERNAL_SIGNATURE_STATES,assertRequiredSigningFieldsComplete,assertSigningAuthority,
 buildImmutableSigningTimestamp,mayResendInternalSigningLink,assertCanRevokeInternalSigningLink,
 buildCompletedMyDocumentsDelivery,assertInternalSignatureSubmission,buildInternalSignatureLifecycleTransition
} from "../src/internalSignaturePortalContract.mjs";

const session={verified:true,uid:"fixture-principal",authorityRole:"Executive Director",authorisedDisplayName:"Fixture Executive",authorisedAppointmentTitle:"Executive Director",sessionId:"session-fixture"};
const signer=assertSigningAuthority({authenticatedUid:"fixture-principal",activeAccessProfile:{active:true,authorisedDisplayName:"Fixture Executive",authorisedAppointmentTitle:"Executive Director"},verifiedAuthoritySession:session,expectedAuthorityRole:"Executive Director"});

test("internal signature lifecycle exposes the required states",()=>{
 for(const state of ["Draft","Prepared","Sent","In Progress","Completed"])assert.ok(INTERNAL_SIGNATURE_STATES.includes(state));
});

test("signer name and title come only from the verified access authority session",()=>{
 assert.equal(signer.displayName,"Fixture Executive");
 assert.equal(signer.appointmentTitle,"Executive Director");
 assert.throws(()=>assertSigningAuthority({authenticatedUid:"fixture-principal",activeAccessProfile:{active:true},verifiedAuthoritySession:null,expectedAuthorityRole:"Executive Director"}),{code:"SIGNING_AUTHORITY_NOT_VERIFIED"});
 assert.throws(()=>assertSigningAuthority({authenticatedUid:"fixture-principal",activeAccessProfile:{active:true},verifiedAuthoritySession:session,expectedAuthorityRole:"Finance Officer"}),{code:"SIGNING_AUTHORITY_NOT_VERIFIED"});
});

test("signing timestamp is immutable and captures the exact authority-derived identity",()=>{
 const stamp=buildImmutableSigningTimestamp({signer,now:new Date("2026-12-22T09:30:00.000Z")});
 assert.equal(stamp.signedAt,"2026-12-22T09:30:00.000Z");
 assert.equal(stamp.signerName,"Fixture Executive");
 assert.equal(stamp.signerTitle,"Executive Director");
 assert.equal(stamp.immutable,true);
 assert.equal(Object.isFrozen(stamp),true);
});

test("submission requires all mandatory fields, with no mandatory review gate",()=>{
 const required=[{fieldId:"signature",required:true},{fieldId:"date",required:true},{fieldId:"comment",required:false}];
 assert.throws(()=>assertInternalSignatureSubmission({requiredFields:required,fieldValues:{signature:"ink"}}),{code:"SIGNATURE_FIELDS_INCOMPLETE"});
 const result=assertInternalSignatureSubmission({requiredFields:required,fieldValues:{signature:"ink",date:"2026-12-22"},reviewRequired:true});
 assert.equal(result.allowed,true);
 assert.equal(result.reviewGateApplied,false);
});

test("lifecycle completes only after required fields are present",()=>{
 assert.equal(buildInternalSignatureLifecycleTransition({from:"Draft",to:"Prepared"}).to,"Prepared");
 assert.throws(()=>buildInternalSignatureLifecycleTransition({from:"In Progress",to:"Completed",requiredFields:[{fieldId:"sig",required:true}],fieldValues:{}}),{code:"SIGNATURE_FIELDS_INCOMPLETE"});
 assert.equal(buildInternalSignatureLifecycleTransition({from:"In Progress",to:"Completed",requiredFields:[{fieldId:"sig",required:true}],fieldValues:{sig:"ink"}}).to,"Completed");
});

test("email-link can be resent or revoked before completion, never after signing",()=>{
 assert.equal(mayResendInternalSigningLink({envelopeStatus:"Sent",signerStatus:"Pending"}),true);
 assert.equal(mayResendInternalSigningLink({envelopeStatus:"Completed",signerStatus:"Signed"}),false);
 assert.equal(assertCanRevokeInternalSigningLink({envelopeStatus:"Sent",signerStatus:"Pending"}),true);
 assert.throws(()=>assertCanRevokeInternalSigningLink({envelopeStatus:"Completed",signerStatus:"Signed"}),{code:"SIGNING_LINK_NOT_REVOCABLE"});
});

test("completed signed copy is delivered to the owner My Documents and linked to archive audit",()=>{
 const delivery=buildCompletedMyDocumentsDelivery({envelopeId:"ENV-FIXTURE",ownerUid:"fixture-owner",driveFileId:"drive-file-fixture",sha256:"a".repeat(64),completedAt:"2026-12-22T09:00:00Z",auditTrailId:"audit-fixture"});
 assert.equal(delivery.destination,"OWNER_MY_DOCUMENTS");
 assert.equal(delivery.archiveStatus,"COMPLETED");
 assert.equal(delivery.driveFileId,"drive-file-fixture");
 assert.throws(()=>buildCompletedMyDocumentsDelivery({envelopeId:"ENV",ownerUid:"owner",driveFileId:"file",sha256:"bad",completedAt:"now",auditTrailId:"audit"}),{code:"COMPLETED_DOCUMENT_DELIVERY_FIELDS_REQUIRED"});
});
