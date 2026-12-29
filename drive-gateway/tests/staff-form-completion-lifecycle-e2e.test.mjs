import test from "node:test";
import assert from "node:assert/strict";
import {completeStaffFormAfterVerifiedSignature} from "../src/staffFormCompletionLifecycle.mjs";

const hash="a".repeat(64);
function fixture(overrides={}){
 const events=[],saved=[];
 const request={id:"TRIAL-STAFF-001",requesterUid:"trial-requester",status:"SIGNATURE_PENDING",signatureEnvelopeId:"TRIAL-ENV-001",...overrides};
 const adapters={
  request,
  envelopeId:"TRIAL-ENV-001",
  verifyCanonicalSignatureEnvelope:async()=>({ok:true,finalHash:hash,envelope:{id:"TRIAL-ENV-001",status:"Completed",signers:[{id:"S1",status:"Signed",signedAt:"2026-12-24T00:00:00.000Z"}],completion:{primaryStorageId:"TRIAL-SIGNED-PDF",finalHash:hash,cryptographicEvidenceIds:["TRIAL-EVIDENCE-1"]}}}),
  resolveRequesterMyDocumentsDestination:async()=>({ownerProfileId:"TRIAL-PROFILE",profileFolderId:"TRIAL-MY-DOCUMENTS"}),
  issueStaffApplicationDocument:async(_request,options)=>{events.push("ISSUED");assert.equal(options.finalHash,hash);return{issued:true,documentId:"TRIAL-DOC-001",reference:"IRPA-TRIAL-001",sha256:hash};},
  fileIssuedStaffFormInMyDocuments:async(_document,options)=>{events.push("FILED");assert.equal(options.destination.profileFolderId,"TRIAL-MY-DOCUMENTS");return{filed:true,fileId:"TRIAL-DRIVE-FILE",ownerProfileId:"TRIAL-PROFILE",profileFolderId:"TRIAL-MY-DOCUMENTS",sha256:hash};},
  notifyStaffFormRequester:async(_uid,options)=>{events.push("NOTIFIED");assert.equal(options.fileId,"TRIAL-DRIVE-FILE");return{sent:true,notificationId:"TRIAL-NOTICE"};},
  persistRequest:async(value)=>saved.push(structuredClone(value)),
  appendAudit:async(event)=>events.push(event.event),
  now:(()=>{let n=0;return()=>new Date(Date.UTC(2026,11,24,0,0,n++)).toISOString();})()
 };
 return{adapters,events,saved};
}

test("D49-F10–F12 executes verified signature, issuance, My Documents filing, then requester notice",async()=>{
 const f=fixture();
 const result=await completeStaffFormAfterVerifiedSignature(f.adapters);
 assert.equal(result.ok,true);
 assert.equal(result.request.status,"COMPLETED");
 assert.deepEqual(result.sequence,["SIGNATURE_VERIFIED","DOCUMENT_ISSUED","MY_DOCUMENTS_FILED","REQUESTER_NOTIFIED"]);
 assert.ok(f.events.indexOf("STAFF_SIGNATURE_VERIFIED")<f.events.indexOf("ISSUED"));
 assert.ok(f.events.indexOf("STAFF_APPLICATION_ISSUED")<f.events.indexOf("FILED"));
 assert.ok(f.events.indexOf("STAFF_APPLICATION_FILED_IN_MY_DOCUMENTS")<f.events.indexOf("NOTIFIED"));
 assert.equal(result.request.issuedDocument.sha256,hash);
 assert.equal(result.request.myDocumentsFiling.ownerProfileId,"TRIAL-PROFILE");
 assert.equal(result.request.requesterNotice.status,"SENT");
});

test("D49-F10 rejects an incomplete or unverifiable signature before issuance",async()=>{
 const f=fixture({status:"SIGNATURE_PENDING"});
 f.adapters.verifyCanonicalSignatureEnvelope=async()=>({ok:false});
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="STAFF_SIGNATURE_NOT_VERIFIED");
 assert.equal(f.events.includes("ISSUED"),false);
 assert.equal(f.events.includes("FILED"),false);
 assert.equal(f.events.includes("NOTIFIED"),false);
});

test("D49-F11 blocks requester notice when My Documents ownership or filing cannot be verified",async()=>{
 const f=fixture();
 f.adapters.fileIssuedStaffFormInMyDocuments=async()=>({filed:true,fileId:"TRIAL-FILE",ownerProfileId:"OTHER-PROFILE",profileFolderId:"TRIAL-MY-DOCUMENTS",sha256:hash});
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="REQUESTER_MY_DOCUMENTS_FILING_UNVERIFIED");
 assert.equal(f.events.includes("NOTIFIED"),false);
 assert.equal(f.saved.at(-1).status,"ISSUED_PENDING_ARCHIVE");
});

test("D49-F12 does not mark a request complete until requester notification is confirmed",async()=>{
 const f=fixture();
 f.adapters.notifyStaffFormRequester=async()=>({sent:false});
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="STAFF_REQUESTER_NOTICE_UNVERIFIED");
 assert.notEqual(f.saved.at(-1).status,"COMPLETED");
});

test("D49-F10 rejects a completed envelope without every required signer",async()=>{
 const f=fixture();
 f.adapters.verifyCanonicalSignatureEnvelope=async()=>({ok:true,finalHash:hash,envelope:{id:"TRIAL-ENV-001",status:"Completed",signers:[{id:"S1",status:"Signed",signedAt:"2026-12-24T00:00:00.000Z"},{id:"S2",status:"Pending"}],completion:{primaryStorageId:"TRIAL-PDF",finalHash:hash,cryptographicEvidenceIds:["E1","E2"]}}});
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="STAFF_SIGNATURE_NOT_VERIFIED");
 assert.equal(f.events.includes("ISSUED"),false);
});

test("D49-F10 rejects incomplete or duplicate cryptographic evidence coverage",async()=>{
 const f=fixture();
 f.adapters.verifyCanonicalSignatureEnvelope=async()=>({ok:true,finalHash:hash,envelope:{id:"TRIAL-ENV-001",status:"Completed",signers:[{id:"S1",status:"Signed",signedAt:"2026-12-24T00:00:00.000Z"},{id:"S2",status:"Signed",signedAt:"2026-12-24T00:01:00.000Z"}],completion:{primaryStorageId:"TRIAL-PDF",finalHash:hash,cryptographicEvidenceIds:["E1","E1"]}}});
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="STAFF_SIGNATURE_NOT_VERIFIED");
 assert.equal(f.events.includes("ISSUED"),false);
});

test("D49-F10 re-verifies a previously persisted signature hash before resuming issuance",async()=>{
 const f=fixture({signatureVerification:{envelopeId:"TRIAL-ENV-001",finalHash:"b".repeat(64)}});
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="STAFF_SIGNATURE_VERIFICATION_CHANGED");
 assert.equal(f.events.includes("ISSUED"),false);
});

test("D49-F10–F12 rejects mismatched envelope IDs and never issues from an unverified envelope",async()=>{
 const f=fixture();
 f.adapters.envelopeId="OTHER-ENVELOPE";
 await assert.rejects(()=>completeStaffFormAfterVerifiedSignature(f.adapters),e=>e.code==="STAFF_SIGNATURE_ENVELOPE_MISMATCH");
 assert.equal(f.events.includes("ISSUED"),false);
});
