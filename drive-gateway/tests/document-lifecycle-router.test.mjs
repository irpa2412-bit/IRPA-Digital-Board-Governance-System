import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDocumentLifecycleRouter, buildMultipartBody } from "../src/documentLifecycle.mjs";
import { resolveActivatedIdentity } from "../src/identityResolver.mjs";
import { createStorageReference } from "../src/storageReference.mjs";
import { sha256 } from "../src/stampCore.mjs";

function decodeValue(value){if(!value||typeof value!=="object")return value;if(Object.hasOwn(value,"stringValue"))return value.stringValue;if(Object.hasOwn(value,"booleanValue"))return value.booleanValue;if(Object.hasOwn(value,"integerValue"))return Number(value.integerValue);if(Object.hasOwn(value,"doubleValue"))return value.doubleValue;if(value.arrayValue)return (value.arrayValue.values||[]).map(decodeValue);if(value.mapValue)return plain(value.mapValue.fields||{});return undefined;}
function plain(fields){return Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[k,decodeValue(v)]));}
function makeDeps(state){
  return {
    FIREBASE_PROJECT_ID:"irpa-digital-board-governance",
    getFirebaseProjectId:()=> "demo-project",
    getDocumentAuthoritySession:async()=>state.authorityRole?({authorityRole:state.authorityRole}):null,
    getCashReceiptOfficialStamp:async()=>({verified:true,stampId:"stamp-asset-1",sha256:"a".repeat(64)}),
    applyCashReceiptOfficialStamp:async({bytes})=>{state.cashReceiptStampCalls=(state.cashReceiptStampCalls||0)+1;return{bytes,stampId:"stamp-asset-1",stampSha256:"a".repeat(64)};},
    verifyDocumentAuthority:async({expectedRole})=>{if(state.authorityRole!==expectedRole)throw Object.assign(new Error("The selected access authority does not permit this document action."),{status:403,code:"ACCESS_AUTHORITY_MISMATCH"});return{verified:true,authorityRole:state.authorityRole};},
    allowedContentTypes:new Set(["application/pdf","text/plain"]),
    authenticateFirebaseRequest:async()=>state.profileOwner?({user_id:"profile-owner-1",email:"zz-test-profile-owner@example.invalid",token:"token"}):state.adminUser?({user_id:"admin-1",email:"administrator@irpa.or.tz",token:"token"}):state.researchUser?({user_id:"research-1",email:"research@irpa.or.tz",token:"token"}):({user_id:"emp-1",email:"employee@irpa.or.tz",token:"token"}),
    getFirestoreAdminAccessToken:async()=> "worker-admin-token",
    getFirestoreDocumentsByField:async(_env,collection,field,value)=>{
      if(collection==="employees"&&field==="status"&&value==="Active")return [
        {fields:{uid:{stringValue:"emp-1"},status:{stringValue:"Active"},role:{stringValue:"Finance Officer"},appointmentStartDate:{stringValue:"2025-01-01"},department:{stringValue:"Finance & Administration"},roles:{arrayValue:{values:[{stringValue:"Finance Officer"}]}}}},
        {fields:{uid:{stringValue:"research-1"},status:{stringValue:"Active"},department:{stringValue:"Research, Statistics and Knowledge"},roles:{arrayValue:{values:[{stringValue:"Research Officer"}]}}}},
        ...(state.initiatorGrant?[{fields:{uid:{stringValue:"ed-1"},status:{stringValue:"Active"},role:{stringValue:"Executive Director"},appointmentStartDate:{stringValue:"2025-01-01"},department:{stringValue:"Executive Office"},roles:{arrayValue:{values:[{stringValue:"Executive Director"}]}}}}]:[])
      ];
      if(collection==="approverDelegations"&&field==="status"&&value==="ACTIVE"&&state.initiatorGrant)return [{fields:{employeeUid:{stringValue:"emp-1"},edUid:{stringValue:"ed-1"},grantType:{stringValue:"INITIATOR"},status:{stringValue:"ACTIVE"},portal:{stringValue:"FINANCE"},docTypes:{arrayValue:{values:[{stringValue:"INVOICE"},{stringValue:"CASH_RECEIPT"}]}},effectiveFrom:{stringValue:"2025-01-01"},effectiveTo:{stringValue:"2027-01-01"}}}];
      return [];
    },
    findIrpaDocumentByReference:async(_env,reference)=>state.linkedDocs?.[reference]||(state.linkedDoc?.reference===reference?state.linkedDoc:null),
    issueIrpaDocument:async(_env,input)=>{state.issueInput=input;return {documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-"+input.year+"-000007",sequence:7,sequenceYear:input.year,status:"WORKING",issuanceStatus:"PENDING_PDF",registrationNumber:input.registrationNumber,verificationToken:"a".repeat(40),issuedAt:"2026-12-14T00:00:00.000Z"};},
    verifyIrpaDocument:async(_env,token)=>token==="a".repeat(40)?({valid:true,reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",issuedAt:"2026-12-14T00:00:00.000Z",amount:1250.5,currency:"TZS",status:"ISSUED"}):null,
    renderIrpaVerificationPdf:async report=>{state.renderedReport=report;return new Uint8Array([37,80,68,70,45]);},
    getInstitutionalProfileForUser:async(_env,claims)=>({memberRecord:null,employeeRecord:claims.user_id==="emp-1"?{fields:{status:{stringValue:"Active"},role:{stringValue:"Finance Officer"},appointmentStartDate:{stringValue:"2025-01-01"},department:{stringValue:"Finance & Administration"},roles:{arrayValue:{values:[{stringValue:"Finance Officer"}]}}}}:claims.user_id==="research-1"?{fields:{status:{stringValue:"Active"},department:{stringValue:"Research, Statistics and Knowledge"},roles:{arrayValue:{values:[{stringValue:"Research Officer"}]}}}}:null}),
    getFirestoreDocumentsByEmail:async()=>[],
    resolveActivatedIdentity,
    getFirestoreDocument:async(_env,path)=>{
      if(path==="adminProfiles/admin-1")return state.adminUser?{fields:{active:{booleanValue:true}}}:null;
      if(path==="signatureProfiles/profile-owner-1")return state.profileOwner?{fields:{status:{stringValue:state.profileOwnerStatus||"Active"},fixture:{booleanValue:true},recordOrigin:{stringValue:"TRIAL"}}}:null;
      if(path==="adminProfiles/emp-1")return null;
      if(path==="members/emp-1")return null;
      if(path==="employees/emp-1")return {fields:{status:{stringValue:"Active"},department:{stringValue:"Finance & Administration"},roles:{arrayValue:{values:[{stringValue:"Finance Officer"}]}}}};
      if(path==="employees/research-1")return {fields:{status:{stringValue:"Active"},department:{stringValue:"Research, Statistics and Knowledge"},roles:{arrayValue:{values:[{stringValue:"Research Officer"}]}}}};
      if(path.startsWith("documents/"))return state.docs[path.split("/").pop()]||null;
      if(path.startsWith("signatureEnvelopes/"))return state.envelopes?.[path.split("/").pop()]?{plain:state.envelopes[path.split("/").pop()]}:null;
       const profileMatch=path.match(/^(employees|members|administrativeProfiles)\\/(.+)$/);
       if(profileMatch&&state.profiles?.[profileMatch[2]])return {plain:state.profiles[profileMatch[2]]};
      return null;
    },
    firestoreDocumentToPlain:doc=>doc?.plain||plain(doc?.fields),
    updateFirestoreDocument:async(_env,path,_token,fields)=>{const id=path.split("/").pop();if(path.startsWith("signatureEnvelopes/"))state.envelopes[id]={...(state.envelopes[id]||{}),...plain(fields)};return {ok:true};},
    verifyCanonicalSignatureEnvelope:async(...args)=>state.verifyCanonicalSignatureEnvelope?state.verifyCanonicalSignatureEnvelope(...args):({ok:false,error:"Canonical verification fixture not configured"}),
    getDriveAccessToken:async()=> "drive-token",
    driveFetch:async(_env,_token,path,options={})=>{
       if(options.method==="DELETE"){state.deletedFiles.push(path);if(state.failDelete)throw new Error("simulated Drive rollback failure");return {};}
       if(path.includes("/drive/v3/about"))return state.quota||{storageQuota:{usage:"100",usageInDrive:"100",usageInDriveTrash:"0",limit:"1000"}};
       if(path.includes("/copy"))return {id:"copied-"+Math.random().toString(16).slice(2)};
       if(path.includes("/drive/v3/files/")&&path.includes("fields=")){
         const fileId=decodeURIComponent(path.split("/drive/v3/files/")[1].split("?")[0]);
         const explicit=state.driveFiles?.[fileId];if(explicit)return {...explicit,id:fileId};
         const registered=Object.values(state.docs||{}).map(row=>row.plain||{}).find(doc=>[doc.fileId,doc.workbookFileId,doc.archiveFileId,doc.signedArchiveFileId,doc.finalArchiveFileId,doc.governanceArchiveFileId,doc.evidenceFileId].includes(fileId));
         const workbook=registered?.workbookFileId===fileId;
         return {id:fileId,name:workbook?registered?.workbookFileName:registered?.fileName||"test.pdf",mimeType:"application/pdf",
          size:String(workbook?registered?.workbookFileSize||4:registered?.fileSize||4),trashed:false,
          description:JSON.stringify({irpaGovernance:true,irpaDocumentLifecycle:true,documentId:registered?.documentId||"LIFE-test",
           ownerUid:registered?.ownerUid||"profile-owner-1",sha256:workbook?registered?.workbookSha256:registered?.sha256})};
       }
       return {id:"drive-1",name:"test.pdf",mimeType:"application/pdf",size:"4"};
     },
     findOrCreateFolder:async(_env,_token,name)=>{state.folderCalls??=[];state.folderCalls.push(name);return "folder-"+name.replace(/\s+/g,"-");},
    fetch:async(url,init={})=>{
       const value=String(url),method=String(init.method||"GET").toUpperCase();
       if(value.includes("documents:runQuery"))return new Response(JSON.stringify(Object.entries(state.docs||{}).map(([id,row])=>({document:{name:"projects/demo-project/databases/(default)/documents/documents/"+id,plain:row.plain||plain(row.fields)}}))),{status:200,headers:{"content-type":"application/json"}});
       if(value.includes("alt=media")){
        const fileId=decodeURIComponent(value.split("/drive/v3/files/")[1]?.split("?")[0]||"");
        return new Response(state.driveBytes?.[fileId]||state.downloadBytes||new TextEncoder().encode("test"),{status:200,headers:{"content-type":"application/pdf"}});
       }
       if(value.includes("www.googleapis.com/drive/v3/files/")){
        const fileId=decodeURIComponent(value.split("/drive/v3/files/")[1]?.split("?")[0]||"");
        state.driveFiles??={};state.driveFiles[fileId]??={id:fileId,trashed:false,exists:true,size:"4"};
        if(method==="DELETE"){
         if(state.failDelete)return new Response("simulated Drive failure",{status:500});
         state.driveFiles[fileId].exists=false;state.deletedFiles.push(fileId);
         if(state.quota?.storageQuota){const next=Math.max(0,Number(state.quota.storageQuota.usage||0)-Number(state.driveFiles[fileId].size||4));state.quota.storageQuota.usage=String(next);state.quota.storageQuota.usageInDrive=String(next);}
         return new Response(null,{status:204});
        }
        if(state.driveFiles[fileId].exists===false)return new Response("",{status:404});
        return new Response(JSON.stringify({id:fileId,trashed:state.driveFiles[fileId].trashed===true}),{status:200,headers:{"content-type":"application/json"}});
       }
       state.uploadCount=(state.uploadCount||0)+1;const workbook=state.uploadCount>1;
       return new Response(JSON.stringify({id:"drive-upload-"+state.uploadCount,name:workbook?"IRPA-CR-2026-000007.xlsx":"test.pdf",
        mimeType:workbook?"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"application/pdf",size:"4",webViewLink:"https://drive.example/test"}),
        {status:200,headers:{"content-type":"application/json"}});
     },
     recordLifecycleFailure:async(_env,claims,documentId,action,details)=>{state.failureEvents??=[];state.failureEvents.push({documentId,actorUid:claims.user_id,action,details});return {auditId:"failure-audit-1"};},
    commitDocumentAndAudit:async(_env,documentId,_token,documentFields,documentMask,auditFields,{createOnly=false}={})=>{
      if(state.failAudit)throw new Error("simulated atomic document/audit commit failure");
      if(createOnly&&state.docs[documentId])throw new Error("document already exists");
      const current=state.docs[documentId]?.fields||{};
      const next={...current};
      for(const key of documentMask){if(Object.hasOwn(documentFields,key))next[key]=documentFields[key];else delete next[key];}
      state.docs[documentId]={fields:next,plain:{...(state.docs[documentId]?.plain||{}),...documentFields}};
      state.writes.push({path:"documents/"+documentId,fields:documentFields});
      state.writes.push({path:"audit/"+documentId,fields:auditFields});
      return {ok:true};
    },
    json:(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json",...headers}}),
    corsHeaders:()=>({})
  };
}
const env={DOCUMENT_ISSUANCE_MODULE_ENABLED:"true",DOCUMENT_GOVERNANCE_ENFORCED:"false"};
function req(path,body){return new Request("https://example.test"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})}
function governanceBinding(initial={}){
 const values=new Map(Object.entries(initial));
 return {
  idFromName:name=>name,
  get:()=>({fetch:async(_url,init={})=>{
   const body=JSON.parse(init.body||"{}"),key=body.key;
   if(body.op==="get")return new Response(JSON.stringify({value:values.get(key)||null}),{status:200,headers:{"content-type":"application/json"}});
   if(body.op==="create"){if(values.has(key))return new Response(JSON.stringify({error:"exists"}),{status:409});values.set(key,body.value);return new Response(JSON.stringify({value:body.value}),{status:200});}
   if(body.op==="update"){const next={...(values.get(key)||{}),...(body.value||{})};values.set(key,next);return new Response(JSON.stringify({value:next}),{status:200});}
   if(body.op==="delete"){values.delete(key);return new Response(JSON.stringify({deleted:true}),{status:200});}
   if(body.op==="list")return new Response(JSON.stringify({items:[...values.entries()].filter(([k])=>k.startsWith(body.prefix||"")).map(([key,value])=>({key,value}))}),{status:200});
   return new Response(JSON.stringify({ok:true}),{status:200});
  }}),
  values
 };
}
function storageEnv(requests={}){
 return {...env,PROFILE_STORAGE_MANAGEMENT_ENABLED:"true",ESIGN_DO:governanceBinding(requests)};
}
async function storageDocument(overrides={}){
 const hash=await sha256(new TextEncoder().encode("test"));
 return {documentId:"DOC-TRIAL-1",reference:"IRPA-TEST-001",title:"Test personal upload",documentType:"OTHER",
  ownerUid:"profile-owner-1",uploadedByUid:"profile-owner-1",fileId:"drive-1",fileName:"trial.pdf",fileSize:4,
  sha256:hash,archiveCategory:"Administrative Documents",status:"WORKING",recordOrigin:"TRIAL",fixture:true,
  createdAt:"2026-01-01T00:00:00.000Z",...overrides};
}
function putDocument(state,document){
 state.docs[document.documentId]={fields:{},plain:{...document}};
}

test("delegated initiators cannot issue INVOICE before approval and cannot issue Cash Receipt at all",async()=>{
 for(const [type,expectedStatus,expectedCode] of [["INVOICE",409,"DOCUMENT_REQUEST_APPROVAL_REQUIRED"],["CASH_RECEIPT",403,"CASH_RECEIPT_DIRECTORATE_REQUIRED"]]){
  const state={docs:{},writes:[],deletedFiles:[],initiatorGrant:true};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:type,fields:{}}),env);
  assert.equal(response.status,expectedStatus,type+" initiator restriction");
  const result=await response.json();
  assert.equal(result.code,expectedCode);
  if(type==="INVOICE")assert.match(result.error,/Finance Officer profile emp-1/);
  else assert.match(result.error,/Initiator grant cannot issue them/);
  assert.equal(state.issueInput,undefined);
  assert.equal(state.writes.length,0);
 }
});

test("Cash Receipt direct issue bypasses approval even when governance is ON and is limited to ED, DIO and DFA",async()=>{
 const roles=["Executive Director","Director of Internal Oversight","Director Finance & Administration"];
 for(const authorityRole of roles){
  const state={docs:{},writes:[],deletedFiles:[],authorityRole};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"IRPA programme partner",amount:"1250.50",currency:"TZS",paymentMethod:"BANK_TRANSFER",sourceReference:"BANK-REF-2026-001"}}),{...env,DOCUMENT_GOVERNANCE_ENFORCED:"true"});
  assert.equal(response.status,201,authorityRole+" direct Cash Receipt issue");
  const result=await response.json();
  assert.equal(result.authorisation,null);
  assert.ok(state.issueInput);
  assert.equal(state.issueInput.fields.issuerAuthorityRole,authorityRole);
  assert.equal(state.issueInput.fields.issuerSignatureVerified,true);
  assert.equal(state.issueInput.fields.reconciliationStatus,"PENDING");
 }
});

test("Cash Receipt cannot be issued by Finance Officer or Board Secretary",async()=>{
 for(const authorityRole of ["Finance Officer","Board Secretary"]){
  const state={docs:{},writes:[],deletedFiles:[],authorityRole};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"IRPA programme partner",amount:"1250.50",currency:"TZS",paymentMethod:"BANK_TRANSFER",sourceReference:"BANK-REF-2026-001"}}),env);
  assert.equal(response.status,403,authorityRole);
  assert.equal((await response.json()).code,"DOCUMENT_ISSUE_FORBIDDEN");
  assert.equal(state.issueInput,undefined);
 }
});

test("public QR route serves a PDF verification report built from the verified record",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"};
 const deps=makeDeps(state),router=createDocumentLifecycleRouter(deps);
 const response=await router(new Request("https://example.test/v/"+ "a".repeat(40),{method:"GET"}),env);
 assert.equal(response.status,200);
 assert.equal(response.headers.get("content-type"),"application/pdf");
 assert.match(response.headers.get("content-disposition"),/IRPA-QR-Verification\.pdf/);
 assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer()).subarray(0,5)),[37,80,68,70,45]);
 assert.equal(state.renderedReport.reference,"IRPA-CR-2026-000007");
});
test("restricted upload is denied server-side without restricted permission",async()=>{
  const state={docs:{},writes:[],deletedFiles:[]};const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{fileName:"x.pdf",contentType:"application/pdf",base64:btoa("test"),title:"Restricted",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Restricted"}),env);
  assert.equal(response.status,403);assert.match(await response.text(),/Restricted document upload permission/);
});

test("Finance Officer may upload only the Cash Receipt evidence canary under verified Finance authority",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{
    fileName:"cash-receipt-evidence-canary.pdf",
    contentType:"application/pdf",
    base64:btoa("test"),
    title:"Cash Receipt evidence canary",
    documentType:"CASH_RECEIPT_EVIDENCE",
    archiveCategory:"Finance Documents",
    classification:"Confidential",
    canaryDocumentId:"DOC-E2E-CANARY-CASH-RECEIPT-EVIDENCE"
  }),env);
  assert.equal(response.status,201,await response.clone().text());
  const result=await response.json();
  assert.equal(result.documentId,"DOC-E2E-CANARY-CASH-RECEIPT-EVIDENCE");
  assert.equal(state.writes.some(write=>write.path.startsWith("documents/")),true);
});
test("Finance Officer cannot create non-evidence canary fixtures",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/upload",{
    fileName:"finance-canary.pdf",
    contentType:"application/pdf",
    base64:btoa("test"),
    title:"Finance canary",
    documentType:"Finance",
    archiveCategory:"Finance Documents",
    classification:"Internal",
    canaryDocumentId:"DOC-E2E-CANARY-FINANCE"
  }),env);
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/Finance Officer may create only CASH_RECEIPT_EVIDENCE canaries/);
  assert.equal(state.writes.length,0);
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
test("verified Executive Director authority can review a restricted issued document",async()=>{
 const id="IRPA-TEST-RESTRICTED-ISSUED";
 const state={docs:{[id]:{plain:{documentId:id,reference:"IRPA-INV-2026-000001",documentType:"INVOICE",fileId:"registered-file",classification:"Restricted",ownerUid:"finance-owner",issuanceStatus:"ISSUED",approvalStatus:"PENDING"}}},writes:[],authorityRole:"Executive Director"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/download",{documentId:id,fileId:"different-file"}),env);
 assert.equal(response.status,409,"verified ED review authority must pass the access gate before the mismatched file reference is rejected");
 assert.match(await response.text(),/does not match/);
});

test("Finance authority cannot use the Executive Director restricted issued-document review override",async()=>{
 const id="IRPA-TEST-RESTRICTED-ISSUED";
 const state={docs:{[id]:{plain:{documentId:id,reference:"IRPA-INV-2026-000001",documentType:"INVOICE",fileId:"registered-file",classification:"Restricted",ownerUid:"finance-owner",issuanceStatus:"ISSUED",approvalStatus:"PENDING"}}},writes:[],authorityRole:"Finance Officer"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/download",{documentId:id,fileId:"registered-file"}),env);
 assert.equal(response.status,403);
 assert.match(await response.text(),/selected access authority does not permit/i);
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
  assert.deepEqual(saved.authorizedUids,["emp-1","board-member-2"]);
  assert.deepEqual(saved.authorizedRoles,["Board Member","Executive Director"]);
  assert.deepEqual(saved.authorizedDepartments,["Governance","Board Secretariat"]);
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


test("Cash Receipt is a simple payer acknowledgement and requires no evidence upload",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"},router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor",amount:"1250.50",currency:"TZS",paymentMethod:"BANK_TRANSFER",sourceReference:"BANK-REF-2026-001"}}),env);
  assert.equal(response.status,201);
  const data=await response.json();
  assert.equal(data.reference,"IRPA-CR-"+new Date().getUTCFullYear()+"-000007");
  assert.equal(data.status,"PENDING_PDF");
  assert.match(data.verificationUrl,/\/v\/[A-Za-z0-9_-]{40}$/);
  assert.equal(data.registrationNumber,"00NGO/R/5491");
  assert.equal(state.issueInput.fields.sourceReference,"BANK-REF-2026-001");
  assert.equal(state.issueInput.fields.issuerSignatureVerified,true);
  assert.equal(state.issueInput.fields.officialStampRequired,undefined);
  assert.equal(state.issueInput.fields.reconciliationStatus,"PENDING");
 });
 
test("typed Document Register issuance rejects an active user without a records role",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],researchUser:true},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"DOCUMENT_REGISTER",fields:{date:"2026-12-14",title:"Register entry",documentType:"Policy",classification:"Internal",custodian:"Records"}}),env);
 assert.equal(response.status,403);
 assert.match((await response.json()).error,/selected access authority/i);
});
test("Cash Receipt requires its own source reference rather than a legacy linked-document reference",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"},router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor",amount:"10",currency:"TZS",paymentMethod:"BANK_TRANSFER",incomeCategory:"MEMBERSHIP",purpose:"Grant"}}),env);
  assert.equal(response.status,400);
  assert.match((await response.json()).error,/Required field missing: sourceReference/);
 });
test("Cash Receipt evidence upload requires a verified director authority session and is readable by independent reconciler roles",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Director Internal Oversight"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/upload",{fileName:"bank-slip.pdf",contentType:"application/pdf",base64:btoa("%PDF-1.7\\nevidence"),title:"Cash Receipt supporting evidence",documentType:"CASH_RECEIPT_EVIDENCE",archiveCategory:"Finance Documents",classification:"Confidential"}),env);
 assert.equal(response.status,201);
 const data=await response.json();
 const record=state.docs[data.documentId].plain;
 assert.equal(record.documentType,"CASH_RECEIPT_EVIDENCE");
 assert.equal(record.uploadedByAuthorityRole,"Director Internal Oversight");
 assert.equal(record.uploaderAuthorityVerified,true);
 assert.ok(record.authorizedRoles.includes("Finance Officer"));
 assert.equal(record.accessPolicy,"CONTROLLED");
});
test("typed IRPA document issuance rejects missing required form fields before allocation",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Executive Director"},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor"}}),env);
 assert.equal(response.status,400);
 assert.match((await response.json()).error,/Required field missing: amount/);
});
test("public QR verification endpoint is read-only and does not require an authenticated identity",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(new Request("https://example.test/api/document-lifecycle/verify?token="+"a".repeat(40)),env);
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.valid,true);
 assert.equal(data.reference,"IRPA-CR-2026-000007");
 assert.equal(data.amount,1250.5);
 assert.equal(data.currency,"TZS");
 assert.equal(Object.hasOwn(data,"registrationNumber"),false);
 assert.equal(state.writes.length,0);
});

test("issued Cash Receipt PDF is attached and issued without an IRPA stamp",async()=>{
  const document={documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",ownerUid:"emp-1",classification:"Internal",archiveCategory:"Finance Documents",status:"WORKING",issuanceStatus:"PENDING_PDF",issuerUid:"emp-1",issuerAuthorityRole:"Executive Director",issuerSignatureVerified:true,reconciliationStatus:"PENDING"};
  const state={docs:{[document.documentId]:{plain:document}},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
  const bytes=new TextEncoder().encode("%PDF-1.4\\nIRPA PDF");
  const workbookBytes=new Uint8Array([0x50,0x4b,0x03,0x04,0x14,0x00,0x00,0x00]);
  const payload={documentId:document.documentId,base64:btoa(String.fromCharCode(...bytes)),workbookBase64:btoa(String.fromCharCode(...workbookBytes))};
  const response=await router(req("/api/document-lifecycle/attach-issued-pdf",payload),env);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.documentId,document.documentId);
  assert.equal(result.fileId,"drive-upload-1");
  assert.equal(result.status,"WORKING");
  assert.equal(result.issuanceStatus,"ISSUED");
  assert.equal(result.officialStampApplied,undefined);
  assert.equal(result.workbookFileId,"drive-upload-2");
  assert.equal(state.cashReceiptStampCalls||0,0);
  assert.equal(state.writes.filter(row=>row.path.startsWith("documents/")).length,1);
  assert.equal(state.docs[document.documentId].plain.fileId,"drive-upload-1");
  assert.equal(state.docs[document.documentId].plain.officialStampApplied,undefined);
  assert.equal(state.docs[document.documentId].plain.workbookFileName,"IRPA-CR-2026-000007.xlsx");
  assert.equal(state.docs[document.documentId].plain.workbookSha256,await sha256(workbookBytes));
  state.downloadBytes=workbookBytes;
  const workbookDownload=await router(req("/api/document-lifecycle/download",{documentId:document.documentId,fileId:result.workbookFileId}),env);
  assert.equal(workbookDownload.status,200);
  const workbookResult=await workbookDownload.json();
  assert.equal(workbookResult.fileName,"IRPA-CR-2026-000007.xlsx");
  assert.equal(workbookResult.contentType,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(workbookResult.sha256,await sha256(workbookBytes));
  assert.equal(state.writes.at(-1).fields.action.stringValue,"DOCUMENT_LIFECYCLE_ISSUED_PDF_ATTACHED");
  const retry=await router(req("/api/document-lifecycle/attach-issued-pdf",payload),env);
  assert.equal(retry.status,409);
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
 const response=await router(new Request("https://example.test/api/document-lifecycle/verify?token="+"b".repeat(40)),env);
 assert.deepEqual(await response.json(),{ok:true,valid:false,organizationName:"Improvement of Rangeland in Pastoral Areas (IRPA)",authenticityStatus:"INVALID",status:"NOT FOUND"});
});


test("any active IRPA identity can issue a Procurement Request without a departmental authority session",async()=>{
 const state={docs:{},writes:[],deletedFiles:[]},router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"PROCUREMENT_REQUEST",fields:{date:"2026-12-14",requester:"Staff member",department:"Rangeland Management",unit:"Field Unit",title:"Field supplies",description:"Supplies for approved field activities",estimatedAmount:"250000",currency:"TZS",procurementMethod:"Request for Quotations",requiredByDate:"2026-12-20"}}),env);
 assert.equal(response.status,201);
 assert.equal((await response.json()).status,"PENDING_PDF");
 assert.equal(state.issueInput.fields.classification,"Internal");
 assert.deepEqual(state.issueInput.fields.authorizedRoles,[]);
});
test("Director of Finance and Administration can issue a simple Cash Receipt without an upload",async()=>{
  const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Director Finance & Administration"};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"CASH_RECEIPT",fields:{date:"2026-12-14",payer:"Donor",amount:"10",currency:"TZS",paymentMethod:"BANK_TRANSFER",sourceReference:"BANK-REF-2026-002"}}),env);
  assert.equal(response.status,201);
  assert.equal(state.issueInput.fields.classification,"Confidential");
  assert.equal(state.issueInput.fields.issuerAuthorityRole,"Director Finance & Administration");
  assert.equal(state.issueInput.fields.issuerSignatureVerified,true);
  assert.equal(state.issueInput.fields.officialStampRequired,undefined);
  assert.equal(state.issueInput.fields.reconciliationStatus,"PENDING");
  assert.ok(state.issueInput.fields.authorizedRoles.includes("Finance Officer"));
 });
 
test("Purchase Order issuance accepts only Procurement, Finance or DIO authority at the Gateway",async()=>{
 const fields={date:"2026-12-14",supplier:"Supplier",items:"Items",amount:"10",currency:"TZS",deliveryTerms:"Delivery",approvedBy:"Authorised Officer",requestForQuotationReference:"IRPA-RFQ-2026-000001"};
 for(const authorityRole of ["Procurement Officer","Procurement Manager","Procurement Team Member","Director Procurement","Finance Personnel","Finance Manager","Accountant","Finance Officer","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]){
  const state={docs:{},writes:[],deletedFiles:[],authorityRole};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"PURCHASE_ORDER",fields}),env);
  assert.equal(response.status,404,authorityRole+" must pass release authorisation and reach linked-RFQ validation");
  assert.match((await response.json()).error,/linked source document reference was not found/i);
  assert.equal(state.writes.length,0);
 }
 for(const authorityRole of ["Executive Director","Board Secretary","Director Livestock","Director Human Resources","Director Operations"]){
  const state={docs:{},writes:[],deletedFiles:[],authorityRole};
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/issue",{documentType:"PURCHASE_ORDER",fields}),env);
  assert.equal(response.status,403,authorityRole+" must be denied before linked-document validation");
  assert.equal((await response.json()).code,"DOCUMENT_ISSUE_FORBIDDEN");
  assert.equal(state.writes.length,0);
 }
});
test("Grant funding invoice does not require procurement source documents and permits a director issuer",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Director Internal Oversight",linkedDocs:{
  "IRPA-PO-2026-000001":{documentId:"PO-1",reference:"IRPA-PO-2026-000001",documentType:"PURCHASE_ORDER",classification:"Confidential",authorizedRoles:["Finance Officer","Director Internal Oversight"],issuanceStatus:"ISSUED"},
  "IRPA-DN-2026-000001":{documentId:"DN-1",reference:"IRPA-DN-2026-000001",documentType:"DELIVERY_NOTE",classification:"Confidential",authorizedRoles:["Finance Officer","Director Internal Oversight"],issuanceStatus:"ISSUED"}
 }};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"INVOICE",fields:{date:"2026-12-14",funder:"Pastoral Development Fund",funderAddress:"Arusha, Tanzania",grantReference:"GRANT-2026-01",fundingAgreementDate:"2026-01-15",project:"Rangeland restoration",fundingPeriod:"2026",fundingMilestone:"First agreed tranche",amount:"100",currency:"TZS",paymentDueDate:"2026-12-30"}}),env);
 assert.equal(response.status,201);
});
test("Documents Portal grant funding invoice uses funding agreement details and is issuable by authorized signatories",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Director Finance & Administration"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"DONOR_INVOICE",fields:{date:"2026-12-16",funder:"Example Funder",funderAddress:"Dar es Salaam",grantReference:"GRANT-2026-01",fundingAgreementDate:"2026-01-01",project:"Rangeland programme",fundingPeriod:"2026",fundingMilestone:"First agreed tranche",amount:"1000",currency:"TZS",paymentDueDate:"2026-12-31"}}),env);
 assert.equal(response.status,201);
 assert.equal(state.issueInput.type,"DONOR_INVOICE");
 assert.equal(state.issueInput.portal,"Documents Portal");
 assert.equal(state.issueInput.fields.funder,"Example Funder");
 assert.ok(state.issueInput.fields.authorizedRoles.includes("Director Finance & Administration"));
 assert.equal(state.issueInput.fields.purchaseOrderReference,undefined);
 assert.equal(state.issueInput.fields.deliveryNoteReference,undefined);
});
test("Finance Officer cannot issue a Donor Invoice without an authorized signatory role",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"DONOR_INVOICE",fields:{date:"2026-12-16",donorName:"Example Funder",amount:"1000",currency:"TZS"}}),env);
 assert.equal(response.status,403);
 assert.equal(state.writes.length,0);
});
test("Payment Voucher requires a Goods/Services Received Note and records the supplier invoice reference without linking it to an IRPA grant claim",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],authorityRole:"Finance Officer",linkedDocs:{
  "IRPA-GRN-2026-000001":{documentId:"GRN-1",reference:"IRPA-GRN-2026-000001",documentType:"GOODS_SERVICES_RECEIVED_NOTE",classification:"Confidential",authorizedRoles:["Finance Officer"],issuanceStatus:"ISSUED"},
 }};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/issue",{documentType:"PAYMENT_VOUCHER",fields:{date:"2026-12-14",payee:"Supplier",amount:"100",currency:"TZS",purpose:"Payment",accountCode:"6100",preparedBy:"Finance Officer",approvedBy:"Executive Director",goodsReceivedNoteReference:"IRPA-GRN-2026-000001",supplierInvoiceReference:"SUPPLIER-INV-2026-001"}}),env);
 assert.equal(response.status,201);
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
 const state={docs:{"IRPA-TEST000000000000000000":{plain:{documentId:"IRPA-TEST000000000000000000",reference:"IRPA-CR-2026-000007",documentType:"CASH_RECEIPT",fileId:"drive-private-pdf",fileName:"receipt.pdf",contentType:"application/pdf",issuedAt:"2026-12-14T00:00:00.000Z",amount:1250.5,currency:"TZS",status:"WORKING",issuanceStatus:"ISSUED",approvalStatus:"APPROVED",donor:"Sensitive Donor",ownerEmail:"private@example.invalid"}}},writes:[],deletedFiles:[],authorityRole:"Board Secretary"};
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
 assert.equal(Object.hasOwn(result.documents[0],"fileId"),false,"Board Secretary register must not expose finance archive file references");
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
 const response=await router(new Request("https://example.test/api/document-lifecycle/verify?token="+"a".repeat(40)),{DOCUMENT_ISSUANCE_MODULE_ENABLED:"false"});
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

test("verified Cash Receipt issuer may upload Finance evidence but receives no general Finance-category bypass",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true,authorityRole:"Executive Director"};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const evidence=await router(req("/api/document-lifecycle/upload",{canaryDocumentId:"DOC-CANARY-CASH-RECEIPT-EVIDENCE",fileName:"cash-receipt-evidence.pdf",contentType:"application/pdf",base64:btoa("evidence-fixture"),title:"Cash Receipt evidence canary",documentType:"CASH_RECEIPT_EVIDENCE",archiveCategory:"Finance Documents",classification:"Confidential"}),env);
 assert.equal(evidence.status,201,JSON.stringify(await evidence.clone().json()));
 const result=await evidence.json();
 const stored=state.docs[result.documentId].plain;
 assert.equal(stored.fixture,true);
 assert.equal(stored.recordOrigin,"TRIAL");
 assert.equal(stored.uploadedByAuthorityRole,"Executive Director");
 assert.equal(stored.uploaderAuthorityVerified,true);
 const ordinary=await router(req("/api/document-lifecycle/upload",{canaryDocumentId:"DOC-CANARY-ORDINARY-FINANCE",fileName:"ordinary-finance.pdf",contentType:"application/pdf",base64:btoa("ordinary-fixture"),title:"Ordinary Finance upload",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Confidential"}),env);
 assert.equal(ordinary.status,403);
 assert.equal((await ordinary.json()).code,"CATEGORY_FINANCE");
 assert.equal(Object.keys(state.docs).length,1,"only the explicitly authorised Cash Receipt evidence upload may be stored");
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

test("profile storage feature remains disabled unless the explicit flag is enabled",async()=>{
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/storage/overview",{}),env);
 assert.equal(response.status,404);
 assert.equal((await response.json()).code,"PROFILE_STORAGE_MANAGEMENT_DISABLED");
 assert.equal(state.deletedFiles.length,0);
});

test("profile owner permanently deletes multiple TRIAL uploads, verifies absence from Drive and Trash, audits and refreshes quota",async()=>{
 const first=await storageDocument({documentId:"DOC-TRIAL-1",fileId:"drive-1"});
 const second=await storageDocument({documentId:"DOC-TRIAL-2",fileId:"drive-2",fileName:"trial-two.pdf"});
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true,
  quota:{storageQuota:{usage:"100",usageInDrive:"100",usageInDriveTrash:"0",limit:"1000"}}};
 putDocument(state,first);putDocument(state,second);
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/storage/delete",{reason:"Approved TRIAL fixture cleanup",
  items:[{documentId:first.documentId,fileId:first.fileId},{documentId:second.documentId,fileId:second.fileId}]}),storageEnv());
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.complete,true);
 assert.equal(result.results.length,2);
 assert.ok(result.results.every(item=>item.deleted&&item.verifiedNotInTrash));
 assert.deepEqual(new Set(state.deletedFiles),new Set(["drive-1","drive-2"]));
 assert.equal(state.docs[first.documentId].plain.fileId,null);
 assert.equal(state.docs[second.documentId].plain.fileId,null);
 assert.equal(result.quota.usedBytes,92);
 assert.ok(state.writes.some(write=>write.path==="audit/"+first.documentId&&write.fields.action==="PROFILE_STORAGE_FILE_DELETED"));
 assert.ok(state.writes.some(write=>write.path==="audit/"+second.documentId&&write.fields.action==="PROFILE_STORAGE_FILE_DELETED"));
 assert.ok(state.driveFiles["drive-1"].exists===false&&state.driveFiles["drive-2"].exists===false);
});

test("profile storage refuses another user's Drive document",async()=>{
 const document=await storageDocument({ownerUid:"other-user",uploadedByUid:"other-user"});
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true};
 putDocument(state,document);
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/storage/delete",{reason:"test",items:[{documentId:document.documentId,fileId:document.fileId}]}),storageEnv());
 assert.equal(response.status,409);
 assert.equal((await response.json()).code,"PROFILE_STORAGE_DELETE_BLOCKED");
 assert.equal(state.deletedFiles.length,0);
 assert.equal(state.docs[document.documentId].plain.fileId,"drive-1");
});

test("profile storage blocks real meetings, ten-year retention, finance/approval links and the only governance copy",async()=>{
 const cases=[
  ["meeting",{recordOrigin:"PRODUCTION",fixture:false,meetingId:"meeting-1",createdAt:"2010-01-01T00:00:00.000Z"},"Real meeting records are protected."],
  ["retention",{recordOrigin:"PRODUCTION",fixture:false,createdAt:"2020-01-01T00:00:00.000Z"},"ten-year retention"],
  ["production-test-ids",{recordOrigin:"PRODUCTION",fixture:false,testRunId:"run-123",canaryDocumentId:"canary-123",createdAt:"2020-01-01T00:00:00.000Z"},"ten-year retention"],
  ["finance",{recordOrigin:"PRODUCTION",fixture:false,createdAt:"2010-01-01T00:00:00.000Z",archiveCategory:"Finance Documents"},"approval, finance"],
  ["approval",{recordOrigin:"PRODUCTION",fixture:false,createdAt:"2010-01-01T00:00:00.000Z",approvalRequestId:"approval-1"},"approval, finance"],
  ["governance",{recordOrigin:"PRODUCTION",fixture:false,createdAt:"2010-01-01T00:00:00.000Z",archiveCategory:"Governance Documents",documentType:"BOARD_RESOLUTION"},"only verified copy"]
 ];
 for(const [name,overrides,expected] of cases){
  const document=await storageDocument({documentId:"DOC-"+name,fileId:"drive-"+name,...overrides});
  const state={docs:{},writes:[],deletedFiles:[],profileOwner:true};putDocument(state,document);
  const router=createDocumentLifecycleRouter(makeDeps(state));
  const response=await router(req("/api/document-lifecycle/storage/overview",{}),storageEnv());
  assert.equal(response.status,200,name);
  const result=await response.json();
  assert.equal(result.items.length,1,name);
  assert.match(result.items[0].blockedReason,new RegExp(expected,"i"),name);
  assert.equal(result.items[0].canDelete,false,name);
 }
});

test("profile storage lists firestore-emergency references as non-Drive and blocks deletion",async()=>{
 const document=await storageDocument({fileId:"firestore-emergency://documents/emergency-1"});
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true};putDocument(state,document);
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/storage/overview",{}),storageEnv());
 assert.equal(response.status,200);
 const item=(await response.json()).items[0];
 assert.equal(item.storageProvider,"FIRESTORE_EMERGENCY");
 assert.match(item.blockedReason,/not a Google Drive file/i);
 assert.equal(item.canDelete,false);
});

test("profile storage duplicate cleanup keeps one exact SHA-256 copy",async()=>{
 const first=await storageDocument({documentId:"DOC-DUP-1",fileId:"drive-dup-1"});
 const second=await storageDocument({documentId:"DOC-DUP-2",fileId:"drive-dup-2",fileName:"copy.pdf"});
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true};putDocument(state,first);putDocument(state,second);
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const overview=await router(req("/api/document-lifecycle/storage/overview",{}),storageEnv());
 const items=(await overview.json()).items;
 assert.equal(items.length,2);
 assert.ok(items.every(item=>item.duplicateKind==="SHA256"));
 const response=await router(req("/api/document-lifecycle/storage/delete",{reason:"Remove verified duplicate",
  items:[{documentId:first.documentId,fileId:first.fileId,keepFileId:second.fileId}]}),storageEnv());
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.results[0].deleted,true);
 assert.deepEqual(state.deletedFiles,["drive-dup-1"]);
 assert.equal(state.docs[second.documentId].plain.fileId,"drive-dup-2");
});

test("Drive permanent-delete failure leaves the document file reference intact and records failure",async()=>{
 const document=await storageDocument();
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true,failDelete:true};putDocument(state,document);
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const response=await router(req("/api/document-lifecycle/storage/delete",{reason:"Trial cleanup",
  items:[{documentId:document.documentId,fileId:document.fileId}]}),storageEnv());
 assert.equal(response.status,207);
 const result=await response.json();
 assert.equal(result.complete,false);
 assert.equal(result.results[0].deleted,false);
 assert.equal(state.docs[document.documentId].plain.fileId,"drive-1");
 assert.equal(state.docs[document.documentId].plain.storageDeletionStatus,"DELETE_FAILED");
 assert.ok(state.writes.some(write=>write.path==="audit/"+document.documentId&&write.fields.action==="PROFILE_STORAGE_DELETE_FAILED"));
});

test("non-TRIAL deletion requires ED approval plus a cryptographically verified active DIO signature",async()=>{
 const document=await storageDocument({recordOrigin:"PRODUCTION",fixture:false,createdAt:"2010-01-01T00:00:00.000Z"});
 const hash=await sha256(new TextEncoder().encode("test"));
 const requestId="storage-request-1",reason="Remove obsolete personal duplicate after retention review";
 const approval={id:requestId,type:"PROFILE_STORAGE_DELETION_AUTHORIZATION",status:"APPROVED",
  requesterUid:"profile-owner-1",assigneeUid:"ed-1",assigneeRole:"Executive Director",decisionByUid:"ed-1",
  details:{documentId:document.documentId,fileId:document.fileId,fileName:document.fileName,sizeBytes:4,sha256:hash,reason,recordOrigin:"PRODUCTION"},
  audit:[{action:"APPROVED",actorUid:"ed-1"}]};
 const requestKey="documentGovernanceRequests/"+requestId;
 const state={docs:{},writes:[],deletedFiles:[],profileOwner:true,downloadBytes:new TextEncoder().encode("test"),
  profiles:{
   "ed-1":{status:"Active",role:"Executive Director"},
   "dio-1":{status:"Active",role:"Director of Internal Oversight"}
  },
  envelopes:{"firebase-envelope-1":{gatewayEnvelopeId:"gateway-envelope-1"}},
  verifyCanonicalSignatureEnvelope:async()=>({ok:true,lastSignedByUid:"dio-1",envelope:{
   externalReference:"firebase-envelope-1",documentId:"LIFE-STORAGE-AUTH-test",status:"Completed",
   signers:[{uid:"dio-1",status:"Signed"}]
  }})
 };
 putDocument(state,document);
 const binding=governanceBinding({[requestKey]:approval});
 const testEnv={...storageEnv(),ESIGN_DO:binding};
 const router=createDocumentLifecycleRouter(makeDeps(state));
 const link=await router(req("/api/document-lifecycle/storage/link-request",{requestId,documentId:document.documentId,fileId:document.fileId,reason}),testEnv);
 assert.equal(link.status,200);
 const pdfBytes=new TextEncoder().encode("%PDF-1.7\nDIO authorisation");
 const uploaded=await router(req("/api/document-lifecycle/storage/authorization-upload",{
  requestId,documentId:document.documentId,fileId:document.fileId,reason,fileName:"DIO-authorisation.pdf",
  contentType:"application/pdf",base64:Buffer.from(pdfBytes).toString("base64")
 }),testEnv);
 assert.equal(uploaded.status,201);
 const uploadResult=await uploaded.json();
 const authId=uploadResult.authorizationDocumentId;
 assert.ok(authId);
 const authDoc=state.docs[authId].plain;
 authDoc.status="SIGNED";authDoc.signatureStatus="COMPLETED";authDoc.signatureAssurance="CRYPTOGRAPHICALLY_VERIFIED";
 authDoc.signatureEnvelopeId="firebase-envelope-1";authDoc.signedByUid="dio-1";
 state.verifyCanonicalSignatureEnvelope=async()=>({ok:true,lastSignedByUid:"dio-1",envelope:{
  externalReference:"firebase-envelope-1",documentId:authId,status:"Completed",signers:[{uid:"dio-1",status:"Signed"}]
 }});
 const overview=await router(req("/api/document-lifecycle/storage/overview",{}),testEnv);
 const item=(await overview.json()).items[0];
 assert.equal(item.authorizationReady,true);
 assert.equal(item.canDelete,true);
 const deleted=await router(req("/api/document-lifecycle/storage/delete",{reason,items:[{documentId:document.documentId,fileId:document.fileId,authorizationDocumentId:authId}]}),testEnv);
 assert.equal(deleted.status,200);
 const deletion=await deleted.json();
 assert.equal(deletion.results[0].deleted,true);
 assert.equal(deletion.results[0].verifiedNotInTrash,true);
 assert.equal(state.docs[document.documentId].plain.fileId,null);
});
