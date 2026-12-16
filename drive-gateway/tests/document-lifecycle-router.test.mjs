import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDocumentLifecycleRouter, buildMultipartBody } from "../src/documentLifecycle.mjs";
import { documentAuthorizedRolesForType, IRPA_OTHER_INCOME_CATEGORIES, IRPA_CASH_RECEIPT_ISSUER_ROLES, IRPA_CASH_RECEIPT_RECONCILER_ROLES } from "../../src/documents/irpaDocumentTypes.mjs";
import { resolveActivatedIdentity } from "../src/identityResolver.mjs";
import { createStorageReference } from "../src/storageReference.mjs";
import { sha256 } from "../src/stampCore.mjs";

function plain(fields){return Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[k,v?.stringValue??v?.booleanValue??v?.integerValue??(v?.arrayValue?.values||undefined)]));}
function makeDeps(state){
  return {
    FIREBASE_PROJECT_ID:"irpa-digital-board-governance",
    getFirebaseProjectId:()=> "demo-project",
    getDocumentAuthoritySession:async()=>state.authorityRole?({authorityRole:state.authorityRole}):null,
    verifyDocumentAuthority:async({expectedRole})=>{if(state.authorityRole!==expectedRole)throw Object.assign(new Error("The selected access authority does not permit this document action."),{status:403,code:"ACCESS_AUTHORITY_MISMATCH"});return{verified:true,authorityRole:state.authorityRole};},
    allowedContentTypes:new Set(["application/pdf","text/plain","image/png","image/jpeg"]),
    authenticateFirebaseRequest:async()=>state.profileOwner?({user_id:"profile-owner-1",email:"zz-test-profile-owner@example.invalid",token:"token"}):state.adminUser?({user_id:"admin-1",email:"administrator@irpa.or.tz",token:"token"}):state.researchUser?({user_id:"research-1",email:"research@irpa.or.tz",token:"token"}):state.reconcilerUser?({user_id:"finance-2",email:"finance2@irpa.or.tz",token:"token"}):({user_id:"emp-1",email:"employee@irpa.or.tz",token:"token"}),
    getFirestoreAdminAccessToken:async()=> "worker-admin-token",
    findIrpaDocumentByReference:async(_env,reference)=>state.linkedDocs?.[reference]||(state.linkedDoc?.reference===reference?state.linkedDoc:null),
    issueIrpaDocument:async(_env,input)=>{state.issueInput=input;return {...input.fields,documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-"+input.year+"-000007",sequence:7,sequenceYear:input.year,status:"WORKING",issuanceStatus:"PENDING_PDF",registrationNumber:input.registrationNumber,verificationToken:"a".repeat(40),issuedAt:"2026-12-14T00:00:00.000Z"};},
    getCashReceiptOfficialStamp:async()=>({verified:true,stampId:"executive-director",sha256:"b".repeat(64)}),
    applyCashReceiptOfficialStamp:async({bytes})=>{state.cashReceiptStampApplications=(state.cashReceiptStampApplications||0)+1;return{bytes:new Uint8Array([37,80,68,70,45,49,46,55]),stampId:"executive-director",stampSha256:"b".repeat(64)};},
    verifyIrpaDocument:async(_env,token)=>token==="a".repeat(40)?({valid:true,reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",issuedAt:"2026-12-14T00:00:00.000Z",amount:1250.5,currency:"TZS",status:"ISSUED"}):null,
    getInstitutionalProfileForUser:async(_env,claims)=>({memberRecord:null,employeeRecord:["emp-1","finance-2"].includes(claims.user_id)?{fields:{status:{stringValue:"Active"},department:{stringValue:"Finance"},roles:{arrayValue:{values:[{stringValue:"Finance Officer"}]}}}}:claims.user_id==="research-1"?{fields:{status:{stringValue:"Active"},department:{stringValue:"Research, Statistics and Knowledge"},roles:{arrayValue:{values:[{stringValue:"Research Officer"}]}}}}:null}),
    getFirestoreDocumentsByEmail:async()=>[],
    resolveActivatedIdentity,
    getFirestoreDocument:async(_env,path)=>{
      if(path==="adminProfiles/admin-1")return state.adminUser?{fields:{active:{booleanValue:true}}}:null;
      if(path==="signatureProfiles/profile-owner-1")return state.profileOwner?{fields:{status:{stringValue:state.profileOwnerStatus||"Active"},fixture:{booleanValue:true},recordOrigin:{stringValue:"TRIAL"}}}:null;
      if(path==="adminProfiles/emp-1")return null;
      if(path==="members/emp-1")return null;
      if(path==="employees/emp-1"||path==="employees/finance-2")return {fields:{status:{stringValue:"Active"},department:{stringValue:"Finance"},roles:{arrayValue:{values:[{stringValue:"Finance Officer"}]}}}};
      if(path==="employees/research-1")return {fields:{status:{stringValue:"Active"},department:{stringValue:"Research, Statistics and Knowledge"},roles:{arrayValue:{values:[{stringValue:"Research Officer"}]}}}};
      if(path.startsWith("documents/"))return state.docs[path.split("/").pop()]||null;
      if(path.startsWith("signatureEnvelopes/"))return state.envelopes?.[path.split("/").pop()]?{plain:state.envelopes[path.split("/").pop()]}:null;
      return null;
    },
    firestoreDocumentToPlain:doc=>doc?.plain||plain(doc?.fields),
    updateFirestoreDocument:async(_env,path,_token,fields)=>{const id=path.split("/").pop();if(path.startsWith("signatureEnvelopes/"))state.envelopes[id]={...(state.envelopes[id]||{}),...plain(fields)};return {ok:true};},
    verifyCanonicalSignatureEnvelope:state.verifyCanonicalSignatureEnvelope|| (async()=>({ok:false,error:"Canonical verification fixture not configured"})),
    getDriveAccessToken:async()=> "drive-token",
    driveFetch:async(_env,_token,path,options={})=>{
      if(options.method==="DELETE"){state.deletedFiles.push(path);if(state.failDelete)throw new Error("simulated Drive rollback failure");return {};}
      if(path.includes("/copy"))return {id:"copied-"+Math.random().toString(16).slice(2)};
      if(path.includes("?fields=id,name,mimeType,")&&path.includes("description,trashed")){const registered=Object.values(state.docs).find(row=>row.plain?.fileId&&path.includes(encodeURIComponent(row.plain.fileId)));return {id:registered?.plain.fileId||"drive-1",name:registered?.plain.fileName||"test.pdf",mimeType:"application/pdf",size:"4",description:JSON.stringify({irpaGovernance:true,irpaDocumentLifecycle:true,documentId:registered?.plain.documentId||"LIFE-test"})};}
      return {id:"drive-1",name:"test.pdf",mimeType:"application/pdf",size:"4"};
    },
    findOrCreateFolder:async(_env,_token,name)=>{state.folderCalls??=[];state.folderCalls.push(name);return "folder-"+name.replace(/\s+/g,"-");},
    fetch:async(url)=>{if(String(url).includes("documents:runQuery"))return new Response(JSON.stringify(Object.entries(state.docs||{}).map(([id,row])=>({document:{name:"projects/demo-project/databases/(default)/documents/documents/"+id,plain:row.plain||plain(row.fields)}}))),{status:200,headers:{"content-type":"application/json"}});if(String(url).includes("alt=media"))return new Response(state.downloadBytes||new TextEncoder().encode("test"),{status:200,headers:{"content-type":"application/pdf"}});return new Response(JSON.stringify({id:"drive-upload-1",name:"test.pdf",mimeType:"application/pdf",size:"4",webViewLink:"https://drive.example/test"}),{status:200,headers:{"content-type":"application/json"}});},
    recordLifecycleFailure:async(_env,claims,documentId,action,details)=>{state.failureEvents??=[];state.failureEvents.push({documentId,actorUid:claims.user_id,action,details});return {auditId:"failure-audit-1"};},
    commitDocumentAndAudit:async(_env,documentId,_token,documentFields,documentMask,auditFields,{createOnly=false}={})=>{
      if(state.failAudit)throw new Error("simulated atomic document/audit commit failure");
      if(createOnly&&state.docs[documentId])throw new Error("document already exists");
      const current=state.docs[documentId]?.fields||{};
      const next={...current};
      for(const key of documentMask){if(Object.hasOwn(documentFields,key))next[key]=documentFields[key];else delete next[key];}
      state.docs[documentId]={fields:next,plain:{...(state.docs[documentId]?.plain||{}),...plain(documentFields)}};
      state.writes.push({path:"documents/"+documentId,fields:documentFields});
      state.writes.push({path:"audit/"+documentId,fields:auditFields});
      return {ok:true};
    },
    json:(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json",...headers}}),
    corsHeaders:()=>({})
  };
}
const env={DOCUMENT_ISSUANCE_MODULE_ENABLED:"true",DOCUMENT_GOVERNANCE_ENFORCED:"true"};
function req(path,body){return new Request("https://example.test"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})}

test("restricted upload is denied server-side without restricted permission",async()=>{
  const state={docs:{},writes:[],deletedFiles:[]};const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{fileName:"x.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Restricted",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Restricted"}),env);
  assert.equal(response.status,403);assert.match(await response.text(),/Restricted document upload permission/);
});

test("active personal signature profile can upload ordinary documents but cannot grant category roles",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],profileOwner:true};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const ordinary=await router(req("/api/document-lifecycle/upload",{fileName:"ordinary.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Ordinary",documentType:"Other",archiveCategory:"Administrative Documents",classification:"Internal"}),env);
  assert.equal(ordinary.status,201);
  const forbidden=[
    {title:"Restricted",documentType:"Other",archiveCategory:"Administrative Documents",classification:"Restricted",code:"CATEGORY_RESTRICTED"},
    {title:"Administrator",documentType:"Administrator",archiveCategory:"Administrator Documents",classification:"Internal",code:"CATEGORY_ADMINISTRATOR"},
    {title:"Finance",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Internal",code:"CATEGORY_FINANCE"},
    {title:"Procurement",documentType:"Procurement",archiveCategory:"Procurement Documents",classification:"Internal",code:"CATEGORY_PROCUREMENT"},
    {title:"Research",documentType:"Research Archive",archiveCategory:"Research Documents",classification:"Confidential",code:"CATEGORY_RESEARCH"}
  ];
  for(const item of forbidden){
    const response=await router(req("/api/document-lifecycle/upload",{...item,fileName:"blocked.pdf",contentType:"application/pdf",base64:btoa("test")}),env);
    assert.equal(response.status,403,item.title+" category must be refused");
    const result=await response.json();
    assert.equal(result.code,item.code,item.title+" refusal code must be stable");
    assert.match(result.requestId,/^[0-9a-f-]{36}$/i,item.title+" refusal must expose a request ID");
  }
  assert.equal(state.writes.filter(write=>write.path.startsWith("documents/")).length,1);
  assert.equal(state.deletedFiles.length,0);
});
test("inactive personal signature profile is refused",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],profileOwner:true,profileOwnerStatus:"Inactive"};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  await assert.rejects(router(req("/api/document-lifecycle/list",{}),env),/active IRPA identity profile/);
});
test("unknown identity is refused by shared resolver",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],unknownUser:true};
  const deps=makeDeps(state);
  deps.authenticateFirebaseRequest=async()=>({user_id:"unknown-1",email:"unknown@example.invalid",token:"token"});
  const router=createDocumentLifecycleRouter(deps);
  await assert.rejects(router(req("/api/document-lifecycle/list",{}),env),/active IRPA identity profile/);
});
test("PDF owner profile removal hides only the owner listing and preserves the verified archive file",async()=>{
  const doc={documentId:"LIFE-test",fileId:"drive-1",fileName:"test.pdf",contentType:"application/pdf",sha256:"a".repeat(40),classification:"Internal",ownerUid:"emp-1",status:"WORKING"};
  const state={docs:{"LIFE-test":{plain:doc}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/profile-hide",{documentId:"LIFE-test"}),env);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.profileRemoved,true);
  assert.equal(result.systemRecordPreserved,true);
  assert.equal(result.driveFileDeleted,false);
  assert.equal(state.docs["LIFE-test"].plain.ownerProfileHiddenByUid,"emp-1");
  assert.equal(state.deletedFiles.length,0);
  assert.equal(state.writes.length,2);
  assert.equal(state.writes[1].fields.action.stringValue,"DOCUMENT_LIFECYCLE_OWNER_PROFILE_HIDDEN");
  assert.equal(state.writes[1].fields.details.mapValue.fields.systemRecordPreserved.booleanValue,true);
});
test("PDF owner profile removal is denied to a non-owner",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",fileName:"test.pdf",contentType:"application/pdf",ownerUid:"another-user"}}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/profile-hide",{documentId:"LIFE-test"}),env);
  assert.equal(response.status,403);
  assert.equal(state.writes.length,0);
  assert.equal(state.deletedFiles.length,0);
});
test("PDF owner profile removal is blocked when the archive copy cannot be verified",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",fileName:"test.pdf",contentType:"application/pdf",ownerUid:"emp-1"}}},writes:[],deletedFiles:[]};
  const deps=makeDeps(state);
  deps.driveFetch=async()=>({id:"wrong-file",name:"test.pdf",mimeType:"application/pdf",description:JSON.stringify({irpaGovernance:true,documentId:"other-document"})});
  const router=createDocumentLifecycleRouter(deps);
  const response=await router(req("/api/document-lifecycle/profile-hide",{documentId:"LIFE-test"}),env);
  assert.equal(response.status,409);
  assert.match((await response.json()).error,/archive PDF could be verified/);
  assert.equal(state.writes.length,0);
  assert.equal(state.deletedFiles.length,0);
});
test("completed PDF profile removal requires a signed or final archive copy",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",fileName:"test.pdf",contentType:"application/pdf",ownerUid:"emp-1",status:"SIGNED"}}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/profile-hide",{documentId:"LIFE-test"}),env);
  assert.equal(response.status,409);
  assert.match((await response.json()).error,/archive copy is available/);
  assert.equal(state.writes.length,0);
  assert.equal(state.deletedFiles.length,0);
});
test("PDF owner profile removal rejects non-PDF documents",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",fileName:"notes.txt",contentType:"text/plain",ownerUid:"emp-1"}}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/profile-hide",{documentId:"LIFE-test"}),env);
  assert.equal(response.status,415);
  assert.equal(state.writes.length,0);
});
test("download requires documentId even when fileId is supplied",async()=>{
  const state={docs:{},writes:[]};const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/download",{fileId:"drive-1"}),env);
  assert.equal(response.status,400);assert.match(await response.text(),/Document ID is required/);
});

test("wrong fileId is rejected against registered document",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"registered-file",classification:"Confidential",ownerUid:"emp-1"}}},writes:[]};const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/download",{documentId:"LIFE-test",fileId:"other-file"}),env);
  assert.equal(response.status,409);assert.match(await response.text(),/does not match/);
});

test("post-signature cannot be reached before signed state",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",classification:"Internal",ownerUid:"emp-1",status:"WORKING",archiveCategory:"Finance Documents",title:"Test",reference:"IRPA-DOC-1"}}},writes:[]};const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/transition",{documentId:"LIFE-test",targetStage:"POST_SIGNATURE"}),env);
  assert.equal(response.status,403);assert.match(await response.text(),/Only signed documents/);
});

test("share is restricted to owner or administrator",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",classification:"Confidential",ownerUid:"someone-else",authorizedUids:[]}}},writes:[]};const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/share",{documentId:"LIFE-test",targetUid:"another-user"}),env);
  assert.equal(response.status,403);assert.match(await response.text(),/owner or an administrator/);
});


test("multipart body uses real CRLF separators and preserves binary payload",()=>{
  const boundary="irpa-test-boundary";
  const bytes=new TextEncoder().encode("PDF-BYTES");
  const multipart=buildMultipartBody({boundary,folderId:"folder-1",fileName:"test.pdf",contentType:"application/pdf",bytes,description:{irpaGovernance:true}});
  const decoded=new TextDecoder().decode(multipart.body);
  assert.match(decoded,/--irpa-test-boundary\r\nContent-Type: application\/json/);
  assert.match(decoded,/\r\n--irpa-test-boundary\r\nContent-Type: application\/pdf\r\n\r\nPDF-BYTES\r\n--irpa-test-boundary--/);
  assert.equal(decoded.includes("\\r\\n"),false);
});

test("upload retains Drive file for reconciliation when atomic document/audit commit fails",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],failAudit:true};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  await assert.rejects(
    router(req("/api/document-lifecycle/upload",{fileName:"test.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Test document",documentType:"Other",archiveCategory:"Administrative Documents",classification:"Internal"}),env),
    /simulated atomic document\/audit commit failure/
  );
  assert.deepEqual(state.writes,[]);
  assert.deepEqual(state.deletedFiles,[]);
  assert.equal(state.failureEvents.length,1);
  assert.match(state.failureEvents[0].documentId,/^LIFE-/);
  assert.equal(state.failureEvents[0].actorUid,"emp-1");
  assert.equal(state.failureEvents[0].action,"UPLOAD");
  assert.equal(state.failureEvents[0].details.failureReason,"simulated atomic document/audit commit failure");
  assert.equal(state.failureEvents[0].details.driveFileId,"drive-upload-1");
  assert.equal(state.failureEvents[0].details.rollbackStatus,"NOT_ATTEMPTED_NO_DELETE_POLICY");
});

test("Research Officer can upload a Research Archive record into Research Documents",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],researchUser:true};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{fileName:"research.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Research Archive Record",documentType:"Research Archive",archiveCategory:"Research Documents",classification:"Internal"}),env);
  assert.equal(response.status,201);
  const saved=Object.values(state.docs)[0];
  assert.equal(saved.plain.documentType,"Research Archive");
  assert.equal(saved.plain.archiveCategory,"Research Documents");
});

test("active Administrator outside Research can upload and retrieve a Confidential Research Archive record",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],adminUser:true,downloadBytes:new TextEncoder().encode("test")};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const uploaded=await router(req("/api/document-lifecycle/upload",{fileName:"research.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Administrator Research Archive Record",documentType:"Research Archive",archiveCategory:"Research Documents",classification:"Confidential"}),env);
  assert.equal(uploaded.status,201);
  const result=await uploaded.json();
  const saved=state.docs[result.documentId].plain;
  assert.equal(saved.ownerType,"ADMINISTRATOR");
  assert.equal(saved.department||null,null);
  assert.equal(saved.documentType,"Research Archive");
  assert.equal(saved.archiveCategory,"Research Documents");
  assert.equal(saved.classification,"Confidential");
  assert.ok(state.folderCalls.includes("Research Documents"));
  assert.ok(state.folderCalls.includes("Confidential"));
  const retrieved=await router(req("/api/document-lifecycle/download",{documentId:result.documentId,fileId:result.fileId}),env);
  assert.equal(retrieved.status,200);
  const downloaded=await retrieved.json();
  assert.equal(atob(downloaded.base64),"test");
  assert.equal(downloaded.sha256,saved.sha256);
});

test("Research Archive UI selection defaults its category and classification to Research Documents and Confidential",async()=>{
  const source=await readFile(new URL("../../src/pages/DocumentLifecycleModule.jsx",import.meta.url),"utf8");
  assert.match(source,/if\(value==="Research Archive"\)\{setArchiveCategory\("Research Documents"\);setClassification\("Confidential"\);\}/);
});

test("successful upload atomically writes document registry and audit event",async()=>{
  const state={docs:{},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{fileName:"test.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Test document",documentType:"Other",archiveCategory:"Administrative Documents",classification:"Internal"}),env);
  assert.equal(response.status,201);
  assert.equal(state.writes.length,2);
  assert.match(state.writes[0].path,/^documents\/LIFE-/);
  assert.match(state.writes[1].path,/^audit\/LIFE-/);
  const saved=Object.values(state.docs)[0];
  assert.equal(saved.fields.sha256.stringValue.length,64);
});

const TEST_SHA256="9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

test("download retrieves stored bytes and verifies the registered SHA-256 digest",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",fileName:"test.pdf",sha256:TEST_SHA256,classification:"Internal",ownerUid:"emp-1",status:"WORKING"}}},writes:[],downloadBytes:new TextEncoder().encode("test")};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/download",{documentId:"LIFE-test",fileId:"drive-1"}),env);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.sha256,TEST_SHA256);
  assert.equal(atob(result.base64),"test");
});

test("download rejects retrieved bytes whose SHA-256 differs from the register",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",fileName:"test.pdf",sha256:"0".repeat(64),classification:"Internal",ownerUid:"emp-1",status:"WORKING"}}},writes:[],downloadBytes:new TextEncoder().encode("test")};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/download",{documentId:"LIFE-test",fileId:"drive-1"}),env);
  assert.equal(response.status,409);
  assert.match(await response.text(),/integrity verification failed/i);
});

test("Drive file is retained and reconciliation is audited when atomic commit fails",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],failAudit:true,failDelete:true,failureEvents:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  await assert.rejects(
    router(req("/api/document-lifecycle/upload",{fileName:"test.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Test document",documentType:"Other",archiveCategory:"Administrative Documents",classification:"Internal"}),env),
    /simulated atomic document\/audit commit failure/
  );
  assert.deepEqual(state.deletedFiles,[]);
  assert.equal(state.failureEvents.length,1);
  assert.equal(state.failureEvents[0].action,"UPLOAD");
  assert.equal(state.failureEvents[0].details.rollbackStatus,"NOT_ATTEMPTED_NO_DELETE_POLICY");
  assert.equal(state.failureEvents[0].details.driveFileId,"drive-upload-1");
  assert.equal(state.failureEvents[0].details.rollbackError,null);
});


test("translated derivative inherits the source classification and all access grants server-side",async()=>{
  const source={
    documentId:"LIFE-source-confidential",reference:"IRPA-DOC-2026-SOURCE01",title:"Confidential board minute",
    fileName:"board-minute.pdf",fileId:"drive-source-1",sha256:"a".repeat(40),ownerUid:"emp-1",ownerType:"EMPLOYEE",
    department:"Governance",unit:"Board Secretariat",documentType:"Governance",archiveCategory:"Governance Documents",
    classification:"Confidential",accessPolicy:"CONTROLLED",authorizedUids:["emp-1","board-member-2"],
    authorizedRoles:["Board Member","Executive Director"],authorizedDepartments:["Governance","Board Secretariat"],
    status:"FINAL_ARCHIVE",authorizationStatus:"AUTHORIZED",signatureStatus:"COMPLETED",
    postSignatureStatus:"COMPLETED",finalArchiveStatus:"ARCHIVED",version:"2.0"
  };
  const state={docs:{"LIFE-source-confidential":{plain:source}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{
    fileName:"translated-minute.txt",contentType:"text/plain",base64:btoa("Confidential translated content"),
    title:"Translated confidential board minute",documentType:"Other",
    archiveCategory:"Governance Documents",classification:"Confidential",parentDocumentId:"LIFE-source-confidential"
  }),env);
  assert.equal(response.status,201);
  const saved=Object.values(state.docs).find(row=>row.plain?.translationDerivative)?.plain;
  assert.ok(saved,"translated derivative registry record should be committed");
  assert.equal(saved.classification,"Confidential");
  assert.equal(saved.accessPolicy,"CONTROLLED");
  assert.equal(saved.archiveCategory,"Governance Documents");
  assert.equal(saved.documentType,"Governance");
  assert.equal(saved.ownerUid,"emp-1");
  assert.deepEqual(saved.authorizedUids.map(value=>value.stringValue),["emp-1","board-member-2"]);
  assert.deepEqual(saved.authorizedRoles.map(value=>value.stringValue),["Board Member","Executive Director"]);
  assert.deepEqual(saved.authorizedDepartments.map(value=>value.stringValue),["Governance","Board Secretariat"]);
  assert.equal(saved.parentDocumentId,"LIFE-source-confidential");
  assert.equal(saved.inheritedAccessFromDocumentId,"LIFE-source-confidential");
});

test("translated derivative upload is denied if client attempts to lower source classification",async()=>{
  const source={documentId:"LIFE-source-confidential",reference:"IRPA-DOC-2026-SOURCE01",title:"Confidential board minute",fileName:"board-minute.pdf",fileId:"drive-source-1",ownerUid:"emp-1",department:"Governance",documentType:"Governance",archiveCategory:"Governance Documents",classification:"Confidential",accessPolicy:"CONTROLLED",authorizedUids:["emp-1"],authorizedRoles:["Board Member"],authorizedDepartments:["Governance"]};
  const state={docs:{"LIFE-source-confidential":{plain:source}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{
    fileName:"translated-minute.txt",contentType:"text/plain",base64:btoa("Confidential translated content"),
    title:"Translated confidential board minute",documentType:"Governance",
    archiveCategory:"Administrative Documents",classification:"Internal",parentDocumentId:"LIFE-source-confidential"
  }),env);
  assert.equal(response.status,403);
  assert.match(await response.text(),/retain the source document's classification and archive category/i);
  assert.deepEqual(state.writes,[]);
});

test("generic lifecycle transition cannot mark a document Signed without canonical Gateway completion",async()=>{
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",classification:"Internal",ownerUid:"emp-1",uploadedByUid:"emp-1",authorizedUids:["emp-1"],archiveCategory:"Finance Documents",title:"Test",reference:"IRPA-DOC-1",status:"PENDING_SIGNATURE",signatureStatus:"PENDING"}}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/transition",{documentId:"LIFE-test",targetStage:"SIGNED"}),env);
  assert.equal(response.status,409);
  assert.match(await response.text(),/only be set by canonical Gateway signature completion/);
  assert.equal(state.writes.length,0);
  const lowercase=await router(req("/api/document-lifecycle/transition",{documentId:"LIFE-test",targetStage:"signed"}),env);
  assert.equal(lowercase.status,409);
  assert.equal(state.writes.length,0);
});


test("Firebase-only signature completion records ELECTRONIC_UNVERIFIED on document and envelope",async()=>{
  const envelopeId="firebase-env-1";
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",classification:"Internal",ownerUid:"emp-1",authorizedUids:["emp-1"],archiveCategory:"Finance Documents",title:"Test",reference:"IRPA-DOC-1",status:"PENDING_SIGNATURE"}}},envelopes:{[envelopeId]:{documentId:"LIFE-test",status:"Completed",lastSignedByUid:"signer-9",recipients:[{uid:"signer-9",status:"Signed"}],signedDocumentUrl:"https://drive.google.com/file/d/drive-signed-9/view"}},writes:[],deletedFiles:[]};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/signature-complete",{documentId:"LIFE-test",envelopeId}),env);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.signatureAssurance,"ELECTRONIC_UNVERIFIED");
  assert.equal(state.docs["LIFE-test"].plain.signatureAssurance,"ELECTRONIC_UNVERIFIED");
  assert.equal(state.docs["LIFE-test"].plain.signedByUid,"signer-9");
  assert.equal(state.envelopes[envelopeId].signatureAssurance,"ELECTRONIC_UNVERIFIED");
  assert.notEqual(state.docs["LIFE-test"].plain.signedByUid,"emp-1");
});

test("Worker signature completion refuses an envelope without canonical signer quorum",async()=>{
  const envelopeId="firebase-env-worker";
  const state={docs:{"LIFE-test":{plain:{documentId:"LIFE-test",fileId:"drive-1",classification:"Internal",ownerUid:"emp-1",authorizedUids:["emp-1"],archiveCategory:"Finance Documents",title:"Test",reference:"IRPA-DOC-1",status:"PENDING_SIGNATURE"}}},envelopes:{[envelopeId]:{documentId:"LIFE-test",status:"Completed",gatewayEnvelopeId:"gateway-env-1",lastSignedByUid:"signer-9",recipients:[{uid:"signer-9",status:"Signed"}]}},writes:[],deletedFiles:[],verifyCanonicalSignatureEnvelope:async()=>({ok:false,error:"Canonical Gateway signer quorum is incomplete."})};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/signature-complete",{documentId:"LIFE-test",envelopeId}),env);
  assert.equal(response.status,409);
  assert.match((await response.json()).error,/quorum is incomplete/);
  assert.equal(state.writes.length,0);
});


test("Cash Receipt uses only approved non-donor Other Income categories and verified issuer authority",async()=>{
 assert.deepEqual(IRPA_OTHER_INCOME_CATEGORIES.map(item=>item.value),["MEMBERSHIP","TRAINING_EVENT_FEES","PUBLICATIONS_MATERIALS","SERVICE_CONSULTANCY","INTEREST_BANK","ASSET_DISPOSAL","REFUNDS_RECOVERIES","OTHER_NON_DONOR"]);
 assert.ok(IRPA_CASH_RECEIPT_ISSUER_ROLES.includes("Executive Director"));
 assert.ok(IRPA_CASH_RECEIPT_ISSUER_ROLES.includes("Director Internal Oversight"));
 assert.ok(IRPA_CASH_RECEIPT_ISSUER_ROLES.includes("Director Finance & Administration"));
 for(const authorityRole of ["Executive Director","Director Internal Oversight","Director Finance & Administration"]){
  const state={docs:{},writes:[],deletedFiles:[],authorityRole};
  state.docs["evidence-1"]={plain:{documentId:"evidence-1",documentType:"CASH_RECEIPT_EVIDENCE",ownerUid:"emp-1",archiveCategory:"Finance Documents",classification:"Confidential",fileId:"drive-evidence-1",sha256:"a".repeat(64),fileName:"bank-slip.pdf",status:"WORKING",recordOrigin:"PRODUCTION"}};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Member",amount:"1250.50",currency:"TZS",paymentMethod:"Bank transfer",sourceReference:"BANK-REF-2026-001",incomeCategory:"MEMBERSHIP",purpose:"Annual membership fee",receivedBy:authorityRole,evidenceDocumentId:"evidence-1",evidenceReference:"IRPA-DOC-2026-EVID001",evidenceSha256:"a".repeat(64),evidenceFileName:"bank-slip.pdf",evidenceFileId:"drive-evidence-1"}}),env);
  assert.equal(response.status,201,authorityRole);
  const data=await response.json();
  assert.equal(data.reference,"IRPA-CR-"+new Date().getUTCFullYear()+"-000007");
  assert.equal(data.status,"PENDING_PDF");
  assert.equal(data.issuerAuthorityRole,authorityRole);
  assert.equal(data.issuerSignatureVerified,true);
  assert.equal(data.officialStampRequired,true);
  assert.equal(data.reconciliationStatus,"PENDING");
  assert.equal(state.issueInput.fields.issuerUid,"emp-1");
  assert.equal(state.issueInput.fields.evidenceSha256,"a".repeat(64));
  assert.equal(Object.hasOwn(state.issueInput.fields,"donorFundRequestReference"),false);
 }
});
test("Other non-donor income requires an explanation and donor income categories are rejected",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 state.docs["evidence-1"]={plain:{documentId:"evidence-1",documentType:"CASH_RECEIPT_EVIDENCE",ownerUid:"emp-1",archiveCategory:"Finance Documents",classification:"Confidential",fileId:"drive-evidence-1",sha256:"a".repeat(64),fileName:"evidence.pdf",status:"WORKING",recordOrigin:"PRODUCTION"}};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const base={date:"2026-12-14",payer:"Payer",amount:"10",currency:"TZS",paymentMethod:"Cash",sourceReference:"CASH-BOOK-001",incomeCategory:"OTHER_NON_DONOR",purpose:"Other non-donor income",receivedBy:"Executive Director",evidenceDocumentId:"evidence-1",evidenceReference:"IRPA-DOC-2026-EVID001",evidenceSha256:"a".repeat(64),evidenceFileName:"evidence.pdf",evidenceFileId:"drive-evidence-1"};
 const missingExplanation=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:base}),env);
 assert.equal(missingExplanation.status,400);
 assert.equal((await missingExplanation.json()).code,"CASH_RECEIPT_OTHER_INCOME_EXPLANATION_REQUIRED");
 const donorCategory=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{...base,incomeCategory:"DONOR_GRANT",otherIncomeExplanation:"Donor grant"}}),env);
 assert.equal(donorCategory.status,400);
 assert.equal((await donorCategory.json()).code,"CASH_RECEIPT_INCOME_CATEGORY_REQUIRED");
 assert.equal(state.issueInput,undefined);
});
test("Gateway stamps Cash Receipts and prevents issuer self-reconciliation",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 state.docs["evidence-1"]={plain:{documentId:"evidence-1",documentType:"CASH_RECEIPT_EVIDENCE",ownerUid:"emp-1",archiveCategory:"Finance Documents",classification:"Confidential",fileId:"drive-evidence-1",sha256:"a".repeat(64),fileName:"bank-slip.pdf",status:"WORKING",recordOrigin:"PRODUCTION"}};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const issued=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Member",amount:"1250.50",currency:"TZS",paymentMethod:"Bank transfer",sourceReference:"BANK-REF-2026-001",incomeCategory:"MEMBERSHIP",purpose:"Annual membership fee",receivedBy:"Executive Director",evidenceDocumentId:"evidence-1",evidenceReference:"IRPA-DOC-2026-EVID001",evidenceSha256:"a".repeat(64),evidenceFileName:"bank-slip.pdf",evidenceFileId:"drive-evidence-1"}}),env);
 assert.equal(issued.status,201);
 const issuedData=await issued.json(),documentId=issuedData.documentId;
 state.docs[documentId]={plain:{...state.issueInput.fields,documentId,documentType:"CASH_RECEIPT",ownerUid:"emp-1",reference:issuedData.reference,status:"WORKING",issuanceStatus:"PENDING_PDF",fileId:null,classification:"Confidential",archiveCategory:"Finance Documents"}};
 const attached=await router(req("/api/document-lifecycle/attach-issued-pdf",{documentId,base64:btoa("%PDF-1.7\\nCash receipt")}),env);
 assert.equal(attached.status,200);
 assert.equal((await attached.json()).officialStampApplied,true);
 assert.equal(state.cashReceiptStampApplications,1);
 assert.equal(state.docs[documentId].plain.officialStampApplied,true);
 const self=await router(req("/api/document-lifecycle/reconcile-cash-receipt",{documentId,note:"Checked bank statement"}),env);
 assert.equal(self.status,403);
 assert.equal((await self.json()).code,"CASH_RECEIPT_SELF_RECONCILIATION_FORBIDDEN");
 state.reconcilerUser=true;state.authorityRole="Finance Officer";
 const queue=await router(req("/api/document-lifecycle/cash-receipt-reconciliation-queue",{}),env);
 assert.equal(queue.status,200);
 assert.equal((await queue.json()).documents.length,1);
 const reconciled=await router(req("/api/document-lifecycle/reconcile-cash-receipt",{documentId,note:"Bank statement and receipt reference reconciled."}),env);
 assert.equal(reconciled.status,200);
 assert.equal((await reconciled.json()).reconciliationStatus,"RECONCILED");
 assert.equal(state.docs[documentId].plain.reconciliationStatus,"RECONCILED");
});
test("typed Document Register issuance rejects an active user without a records role",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],researchUser:true},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"DOCUMENT_REGISTER",fields:{date:"2026-12-14",title:"Register entry",documentType:"Policy",classification:"Internal",custodian:"Records"}}),env);
 assert.equal(response.status,403);
 assert.match((await response.json()).error,/selected access authority/i);
});
test("Cash Receipt rejects donor-fund categories and references",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor",amount:"10",currency:"TZS",paymentMethod:"Bank transfer",sourceReference:"DONOR-REF-001",incomeCategory:"DONOR_GRANT",purpose:"Grant",receivedBy:"Executive Director",evidenceDocumentId:"evidence-1",evidenceReference:"EVID-1",evidenceSha256:"a".repeat(64),evidenceFileName:"evidence.pdf",evidenceFileId:"drive-evidence-1",donorFundRequestReference:"IRPA-PO-2026-000001"}}),env);
 assert.equal(response.status,400);
 assert.equal((await response.json()).code,"CASH_RECEIPT_INCOME_CATEGORY_REQUIRED");
});
test("typed IRPA document issuance rejects missing required form fields before allocation",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor"}}),env);
 assert.equal(response.status,400);
 assert.match((await response.json()).error,/Required field missing: amount/);
});
test("public QR verification endpoint is read-only and does not require an authenticated identity",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(new Request("https://example.test/v/"+"a".repeat(40)),env);
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.valid,true);
 assert.equal(data.reference,"IRPA-CR-2026-000007");
 assert.equal(data.amount,1250.5);
 assert.equal(data.currency,"TZS");
 assert.equal(Object.hasOwn(data,"registrationNumber"),false);
 assert.equal(state.writes.length,0);
});

test("issued PDF is attached to the owner-held record and audited without creating a second document",async()=>{
 const document={documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",ownerUid:"emp-1",issuerUid:"emp-1",issuerSignatureVerified:true,officialStampRequired:true,reconciliationStatus:"PENDING",classification:"Confidential",archiveCategory:"Finance Documents",status:"WORKING",issuanceStatus:"PENDING_PDF"};
 const state={docs:{[document.documentId]:{plain:document}},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const bytes=new TextEncoder().encode("%PDF-1.4\\nIRPA PDF");
 const response=await router(req("/api/document-lifecycle/attach-issued-pdf",{documentId:document.documentId,base64:btoa(String.fromCharCode(...bytes))}),env);
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.documentId,document.documentId);
 assert.equal(result.fileId,"drive-upload-1");
 assert.equal(result.status,"WORKING");
 assert.equal(result.issuanceStatus,"ISSUED");
 assert.equal(result.officialStampApplied,true);
 assert.equal(state.cashReceiptStampApplications,1);
 assert.equal(state.writes.filter(row=>row.path.startsWith("documents/")).length,1);
 assert.equal(state.docs[document.documentId].plain.fileId,"drive-upload-1");
 assert.equal(state.writes.at(-1).fields.action.stringValue,"DOCUMENT_LIFECYCLE_ISSUED_PDF_ATTACHED");
});
test("issued PDF attachment rejects a non-PDF payload",async()=>{
 const document={documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",ownerUid:"emp-1",classification:"Internal",archiveCategory:"Finance Documents",status:"WORKING",issuanceStatus:"PENDING_PDF"};
 const state={docs:{[document.documentId]:{plain:document}},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/attach-issued-pdf",{documentId:document.documentId,base64:btoa("not a pdf")}),env);
 assert.equal(response.status,400);
 assert.deepEqual(state.writes,[]);
});
test("public QR verification rejects unknown tokens without disclosing document data",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(new Request("https://example.test/v/"+"b".repeat(40)),env);
 assert.deepEqual(await response.json(),{ok:true,valid:false});
});


test("Tier 1 Procurement Request cannot issue before an approved request exists",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"PROCUREMENT_REQUEST",fields:{date:"2026-12-14",requester:"Staff member",department:"Rangeland Management",unit:"Field Unit",title:"Field supplies",description:"Supplies for approved field activities",estimatedAmount:"250000",currency:"TZS",procurementMethod:"Request for Quotations",requiredByDate:"2026-12-20"}}),env);
 assert.equal(response.status,409);
 assert.equal((await response.json()).code,"DOCUMENT_REQUEST_APPROVAL_REQUIRED");
 assert.equal(state.issueInput,undefined);
 assert.equal(state.writes.length,0);
});
test("Cash Receipt issuer allowlist excludes Finance Officers and includes ED, DIO and DFA",()=>{
 const roles=documentAuthorizedRolesForType("CASH_RECEIPT");
 assert.deepEqual(roles,["Executive Director","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"]);
 assert.equal(roles.includes("Finance Officer"),false);
});
test("Finance Officer cannot issue a Cash Receipt",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer",linkedDoc:{documentId:"DFR-1",reference:"IRPA-DFR-2026-000001",documentType:"DONOR_INVOICE_FUND_REQUEST",classification:"Internal",issuanceStatus:"ISSUED"}};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor",amount:"10",currency:"TZS",purpose:"Grant receipt",receivedBy:"Finance Officer",donorFundRequestReference:"IRPA-DFR-2026-000001"}}),env);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"DOCUMENT_ISSUE_FORBIDDEN");
 assert.equal(state.issueInput,undefined);
 assert.equal(state.writes.length,0);
});
test("ED, DIO and DFA can each issue non-donor Cash Receipts under their own verified authority",async()=>{
 for(const authorityRole of ["Executive Director","Director of Internal Oversight","Director of Finance and Administration"]){
  const state={docs:{},writes:[],deletedFiles:[],authorityRole};
  state.docs["evidence-1"]={plain:{documentId:"evidence-1",documentType:"CASH_RECEIPT_EVIDENCE",ownerUid:"emp-1",archiveCategory:"Finance Documents",classification:"Confidential",fileId:"drive-evidence-1",sha256:"a".repeat(64),fileName:"evidence.pdf",status:"WORKING",recordOrigin:"PRODUCTION"}};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Member",amount:"10",currency:"TZS",paymentMethod:"Cash",sourceReference:"CASH-BOOK-001",incomeCategory:"MEMBERSHIP",purpose:"Membership fee",receivedBy:authorityRole,evidenceDocumentId:"evidence-1",evidenceReference:"IRPA-DOC-2026-EVID001",evidenceSha256:"a".repeat(64),evidenceFileName:"evidence.pdf",evidenceFileId:"drive-evidence-1"}}),env);
  assert.equal(response.status,201,authorityRole);
  assert.equal(state.issueInput.fields.classification,"Confidential");
  assert.ok(state.issueInput.fields.authorizedRoles.includes(authorityRole));
  assert.equal(state.issueInput.fields.issuerAuthorityRole,authorityRole);
  assert.equal(state.issueInput.fields.issuerSignatureVerified,true);
 }
});
test("Tier 1 and Tier 2 direct issue remains available when DOCUMENT_GOVERNANCE_ENFORCED is OFF",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const disabled={DOCUMENT_ISSUANCE_MODULE_ENABLED:"true",DOCUMENT_GOVERNANCE_ENFORCED:"false"};
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"PROCUREMENT_REQUEST",fields:{date:"2026-12-14",requester:"Staff member",department:"Rangeland Management",unit:"Field Unit",title:"Field supplies",description:"Supplies for approved field activities",estimatedAmount:"250000",currency:"TZS",procurementMethod:"Request for Quotations",requiredByDate:"2026-12-20"}}),disabled);
 assert.equal(response.status,201);
 assert.equal(state.issueInput.type,"PROCUREMENT_REQUEST");
 assert.equal(state.issueInput.fields.estimatedAmount,250000);
 assert.equal(state.writes.length,0);
});

test("Finance authority cannot issue Procurement Portal forms",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"PURCHASE_ORDER",fields:{date:"2026-12-14",supplier:"Supplier",items:"Items",amount:"10",currency:"TZS",deliveryTerms:"Delivery",approvedBy:"ED",requestForQuotationReference:"IRPA-RFQ-2026-000001"}}),env);
 assert.equal(response.status,403);
 assert.equal(state.writes.length,0);
});
test("Tier 2 Invoice cannot issue before an approved request exists",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer",linkedDocs:{
  "IRPA-PO-2026-000001":{documentId:"PO-1",reference:"IRPA-PO-2026-000001",documentType:"PURCHASE_ORDER",classification:"Confidential",authorizedRoles:["Finance Officer"],issuanceStatus:"ISSUED"},
  "IRPA-DN-2026-000001":{documentId:"DN-1",reference:"IRPA-DN-2026-000001",documentType:"DELIVERY_NOTE",classification:"Confidential",authorizedRoles:["Finance Officer"],issuanceStatus:"ISSUED"}
 }};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"INVOICE",fields:{date:"2026-12-14",invoiceNumber:"INV-001",supplier:"Supplier",purchaseOrderReference:"IRPA-PO-2026-000001",deliveryNoteReference:"IRPA-DN-2026-000001",description:"Supplies delivered",amount:"100",currency:"TZS",taxAmount:"0",paymentDueDate:"2026-12-30"}}),env);
 assert.equal(response.status,409);
 assert.equal((await response.json()).code,"DOCUMENT_REQUEST_APPROVAL_REQUIRED");
 assert.equal(state.issueInput,undefined);
});
test("Tier 1 Payment Voucher cannot issue before an approved request exists",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer",linkedDocs:{
  "IRPA-GRN-2026-000001":{documentId:"GRN-1",reference:"IRPA-GRN-2026-000001",documentType:"GOODS_SERVICES_RECEIVED_NOTE",classification:"Confidential",authorizedRoles:["Finance Officer"],issuanceStatus:"ISSUED"},
  "IRPA-INV-2026-000001":{documentId:"INV-1",reference:"IRPA-INV-2026-000001",documentType:"INVOICE",classification:"Confidential",authorizedRoles:["Finance Officer"],issuanceStatus:"ISSUED"}
 }};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"PAYMENT_VOUCHER",fields:{date:"2026-12-14",payee:"Supplier",amount:"100",currency:"TZS",purpose:"Payment",accountCode:"6100",preparedBy:"Finance Officer",approvedBy:"Executive Director",goodsReceivedNoteReference:"IRPA-GRN-2026-000001",invoiceReference:"IRPA-INV-2026-000001"}}),env);
 assert.equal(response.status,409);
 assert.equal((await response.json()).code,"DOCUMENT_REQUEST_APPROVAL_REQUIRED");
 assert.equal(state.issueInput,undefined);
});
test("Document Register is a read-only register, not an issuable type, even for Board Secretary",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Board Secretary"},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"DOCUMENT_REGISTER",fields:{date:"2026-12-14",title:"Policy register",documentType:"Policy",classification:"Public",custodian:"Records"}}),env);
 assert.equal(response.status,400);
 assert.equal((await response.json()).code,"DOCUMENT_REGISTER_NOT_ISSUABLE");
 assert.equal(state.writes.length,0);
});
test("Finance identity cannot issue a Finance form without its verified active authority session",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor",amount:"10",currency:"TZS",purpose:"Grant receipt",receivedBy:"Finance Officer",donorFundRequestReference:"IRPA-DFR-2026-000001"}}),env);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"DOCUMENT_ISSUE_FORBIDDEN");
 assert.equal(state.writes.length,0);
});
test("Finance authority cannot issue governance register forms",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"DOCUMENT_REGISTER",fields:{date:"2026-12-14",title:"Register entry",documentType:"Policy",classification:"Internal",custodian:"Records"}}),env);
 assert.equal(response.status,403);
 assert.equal(state.writes.length,0);
});

test("Executive Director can approve an issued PDF and the approval is audited",async()=>{
 const id="IRPA-TEST000000000000000000";
 const document={documentId:id,reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",ownerUid:"emp-1",status:"WORKING",issuanceStatus:"ISSUED",approvalStatus:"PENDING"};
 const state={docs:{[id]:{plain:document}},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/approve-issued",{documentId:id}),env);
 assert.equal(response.status,200);
 assert.equal((await response.json()).approvalStatus,"APPROVED");
 assert.equal(state.docs[id].plain.approvalStatus,"APPROVED");
 assert.equal(state.writes.at(-1).fields.action.stringValue,"DOCUMENT_LIFECYCLE_APPROVED");
});

test("Executive Director can void an issued document with a reason and an audit trail",async()=>{
 const id="IRPA-TEST000000000000000000";
 const document={documentId:id,reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",ownerUid:"emp-1",status:"WORKING",issuanceStatus:"ISSUED",approvalStatus:"APPROVED"};
 const state={docs:{[id]:{plain:document}},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/void-issued",{documentId:id,reason:"Duplicate issue"}),env);
 assert.equal(response.status,200);
 assert.equal((await response.json()).status,"VOID");
 assert.equal(state.docs[id].plain.status,"VOID");
 assert.equal(state.docs[id].plain.issuanceStatus,"VOID");
 assert.equal(state.writes.at(-1).fields.action.stringValue,"DOCUMENT_LIFECYCLE_VOIDED");
});

test("Board Secretary can view and export only the sanitized issued-document register",async()=>{
 const state={docs:{"IRPA-TEST000000000000000000":{plain:{documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",issuedAt:"2026-12-14T00:00:00.000Z",amount:1250.5,currency:"TZS",status:"WORKING",issuanceStatus:"ISSUED",approvalStatus:"APPROVED",donor:"Sensitive Donor",ownerEmail:"private@example.invalid"}}},writes:[],deletedFiles:[],authorityRole:"Board Secretary"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issued-register",{}),env);
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.summary.total,1);
 assert.equal(result.documents[0].reference,"IRPA-CR-2026-000007");
 assert.equal(result.documents[0].amount,1250.5);
 assert.equal(result.documents[0].approvalStatus,"APPROVED");
 assert.equal(Object.hasOwn(result.documents[0],"donor"),false);
 assert.equal(Object.hasOwn(result.documents[0],"ownerEmail"),false);
});

test("non-Board Secretary cannot view the issued-document register",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issued-register",{}),env);
 assert.equal(response.status,403);
});


test("Executive Director can view the issued register to manage existing documents",async()=>{
 const state={docs:{"IRPA-TEST000000000000000000":{plain:{documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",issuedAt:"2026-12-14T00:00:00.000Z",amount:1250.5,currency:"TZS",status:"WORKING",issuanceStatus:"ISSUED",approvalStatus:"PENDING"}}},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issued-register",{}),env);
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.documents[0].documentId,"IRPA-TEST000000000000000000");
});


test("issuance, attachment, approval, void and register routes remain closed while the module flag is OFF",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const disabledEnv={DOCUMENT_ISSUANCE_MODULE_ENABLED:"false"};
 const cases=[
  ["/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{}}],
  ["/api/document-lifecycle/attach-issued-pdf",{documentId:"IRPA-TEST",base64:""}],
  ["/api/document-lifecycle/approve-issued",{documentId:"IRPA-TEST"}],
  ["/api/document-lifecycle/void-issued",{documentId:"IRPA-TEST",reason:"test"}],
  ["/api/document-lifecycle/issued-register",{}]
 ];
 for(const [path,payload] of cases){
  const response=await router(req(path,payload),disabledEnv);
  assert.equal(response.status,404,path+" must be unavailable while the module flag is OFF");
  assert.equal((await response.json()).code,"DOCUMENT_ISSUANCE_MODULE_DISABLED");
 }
 assert.equal(state.writes.length,0);
});

test("public QR verification remains available while new issuance is disabled",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(new Request("https://example.test/v/"+"a".repeat(40)),{DOCUMENT_ISSUANCE_MODULE_ENABLED:"false"});
 assert.equal(response.status,200);
 assert.equal((await response.json()).valid,true);
 assert.equal(state.writes.length,0);
});

test("unauthenticated users cannot issue IRPA documents",async()=>{
 const deps=makeDeps({docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"});
 deps.authenticateFirebaseRequest=async()=>{throw Object.assign(new Error("Authentication is required."),{status:401});};
 const router=createDocumentLifecycleRouter(deps);
 await assert.rejects(router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{}}),env),/Authentication is required/);
});

test("issued document download reads and verifies R2 primaryStorageId through the shared provider interface",async()=>{
  const bytes=new TextEncoder().encode("%PDF-1.7 IRPA R2 retrieval fixture");
  const storageId="issued/2026/DOC-R2-1.pdf";
  const state={docs:{"DOC-R2-1":{plain:{
    documentId:"DOC-R2-1",ownerUid:"emp-1",status:"WORKING",issuanceStatus:"ISSUED",
    fileName:"DOC-R2-1.pdf",contentType:"application/pdf",storageProvider:"r2",
    primaryStorageId:storageId,storageReference:{provider:"r2",primaryStorageId:storageId},
    sha256:await sha256(bytes)
  }}},writes:[],deletedFiles:[],driveReads:0};
  const deps=makeDeps(state);
  deps.storageReferences=()=>createStorageReference({r2:{
    get:async id=>id===storageId?bytes:null,
    put:async({path})=>({id:path}),
    delete:async()=>{}
  }});
  deps.getDriveAccessToken=async()=>{state.driveReads++;return "drive-token";};
  const router=createDocumentLifecycleRouter(deps);
  const response=await router(req("/api/document-lifecycle/download",{documentId:"DOC-R2-1"}),env);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.storageReference.provider,"r2");
  assert.equal(body.primaryStorageId,storageId);
  assert.equal(body.fileId,null);
  assert.equal(body.fileName,"DOC-R2-1.pdf");
  assert.equal(body.sha256,await sha256(bytes));
  assert.deepEqual(Buffer.from(body.base64,"base64"),Buffer.from(bytes));
  assert.equal(state.driveReads,0,"R2 retrieval must not call the Drive adapter");
});

test("Executive Director can create only marked DOC-*-CANARY-* lifecycle upload fixtures for stamp verification",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 const deps=makeDeps(state);
 deps.allowedContentTypes.add("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
 const router=createDocumentLifecycleRouter(deps);
 const response=await router(req("/api/document-lifecycle/upload",{canaryDocumentId:"DOC-STAMP-CANARY-TEST-DOCX",fileName:"ZZ-STAMP-CANARY-TEST.docx",contentType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",base64:btoa("docx-fixture"),title:"Stamp canary DOCX",documentType:"Administrative",archiveCategory:"Administrative Documents",classification:"Internal"}),env);
 assert.equal(response.status,201);
 const result=await response.json();
 assert.equal(result.documentId,"DOC-STAMP-CANARY-TEST-DOCX");
 assert.equal(state.docs[result.documentId].plain.fixture,true);
 assert.equal(state.docs[result.documentId].plain.recordOrigin,"TRIAL");
 assert.equal(state.docs[result.documentId].plain.status,"Stored");
 assert.equal(state.docs[result.documentId].plain.fileId,"drive-upload-1");
});
test("non-ED authority cannot create DOC-*-CANARY-* lifecycle upload fixtures",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"};
 const deps=makeDeps(state);
 deps.allowedContentTypes.add("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
 const router=createDocumentLifecycleRouter(deps);
 const response=await router(req("/api/document-lifecycle/upload",{canaryDocumentId:"DOC-STAMP-CANARY-TEST-DOCX",fileName:"ZZ-STAMP-CANARY-TEST.docx",contentType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",base64:btoa("docx-fixture"),title:"Stamp canary DOCX",documentType:"Administrative",archiveCategory:"Administrative Documents",classification:"Internal"}),env);
 assert.equal(response.status,403);
 assert.deepEqual(state.writes,[]);
});
