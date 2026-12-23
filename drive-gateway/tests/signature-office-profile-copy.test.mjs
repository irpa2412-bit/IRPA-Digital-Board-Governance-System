import test from "node:test";
import assert from "node:assert/strict";
import { distributeCompletedPersonalCopies } from "../src/signatureDistribution.mjs";
import { persistCompletedSignatureEnvelope } from "../src/signatureMirror.mjs";
import { sha256Hex } from "../src/util.mjs";

const actor=()=>crypto.randomUUID();
const opaque=()=>crypto.randomUUID().replace(/-/g,"");

function memoryMeta(initial=[]){
 const records=new Map(initial.map(([collection,id,value])=>[collection+"/"+id,{...value,_v:1}]));
 return {
  async get(collection,id){return records.get(collection+"/"+id)||null;},
  async create(collection,id,value){const key=collection+"/"+id;if(records.has(key))throw new Error("exists");records.set(key,{...value,_v:1});},
  async update(collection,id,patch){const key=collection+"/"+id,prior=records.get(key)||{};records.set(key,{...prior,...patch,_v:Number(prior._v||0)+1});},
  async list(collection){return [...records.entries()].filter(([key])=>key.startsWith(collection+"/")).map(([,value])=>value);}
 };
}

test("the office owner copy is stored inside the mapped profile folder, not the acting account folder",async()=>{
 const ownerUid=actor(),inviteeUid=actor(),ownerProfileId=opaque(),folderId=opaque(),envelopeId=opaque();
 const bytes=new TextEncoder().encode("fixture signed PDF bytes"),finalHash=await sha256Hex(bytes),writes=[];
 const meta=memoryMeta([["envelopes",envelopeId,{id:envelopeId,completion:{files:[]}}]]);
 const ctx={
  meta,now:()=>new Date("2026-12-22T12:00:00.000Z"),logger:{error(){}},
  storage:{
   async get(){return bytes;},
   async put(options){writes.push({...options,bytes:new Uint8Array(options.bytes)});return{id:"stored-"+writes.length,link:"drive://stored-"+writes.length};}
  }
 };
 const envelope={id:envelopeId,status:"Completed",createdBy:ownerUid,ownerUid,ownerProfileId,ownerProfileFolderId:folderId,documentId:opaque(),signers:[
  {id:opaque(),uid:ownerUid,profileUid:ownerUid,status:"Signed"},
  {id:opaque(),uid:inviteeUid,profileUid:inviteeUid,status:"Signed"}
 ]};
 const completion={primaryStorageId:"fixture-primary",finalHash,fileName:"completed-document.pdf",completedAt:"2026-12-22T12:00:00.000Z",files:[]};
 const result=await distributeCompletedPersonalCopies(ctx,envelope,completion,{bytes});
 const officeWrite=writes.find(write=>write.metadata?.recipientProfileId===ownerProfileId);
 const signerWrite=writes.find(write=>write.metadata?.recipientUid===inviteeUid);
 assert.ok(officeWrite);
 assert.equal(officeWrite.parentFolderId,folderId);
 assert.equal(officeWrite.path,"completed-document.pdf");
 assert.equal(officeWrite.metadata.recipientUid,null);
 assert.equal(officeWrite.metadata.recipientIdentityType,"profile");
 assert.deepEqual(officeWrite.bytes,bytes);
 assert.ok(signerWrite);
 assert.equal(signerWrite.parentFolderId,undefined);
 assert.equal(writes.some(write=>write.metadata?.recipientUid===ownerUid),false);
 assert.equal(result.files.filter(file=>file.kind==="owner-copy").length,1);
 assert.equal(result.files.find(file=>file.kind==="owner-copy").recipientProfileId,ownerProfileId);
 assert.equal(result.files.some(file=>file.kind==="signer-copy"&&file.recipientUid===ownerUid),false);
 assert.equal(completion.finalHash,finalHash);
});

test("office ownership adds profile attribution without rewriting signed content, QR data or audit events",async()=>{
 const ownerUid=actor(),inviteeUid=actor(),ownerProfileId=opaque(),folderId=opaque(),envelopeId=opaque(),documentId=opaque();
 const finalHash=opaque(),qrPayload=opaque(),updates=[];
 const envelope={id:envelopeId,externalReference:opaque(),documentId,title:"Fixture controlled document",createdBy:ownerUid,ownerUid,ownerProfileId,ownerProfileFolderId:folderId,ownerName:"Registered office identity",ownerTitle:"Executive Director",confidentialityLevel:"L2",status:"Completed",signers:[
  {id:opaque(),uid:ownerUid,profileUid:ownerUid,status:"Signed",signedAt:"2026-12-22T11:00:00.000Z",name:"Registered office identity",role:"Executive Director"},
  {id:opaque(),uid:inviteeUid,profileUid:inviteeUid,status:"Signed",signedAt:"2026-12-22T11:30:00.000Z"}
 ]};
 const completion={primaryStorageId:opaque(),finalHash,completedAt:"2026-12-22T12:00:00.000Z",signerEvidence:[],files:[
  {kind:"owner-copy",recipientProfileId:ownerProfileId,id:opaque()},
  {kind:"signer-copy",signerId:envelope.signers[1].id,recipientUid:inviteeUid,id:opaque()}
 ]};
 const originalCompletion=structuredClone(completion);
 const existing={documentId,title:envelope.title,recordOrigin:"PRODUCTION",trialData:false,qrPayload,qrCode:"fixture-qr",signedDocumentHash:finalHash,confidentialityLevel:"L2"};
 const getDocument=async path=>{
  if(path==="signatureEnvelopes/"+envelope.externalReference)return existing;
  if(path.startsWith("signatureEvents/"))return {immutable:true};
  return null;
 };
 const updateDocument=async(path,patch)=>updates.push({path,patch});
 await persistCompletedSignatureEnvelope({envelope,completion,getDocument,updateDocument,now:()=>"2026-12-22T12:00:00.000Z"});
 const ownerRecord=updates.find(item=>item.path.startsWith("signatures/")&&item.patch.copyRole==="OfficeOwner");
 assert.ok(ownerRecord);
 assert.equal(ownerRecord.patch.ownerProfileId,ownerProfileId);
 assert.equal(ownerRecord.patch.profileId,ownerProfileId);
 assert.equal(ownerRecord.patch.bucketFolderId,folderId);
 assert.equal(ownerRecord.patch.signerUid,ownerUid);
 assert.equal(ownerRecord.patch.signerArchiveFileId,completion.files[0].id);
 assert.equal(ownerRecord.patch.gatewayDocumentHash,finalHash);
 assert.equal(ownerRecord.patch.signedDocumentHash,finalHash);
 assert.equal(updates.some(item=>Object.keys(item.patch).some(key=>/^qr/i.test(key))),false);
 assert.equal(updates.some(item=>item.path.startsWith("signatureEvents/")),false);
 assert.deepEqual(completion,originalCompletion);
 assert.equal(existing.qrPayload,qrPayload);
 assert.equal(existing.qrCode,"fixture-qr");
});
