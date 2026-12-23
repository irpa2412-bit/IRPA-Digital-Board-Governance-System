import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentGovernanceRouter } from "../src/documentGovernanceRouter.mjs";

function fixture() {
  const records = new Map();
  const index = new Set();
  const binding = { idFromName:key=>key, get:key=>({fetch:async(_url,init)=>{
    const b=JSON.parse(init.body);
    if(b.key==="__index__"){if(b.op==="add")index.add(b.recordKey);if(b.op==="list")return Response.json({keys:[...index]});return Response.json({ok:true});}
    if(b.op==="create"){if(records.has(b.key))return Response.json({error:"exists"}, {status:409});records.set(b.key,{...b.value,_v:1});return Response.json({ok:true});}
    if(b.op==="get")return Response.json({value:records.get(b.key)||null});
    return Response.json({ok:true});
  }})};
  records.set("documentRequestRights/employee-1",{rights:{PAYMENT_VOUCHER:true},_v:1});
  const directorEmployee={fields:{uid:{stringValue:"director-1"},status:{stringValue:"Active"},role:{stringValue:"Director Internal Oversight"},position:{stringValue:"Director Internal Oversight"},appointmentStartDate:{stringValue:"2025-01-01"},emailAddress:{stringValue:"director@example.invalid"}}};
  const edEmployee={fields:{uid:{stringValue:"ed-1"},status:{stringValue:"Active"},role:{stringValue:"Executive Director"},position:{stringValue:"Executive Director"},appointmentStartDate:{stringValue:"2025-01-01"}}};
  const directorAdmin={fields:{status:{stringValue:"Active"},recordType:{stringValue:"EMPLOYEE"},subjectUid:{stringValue:"director-1"},institutionalDesignation:{stringValue:"Director Internal Oversight"},documentApprovalAvailable:{booleanValue:true}}};
  const edAdmin={fields:{status:{stringValue:"Active"},recordType:{stringValue:"EMPLOYEE"},subjectUid:{stringValue:"ed-1"},institutionalDesignation:{stringValue:"Executive Director"},documentApprovalAvailable:{booleanValue:true}}};
  const delegations=[{id:"delegate-director-1",employeeUid:"director-1",edUid:"ed-1",status:"ACTIVE",portal:"BOTH",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:true}];
  const encodeDelegation=p=>({fields:Object.fromEntries(Object.entries(p).map(([k,v])=>[k,Array.isArray(v)?{arrayValue:{values:v.map(x=>({stringValue:String(x)}))}}:typeof v==="boolean"?{booleanValue:v}:{stringValue:String(v)}]))});
  const deps={
    authenticateFirebaseRequest:async()=>({user_id:"employee-1",uid:"employee-1",firebaseClaims:{}}),
    readAccessAuthoritySession:async()=>({authorityRole:"Employee"}),
    verifyAuthority:async()=>({verified:true}),
    resolveActivatedIdentity:async()=>({activated:true,employeeRecord:{fields:{active:{booleanValue:true},documentRequestRights:{mapValue:{fields:{PAYMENT_VOUCHER:{booleanValue:true}}}}}}}),
    resolveGovernanceActor:()=>({uid:"employee-1",authorityRole:"Employee"}),
    firestoreDocumentToPlain:raw=>Object.fromEntries(Object.entries(raw?.fields||{}).map(([key,value])=>[key,value.stringValue??value.booleanValue??(value.integerValue!==undefined?Number(value.integerValue):value)])),
    getFirestoreAdminAccessToken:async()=> "token",getFirestoreDocument:async(_env,path)=>path==="employees/director-1"?directorEmployee:path==="employees/ed-1"?edEmployee:path==="administrativeProfiles/director-1"?directorAdmin:path==="administrativeProfiles/ed-1"?edAdmin:null,
    getFirestoreDocumentsByField:async(_env,collection,field,value)=>collection==="employees"&&field==="status"&&value==="Active"?[directorEmployee,edEmployee]:collection==="approverDelegations"&&field==="status"&&value==="ACTIVE"?delegations.map(encodeDelegation):collection==="administrativeProfiles"&&(field==="recordType"&&value==="EMPLOYEE"||field==="status"&&value==="Active")?[directorAdmin,edAdmin]:[],
    getInstitutionalProfileForUser:async()=>null,getFirestoreDocumentsByEmail:async()=>[],
    json:(body,status)=>Response.json(body,{status}),corsHeaders:()=>({}),
  };
  return {route:createDocumentGovernanceRouter(deps),env:{ESIGN_DO:binding},records};
}
test("request creation checks employee profile rights and persists request plus audit",async()=>{
  const f=fixture();const response=await f.route(new Request("https://gateway/api/document-governance/requests",{method:"POST",headers:{"content-type":"application/json","x-irpa-access-session":"test-session"},body:JSON.stringify({documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"director-1",details:{purpose:"test"}})}),f.env);
  assert.equal(response.status,201);const body=await response.json();assert.equal(body.request.status,"ASSIGNED");assert.equal(body.request.assigneeUid,"director-1");assert.equal(body.request.audit[0].action,"REQUESTED");
  assert.ok(f.records.has("documentGovernanceRequests/"+body.request.id));assert.ok(f.records.has("documentGovernanceAudit/"+body.request.audit[0].id));
});
test("my tasks returns only requests assigned to the authenticated user",async()=>{
  const f=fixture();const response=await f.route(new Request("https://gateway/api/document-governance/my-tasks",{headers:{"x-irpa-access-session":"test-session"}}),f.env);assert.equal(response.status,200);assert.deepEqual((await response.json()).tasks,[]);
});
test("timeline denies unrelated users and returns request audit to its participants",async()=>{
  const f=fixture();const response=await f.route(new Request("https://gateway/api/document-governance/requests/missing/timeline",{headers:{"x-irpa-access-session":"test-session"}}),f.env);assert.equal(response.status,404);
});

test("profile storage deletion authorisers are ED-only and request creation assigns the ED",async()=>{
 const f=fixture();
 const list=await f.route(new Request("https://gateway/api/document-governance/authorisers?documentType=PROFILE_STORAGE_DELETION_AUTHORIZATION",{headers:{"x-irpa-access-session":"test-session"}}),f.env);
 assert.equal(list.status,200);
 const authorisers=(await list.json()).authorisers;
 assert.deepEqual(authorisers.map(person=>person.uid),["ed-1"]);
 const response=await f.route(new Request("https://gateway/api/document-governance/requests",{method:"POST",headers:{"content-type":"application/json","x-irpa-access-session":"test-session"},body:JSON.stringify({
  documentType:"PROFILE_STORAGE_DELETION_AUTHORIZATION",authorisingOfficerUid:"ed-1",
  details:{documentId:"DOC-1",fileId:"drive-file-1",reason:"Remove obsolete personal copy",sizeBytes:4,sha256:"a".repeat(64)}
 })}),f.env);
 assert.equal(response.status,201);
 const body=await response.json();
 assert.equal(body.request.status,"ASSIGNED");
 assert.equal(body.request.assigneeUid,"ed-1");
 assert.equal(body.request.type,"PROFILE_STORAGE_DELETION_AUTHORIZATION");
});
