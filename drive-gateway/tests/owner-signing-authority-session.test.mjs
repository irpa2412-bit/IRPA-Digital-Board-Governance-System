import test from "node:test";
import assert from "node:assert/strict";
import {createEnvelope} from "../src/signing.mjs";
import {assertOwnerSigningSessionCurrent} from "../src/accessAuthoritySession.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";
import {sha256Hex} from "../src/util.mjs";

const NOW=new Date("2026-12-14T03:00:00.000Z");
async function setup(){
 const meta=memoryMeta(),storage=memoryStorage();
 const bytes=new Uint8Array(Buffer.from("%PDF-1.4\n% role-session test\n","utf8"));
 const stored=await storage.put({path:"role-session.pdf",bytes,contentType:"application/pdf",metadata:{}});
 await meta.create("documents","DOC-ROLE-1",{id:"DOC-ROLE-1",status:"Stored",ownerUid:"dual-office-uid",primaryStorageId:stored.id,sha256:await sha256Hex(bytes),fileName:"role-session.pdf",title:"Role session contract"});
 let currentRole="Executive Director",revision="rev-ed";
 const ctx={
  env:{IRPA_ENVIRONMENT:"test",DRIVE_MOCK:"true"},meta,storage,allowReturnTokens:true,
  config:{appUrl:"https://irpa.or.tz",ttlDays:14},
  now:()=>new Date(NOW),
  getAccessAuthoritySession:async user=>({uid:user.uid,authorityRole:currentRole,revision}),
  sendInvitation:async()=>({ok:true}),
  resolveEnvelopeDataEnvironment:async()=>null,
  logger:{error(){}}
 };
 const user={uid:"dual-office-uid",email:"dual.office@example.org",name:"Daniel Mollel"};
 return{ctx,user,meta,setRole(role,rev){currentRole=role;revision=rev}};
}
async function create(state,title){
 return createEnvelope(state.ctx,state.user,{documentId:"DOC-ROLE-1",signingMode:"Sequential",signers:[{
  uid:state.user.uid,email:state.user.email,name:"Daniel Mollel",title,
  roleAssignments:[{role:"Board Member",title:"Browser-supplied alternate"}],order:1
 }],fields:[]});
}
test("owner signer title and role assignment are taken only from the current Gateway authority session",async()=>{
 const state=await setup();
 const created=await create(state,"Browser-supplied title");
 const envelope=await state.meta.get("envelopes",created.envelopeId);
 const signer=envelope.signers[0];
 assert.equal(envelope.createdByAuthority,"Executive Director");
 assert.equal(envelope.authoritySource,"access authority gate session");
 assert.equal(signer.signerTitle,"Executive Director");
 assert.equal(signer.title,"Executive Director");
 assert.equal(signer.authoritySource,"access authority gate session");
 assert.equal(signer.roleAssignments.length,1);
 assert.equal(signer.roleAssignments[0].role,"Executive Director");
 assert.notEqual(signer.title,"Browser-supplied title");
 assert.equal(envelope.events[0].authorityRole,"Executive Director");
});
test("switching the session changes new envelopes but preserves existing envelope authority",async()=>{
 const state=await setup();
 const first=await create(state,"Untrusted title");
 state.setRole("Board Secretary","rev-bs");
 const second=await create(state,"Another untrusted title");
 const firstRecord=await state.meta.get("envelopes",first.envelopeId);
 const secondRecord=await state.meta.get("envelopes",second.envelopeId);
 assert.equal(firstRecord.createdByAuthority,"Executive Director");
 assert.equal(firstRecord.signers[0].signerTitle,"Executive Director");
 assert.equal(secondRecord.createdByAuthority,"Board Secretary");
 assert.equal(secondRecord.signers[0].signerTitle,"Board Secretary");
});
test("production envelope creation fails closed without a Gateway authority session",async()=>{
 const state=await setup();
 state.ctx.env={IRPA_ENVIRONMENT:"production",DRIVE_MOCK:"false"};
 state.ctx.getAccessAuthoritySession=async()=>null;
 await assert.rejects(()=>create(state,"Untrusted title"),error=>error.status===403&&error.code==="ACCESS_AUTHORITY_REQUIRED");
});

test("an open owner signing screen is blocked when the authority session revision changes",()=>{
 const original={authorityRole:"Executive Director",revision:"rev-ed"};
 const switched={authorityRole:"Board Secretary",revision:"rev-bs"};
 assert.throws(()=>assertOwnerSigningSessionCurrent(original,switched),error=>error.status===409&&error.code==="ACCESS_AUTHORITY_CHANGED"&&/Reload the signing screen/.test(error.message));
 assert.equal(assertOwnerSigningSessionCurrent(original,original),true);
});
