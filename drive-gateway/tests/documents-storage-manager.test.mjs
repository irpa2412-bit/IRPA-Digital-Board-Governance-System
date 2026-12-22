import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createDocumentsStorageManagerRouter,classifyStorageDocument} from "../src/documentsStorageManager.mjs";

const NOW="2026-12-21T10:00:00.000Z";
const bytesFor=value=>new TextEncoder().encode(value);
function fixture({documents=null,deleteStatus=204,trashAfterDelete=false,mediaByFile=null,quota={usage:"500",limit:"5000",usageInDrive:"450"},firestore=null}={}){
 const docs=documents||{doc1:{documentId:"doc1",ownerUid:"owner",recordOrigin:"TRIAL",title:"Test file",reference:"IRPA-TEST-001",documentType:"Administrative",archiveCategory:"Administrative Documents",status:"WORKING",documentDate:"2026-12-01",fileId:"file1",fileName:"test.pdf",contentType:"application/pdf",fileSize:100,sha256:"a".repeat(64)}};
 const deleted=new Set(),audits=[],calls=[],operations=[],fileOwners=new Map();
 for(const [documentId,doc] of Object.entries(docs))for(const field of ["fileId","driveFileId","archiveFileId","governanceArchiveFileId","signedArchiveFileId","finalArchiveFileId","primaryStorageId","workbookFileId"])if(doc[field])fileOwners.set(doc[field],{documentId,doc});
 const fsRecords=firestore||{};
 const media=mediaByFile||{};
 const deps={
  json:(body,status=200)=>({body,status}),
  corsHeaders:()=>({}),
  getDriveAccessToken:async()=>"drive-token",
  driveFetch:async(_env,_token,path)=>{
   if(path.startsWith("/drive/v3/about"))return{storageQuota:quota};
   const fileId=decodeURIComponent(path.split("/files/")[1].split("?")[0]);
   const entry=fileOwners.get(fileId);
   if(!entry)throw new Error("Drive file not found.");
   return{id:fileId,name:entry.doc.fileName||"file.pdf",mimeType:"application/pdf",size:String(entry.doc.fileSize||100),createdTime:"2026-01-01T00:00:00.000Z",modifiedTime:"2026-01-02T00:00:00.000Z",trashed:false,description:JSON.stringify({irpaGovernance:true,documentId:entry.documentId,ownerUid:entry.doc.ownerUid,sha256:entry.doc.sha256||"a".repeat(64)})};
  },
  fetch:async(url,options={})=>{
   const fileId=decodeURIComponent(String(url).split("/files/")[1].split("?")[0]);
   const method=String(options.method||"GET").toUpperCase();
   if(method==="DELETE"){
    calls.push({method,fileId});operations.push("drive-delete:"+fileId);
    if(deleteStatus>=300)return{ok:false,status:deleteStatus};
    deleted.add(fileId);
    if(quota.usage!==undefined)quota.usage=String(Math.max(0,Number(quota.usage)-100));
    if(quota.usageInDrive!==undefined)quota.usageInDrive=String(Math.max(0,Number(quota.usageInDrive)-100));
    return{ok:true,status:deleteStatus};
   }
   if(String(url).includes("alt=media")){
    const content=media[fileId]||bytesFor("identical test bytes");
    return{ok:true,status:200,arrayBuffer:async()=>content.buffer.slice(content.byteOffset,content.byteOffset+content.byteLength)};
   }
   if(deleted.has(fileId)&&trashAfterDelete){operations.push("drive-verify:"+fileId);return{ok:true,status:200,json:async()=>({id:fileId,trashed:true})};}
   if(deleted.has(fileId)){operations.push("drive-verify:"+fileId);return{ok:false,status:404,json:async()=>({error:{message:"File not found"}})};}
   return{ok:true,status:200,json:async()=>({id:fileId,trashed:false})};
  },
  getDocument:async(_env,_identity,documentId)=>docs[documentId]||null,
  listDocuments:async()=>Object.values(docs),
  commitDocumentAndAudit:async(_env,claims,documentId,patch,event,details)=>{
   audits.push({documentId,actorUid:claims.user_id,event,details,patch});operations.push("audit:"+event);docs[documentId]={...docs[documentId],...patch};
  },
  getFirestoreAdminAccessToken:async()=>"firestore-token",
  getFirestoreDocument:async(_env,path)=>fsRecords[path]||null,
  getFirestoreDocumentsByField:async(_env,collectionName,fieldName,value)=>Object.entries(fsRecords).filter(([path,record])=>path.startsWith(collectionName+"/")&&record?.[fieldName]===value).map(([path,record])=>({name:"projects/demo/databases/(default)/documents/"+path,...record})),
  firestoreDocumentToPlain:value=>value,
  recordLifecycleFailure:async()=>{}
 };
 const router=createDocumentsStorageManagerRouter(deps);
 const env={DOCUMENTS_STORAGE_MANAGER_ENABLED:"true"};
 const call=async(path,body={},method="POST",extra={})=>{
  const request=new Request("https://gateway.example"+path,{method,headers:{"content-type":"application/json"},...(method==="GET"?{}:{body:JSON.stringify(body)})});
  return router(request,extra.env||env,{pathname:path,method,claims:extra.claims||{user_id:"owner"},identity:extra.identity||{uid:"owner"}});
 };
 return{call,docs,deleted,audits,calls,operations,deps,env,fileOwners};
}
function oldDocument(overrides={}){return{documentId:"doc1",ownerUid:"owner",recordOrigin:"PRODUCTION",title:"Old administrative report",reference:"IRPA-DOC-001",documentType:"Administrative",archiveCategory:"Administrative Documents",status:"WORKING",documentDate:"2010-01-01",fileId:"file1",fileName:"report.pdf",contentType:"application/pdf",fileSize:100,sha256:"a".repeat(64),...overrides};}
function workflowRecords(target){
 return{
  "workflowActions/wf1":{
   id:"wf1",workflowType:"Authorization",module:"Authorization & Approvals",status:"Approved",requestCategory:"Asset / Property",
   requestedByUid:"owner",reviewerUid:"dio",approverUid:"ed",supportingDocumentId:"authdoc",sourceRecordType:"Document",sourceRecordId:target.documentId,sourceRecordReference:target.reference,
   applicationDetails:{assetAction:"Disposal",assetDescription:"Storage disposal of Document ID: "+target.documentId+"; Reference: "+target.reference},
   approvedAt:"2026-12-02T10:00:00.000Z",
   history:[{status:"Approved",actorUid:"ed",at:"2026-12-02T10:00:00.000Z"}],
   decisionRecord:{recordedByUid:"ed"}
  },
  "members/dio":{status:"Active",role:"Director Internal Oversight"},
  "employees/dio":null,
  "members/ed":{status:"Active",role:"Executive Director"},
  "employees/ed":null,
  "documents/authdoc":{documentId:"authdoc",ownerUid:"owner",title:"DIO-signed disposal authorisation",status:"SIGNED",signatureStatus:"COMPLETED",signatureEnvelopeId:"env1"},
  "signatureEnvelopes/env1":{documentId:"authdoc",status:"Completed",completion:{finalHash:"b".repeat(64)},signers:[{uid:"dio",status:"Signed",signedAt:"2026-12-01T10:00:00.000Z"}],completedAt:"2026-12-01T10:00:00.000Z"}
 };
}

test("feature flag is OFF by default and blocks storage mutation",async()=>{
 const f=fixture();const status=await f.call("/api/document-lifecycle/storage/status",{}, "GET",{env:{}});
 assert.equal(status.body.enabled,false);
 const blocked=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"test"},"POST",{env:{}});
 assert.equal(blocked.status,404);
 assert.equal(f.calls.length,0);
});

test("permanent TRIAL deletion verifies Drive absence before tombstoning metadata and auditing",async()=>{
 const f=fixture({documents:{doc1:oldDocument({recordOrigin:"TRIAL",environment:"TRIAL",documentDate:"2026-12-01"})}});
 const items=[{documentId:"doc1",fileId:"file1"}];
 const preview=await f.call("/api/document-lifecycle/storage/preview-delete",{items,reason:"Remove obsolete trial fixture"});
 assert.equal(preview.status,200);
 assert.equal(preview.body.canDelete,true);
 const result=await f.call("/api/document-lifecycle/storage/delete",{items,reason:"Remove obsolete trial fixture",confirmation:"DELETE PERMANENTLY"});
 assert.equal(result.status,200);
 assert.equal(result.body.deletedCount,1);
 assert.equal(result.body.totalBytesFreed,100);
 assert.equal(f.deleted.has("file1"),true);
 assert.deepEqual(f.operations,["audit:STORAGE_DELETE_REQUESTED","drive-delete:file1","drive-verify:file1","audit:STORAGE_PERMANENTLY_DELETED"]);
 assert.deepEqual(f.docs.doc1.storageDeletedFileIds,["file1"]);
 assert.equal(f.docs.doc1.storageDeletionStatus,"PERMANENTLY_DELETED");
 assert.equal(f.audits.filter(row=>row.event==="STORAGE_PERMANENTLY_DELETED").length,1);
});

test("Drive failure or Trash-only result never tombstones metadata",async()=>{
 for(const options of [{deleteStatus:403},{deleteStatus:204,trashAfterDelete:true}]){
  const f=fixture({documents:{doc1:oldDocument({recordOrigin:"TRIAL",environment:"TRIAL"})},...options});
  const result=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Trial cleanup",confirmation:"DELETE PERMANENTLY"});
  assert.equal(result.status,207);
  assert.equal(result.body.deletedCount,0);
  assert.equal(f.docs.doc1.storageDeletedFileIds,undefined);
  assert.equal(f.audits.some(row=>row.event==="STORAGE_PERMANENTLY_DELETED"),false);
 }
});

test("multi-select preflight blocks all deletion when any selected file is protected",async()=>{
 const f=fixture({documents:{
  doc1:oldDocument({recordOrigin:"TRIAL",environment:"TRIAL"}),
  doc2:oldDocument({documentId:"doc2",fileId:"file2",recordOrigin:"PRODUCTION",meetingDate:"2026-12-01",documentType:"Meeting Minutes"})
 }});
 const result=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"},{documentId:"doc2",fileId:"file2"}],reason:"Bulk cleanup",confirmation:"DELETE PERMANENTLY"});
 assert.equal(result.status,409);
 assert.equal(f.calls.length,0);
 assert.equal(f.docs.doc1.storageDeletedFileIds,undefined);
});

test("only the authenticated owner can permanently delete a document",async()=>{
 const f=fixture();
 const result=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Owner cleanup",confirmation:"DELETE PERMANENTLY"},"POST",{claims:{user_id:"other"},identity:{uid:"other"}});
 assert.equal(result.status,409);
 assert.equal(f.calls.length,0);
});

test("retention and finance/approval policy blocks remain enforced",()=>{
 const meeting=classifyStorageDocument(oldDocument({recordOrigin:"PRODUCTION",meetingDate:"2026-12-01"}));
 assert.equal(meeting.allowed,false);
 assert.match(meeting.reason,/real meeting/);
 const recent=classifyStorageDocument(oldDocument({recordOrigin:"PRODUCTION",documentDate:"2020-01-01"}),{now:new Date("2026-12-22T00:00:00Z")});
 assert.equal(recent.allowed,false);
 assert.match(recent.reason,/ten-year retention/);
 const finance=classifyStorageDocument(oldDocument({recordOrigin:"TRIAL",financeRecordId:"FIN-1"}));
 assert.equal(finance.allowed,false);
 assert.match(finance.reason,/approval, Finance or Procurement/);
 const governanceTrial=classifyStorageDocument(oldDocument({recordOrigin:"TRIAL",isGovernanceRecord:true}));
 assert.equal(governanceTrial.allowed,true);
 const undated=classifyStorageDocument(oldDocument({recordOrigin:"PRODUCTION",documentDate:"",date:"",issuedAt:"",meetingDate:"",meetingFinalDate:"",proceedingsDate:"",createdAt:"2010-01-01",uploadedAt:"2010-01-01"}),{now:new Date("2026-12-22T00:00:00Z")});
 assert.equal(undated.allowed,false);
 assert.match(undated.reason,/document\/proceedings date is missing/);
 const governanceOnlyCopy=classifyStorageDocument(oldDocument({recordOrigin:"PRODUCTION",isGovernanceRecord:true,documentDate:"2010-01-01"}),{now:new Date("2026-12-22T00:00:00Z")});
 assert.equal(governanceOnlyCopy.allowed,false);
 assert.match(governanceOnlyCopy.reason,/identical copy/);
});

test("non-TRIAL deletion requires the existing ED workflow and DIO-signed authorisation evidence",async()=>{
 const target=oldDocument({recordOrigin:"PRODUCTION",documentDate:"2010-01-01"});
 const noApproval=fixture({documents:{doc1:target}});
 const blocked=await noApproval.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Expired record"});
 assert.equal(blocked.body.canDelete,false);
 assert.match(blocked.body.items[0].reason,/ED authorisation/);
 const f=fixture({documents:{doc1:target},firestore:workflowRecords(target)});
 const allowed=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1",authorizationWorkflowId:"wf1"}],reason:"Expired record"});
 assert.equal(allowed.body.canDelete,true);
 assert.equal(allowed.body.items[0].authorization.signatureEnvelopeId,"env1");
});

test("read-only storage inventory remains available and never deletes files",async()=>{
 const f=fixture();
 const result=await f.call("/api/document-lifecycle/storage/list",{});
 assert.equal(result.status,200);
 assert.equal(result.body.items.length,1);
 assert.equal(f.calls.length,0);
});

test("Documents Storage Manager exposes guarded multi-select permanent deletion and inventory",()=>{
 const page=fs.readFileSync(new URL("../../src/pages/DocumentsStorageManager.jsx",import.meta.url),"utf8");
 assert.match(page,/selectedKeys/);
 assert.match(page,/previewDocumentsStorageDeletion/);
 assert.match(page,/deleteDocumentsStorageItems/);
 assert.match(page,/Permanently delete selected files/);
 assert.match(page,/This cannot be undone/);
 assert.match(page,/Select all listed files/);
 assert.match(page,/Drive storage used/);
 assert.match(page,/Duplicate finder/);
});
