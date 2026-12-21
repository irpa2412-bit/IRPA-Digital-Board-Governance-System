import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createDocumentsStorageManagerRouter} from "../src/documentsStorageManager.mjs";

const NOW="2026-12-21T10:00:00.000Z";
const bytesFor=value=>new TextEncoder().encode(value);
function fixture({documents=null,deleteStatus=204,trashAfterDelete=false,mediaByFile=null,quota={usage:"500",limit:"5000",usageInDrive:"450"},firestore=null}={}){
 const docs=documents||{doc1:{documentId:"doc1",ownerUid:"owner",recordOrigin:"TRIAL",title:"Test file",reference:"IRPA-TEST-001",documentType:"Administrative",archiveCategory:"Administrative Documents",status:"WORKING",documentDate:"2026-12-01",fileId:"file1",fileName:"test.pdf",contentType:"application/pdf",fileSize:100,sha256:"a".repeat(64)}};
 const deleted=new Set(),audits=[],calls=[],fileOwners=new Map();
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
    calls.push({method,fileId});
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
   if(deleted.has(fileId)&&trashAfterDelete)return{ok:true,status:200,json:async()=>({id:fileId,trashed:true})};
   if(deleted.has(fileId))return{ok:false,status:404,json:async()=>({error:{message:"File not found"}})};
   return{ok:true,status:200,json:async()=>({id:fileId,trashed:false})};
  },
  getDocument:async(_env,_identity,documentId)=>docs[documentId]||null,
  listDocuments:async()=>Object.values(docs),
  commitDocumentAndAudit:async(_env,claims,documentId,patch,event,details)=>{
   audits.push({documentId,actorUid:claims.user_id,event,details,patch});
   docs[documentId]={...docs[documentId],...patch};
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
 return{call,docs,deleted,audits,calls,deps,env,fileOwners};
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

test("only the authenticated document owner can preview deletion",async()=>{
 const f=fixture({documents:{doc1:{...oldDocument(),ownerUid:"another-user",recordOrigin:"TRIAL"}}});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove my duplicate"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/Only the authenticated owner/);
});

test("explicit TRIAL document is eligible for direct disposal",async()=>{
 const f=fixture();
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove test fixture"});
 assert.equal(result.body.count,1);
 assert.equal(result.body.totalBytes,100);
 assert.equal(result.body.eligible[0].trial,true);
});

test("real meeting records are blocked regardless of ED authorisation",async()=>{
 const target=oldDocument({meetingId:"meeting-1"});
 const f=fixture({documents:{doc1:target},firestore:workflowRecords(target)});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1",authorizationWorkflowId:"wf1"}],reason:"Archive cleanup"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/real meeting/);
});

test("documents within the ten-year retention period are blocked",async()=>{
 const f=fixture({documents:{doc1:oldDocument({documentDate:"2022-01-01"})}});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Storage cleanup"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/ten-year retention/);
});

test("the only copy of a governance record is blocked",async()=>{
 const f=fixture({documents:{doc1:{...oldDocument({recordOrigin:"TRIAL"}),isGovernanceRecord:true}}});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove trial"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/identical copy is retained/);
});

test("documents linked to Finance or approvals are blocked even when marked TRIAL",async()=>{
 const f=fixture({documents:{doc1:{...oldDocument({recordOrigin:"TRIAL"}),archiveCategory:"Finance Documents"}}});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove trial"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/approval, Finance or Procurement/);
});

test("a separate active approval workflow link blocks disposal",async()=>{
 const target={...oldDocument({recordOrigin:"TRIAL"})};
 const records={"workflowActions/other":{id:"other",status:"Under Review",sourceRecordId:target.documentId}};
 const f=fixture({documents:{doc1:target},firestore:records});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove test"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/linked to an active authorisation\/approval workflow/);
});

test("non-TRIAL disposal requires a completed DIO signature before ED approval",async()=>{
 const target=oldDocument();
 const f=fixture({documents:{doc1:target},firestore:workflowRecords(target)});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1",authorizationWorkflowId:"wf1"}],reason:"Dispose expired administrative record"});
 assert.equal(result.body.count,1);
 assert.equal(result.body.eligible[0].trial,false);
});

test("DIO signature after ED approval is refused",async()=>{
 const target=oldDocument();
 const records=workflowRecords(target);
 records["signatureEnvelopes/env1"].signers[0].signedAt="2026-12-03T10:00:00.000Z";
 records["signatureEnvelopes/env1"].completedAt="2026-12-03T10:00:00.000Z";
 const f=fixture({documents:{doc1:target},firestore:records});
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1",authorizationWorkflowId:"wf1"}],reason:"Dispose expired administrative record"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/before the ED approval/);
});

test("Drive deletion failure leaves the file metadata untombstoned and records the failure",async()=>{
 const f=fixture({deleteStatus:500});
 const result=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove trial test"});
 assert.equal(result.body.results[0].deleted,false);
 assert.equal(f.docs.doc1.storageDeletedFileIds,undefined);
 assert.ok(f.audits.some(event=>event.event==="STORAGE_DELETE_REQUESTED"));
 assert.ok(f.audits.some(event=>event.event==="STORAGE_DELETE_FAILED"));
});

test("same-size duplicate cleanup verifies SHA-256, keeps one copy and permanently deletes the other",async()=>{
 const first={...oldDocument({documentId:"doc1",recordOrigin:"TRIAL",fileId:"file1"})};
 const second={...oldDocument({documentId:"doc2",recordOrigin:"TRIAL",fileId:"file2"})};
 const f=fixture({documents:{doc1:first,doc2:second}});
 const preview=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1",keepDocumentId:"doc2",keepFileId:"file2"}],reason:"Remove duplicate"});
 assert.equal(preview.body.count,1);
 const result=await f.call("/api/document-lifecycle/storage/delete",{items:preview.body.eligible,reason:"Remove duplicate"});
 assert.equal(result.body.deletedCount,1);
 assert.equal(result.body.results[0].verifiedAbsentFromDriveAndTrash,true);
 assert.ok(f.deleted.has("file1"));
 assert.equal(f.docs.doc1.storageDeletedFileIds[0],"file1");
 assert.equal(f.docs.doc2.storageDeletedFileIds,undefined);
 const audit=f.audits.find(event=>event.event==="STORAGE_FILE_PERMANENTLY_DELETED");
 assert.equal(audit.actorUid,"owner");
 assert.equal(audit.details.reason,"Remove duplicate");
 assert.equal(audit.details.sizeBytes,100);
 assert.equal(audit.details.verifiedAbsentFromDriveAndTrash,true);
});

test("same-size files with different SHA-256 content are provisional candidates, not duplicates",async()=>{
 const first={...oldDocument({documentId:"doc1",recordOrigin:"TRIAL",fileId:"file1"})};
 const second={...oldDocument({documentId:"doc2",recordOrigin:"TRIAL",fileId:"file2",sha256:"b".repeat(64)})};
 const f=fixture({documents:{doc1:first,doc2:second},mediaByFile:{file1:bytesFor("first bytes"),file2:bytesFor("different bytes")}});
 const listed=await f.call("/api/document-lifecycle/storage/list",{});
 assert.ok(listed.body.duplicateGroups.some(group=>group.matchType==="SIZE"&&group.verified===false));
 const result=await f.call("/api/document-lifecycle/storage/preview-delete",{items:[{documentId:"doc1",fileId:"file1",keepDocumentId:"doc2",keepFileId:"file2"}],reason:"Remove suspected duplicate"});
 assert.equal(result.body.count,0);
 assert.match(result.body.blocked[0].reason,/hashes differ/);
});

test("Drive quota meter returns used and total values",async()=>{
 const f=fixture({quota:{usage:"4096",limit:"8192",usageInDrive:"3000"}});
 const result=await f.call("/api/document-lifecycle/storage/list",{});
 assert.equal(result.body.driveQuota.used,4096);
 assert.equal(result.body.driveQuota.total,8192);
 assert.equal(result.body.items.length,1);
});

test("emergency Firestore and R2 references are listed but are not Drive-deletable",async()=>{
 const doc={documentId:"doc1",ownerUid:"owner",recordOrigin:"TRIAL",title:"Emergency-backed report",documentType:"Administrative",storageReference:{provider:"firestore-emergency",uri:"firestore-emergency://em1"},storageUri:"firestore-emergency://em1",storageProvider:"r2",primaryStorageId:"r2-object-1",fileSize:2048};
 const f=fixture({documents:{doc1:doc}});
 const result=await f.call("/api/document-lifecycle/storage/list",{});
 assert.ok(result.body.items.some(item=>item.provider==="firestore-emergency"));
 assert.ok(result.body.items.some(item=>item.provider==="r2"));
 assert.ok(result.body.items.every(item=>!item.fileId));
});

test("Drive quota meter reflects storage released after permanent deletion",async()=>{
 const f=fixture({quota:{usage:"500",limit:"5000",usageInDrive:"450"}});
 const before=await f.call("/api/document-lifecycle/storage/list",{});
 assert.equal(before.body.driveQuota.used,500);
 await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove test record"});
 const after=await f.call("/api/document-lifecycle/storage/list",{});
 assert.equal(after.body.driveQuota.used,400);
 assert.equal(after.body.driveQuota.total,5000);
});

test("files.delete is verified absent from Drive and Trash before metadata tombstone",async()=>{
 const f=fixture();
 const result=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove test record"});
 assert.equal(result.body.results[0].verifiedAbsentFromDriveAndTrash,true);
 assert.ok(f.docs.doc1.storageDeletedFileIds.includes("file1"));
 assert.equal(f.audits.find(event=>event.event==="STORAGE_FILE_PERMANENTLY_DELETED").details.driveGetAfterDeleteStatus,404);
});

test("a file still in Drive Trash is not tombstoned as permanently deleted",async()=>{
 const f=fixture({trashAfterDelete:true});
 const result=await f.call("/api/document-lifecycle/storage/delete",{items:[{documentId:"doc1",fileId:"file1"}],reason:"Remove test record"});
 assert.equal(result.body.results[0].deleted,false);
 assert.equal(f.docs.doc1.storageDeletedFileIds,undefined);
 assert.match(result.body.results[0].error,/still in Trash/);
});


test("storage manager rejects bulk selection in preview and delete without touching any Drive file",async()=>{
 const f=fixture({documents:{doc1:{...oldDocument({recordOrigin:"TRIAL",fileId:"file1"})},doc2:{...oldDocument({documentId:"doc2",recordOrigin:"TRIAL",fileId:"file2"})}}});
 const selections=[{documentId:"doc1",fileId:"file1"},{documentId:"doc2",fileId:"file2"}];
 const preview=await f.call("/api/document-lifecycle/storage/preview-delete",{items:selections,reason:"test bulk rejection"});
 assert.equal(preview.status,400);
 const deletion=await f.call("/api/document-lifecycle/storage/delete",{items:selections,reason:"test bulk rejection"});
 assert.equal(deletion.status,400);
 assert.equal(f.calls.length,0);
 assert.equal(f.deleted.size,0);
});

test("Documents Storage Manager exposes read-only inventory while recovery-safe selection is unresolved",()=>{
 const page=fs.readFileSync(new URL("../../src/pages/DocumentsStorageManager.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(page,/selectAllVerified|Select verified Drive files|selectedItems|preview-delete|Permanently delete|Confirm permanent deletion/);
 assert.match(page,/All deletion and duplicate-cleanup actions are suspended while document recovery and selection safeguards are repaired/);
 assert.match(page,/No stored file, institutional record, or archive item can be deleted from this screen/);
 assert.match(page,/Deletion controls/);
 assert.match(page,/>Disabled</);
});
