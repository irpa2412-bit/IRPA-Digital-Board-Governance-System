import test from "node:test";
import assert from "node:assert/strict";
import { createAuthorizationWorkflowRouter } from "../src/authorizationWorkflowRouter.mjs";

const employee={uid:"requester",status:"Active",currentAppointment:{title:"Programme/Technical Officer",effectiveFrom:"2020-01-01"}};
const member={uid:"requester",status:"Active",currentAppointment:{title:"Programme/Technical Officer",effectiveFrom:"2020-01-01"}};
const encode=value=>value===null?{nullValue:null}:Array.isArray(value)?{arrayValue:{values:value.map(encode)}}:typeof value==="boolean"?{booleanValue:value}:typeof value==="number"?{integerValue:String(value)}:typeof value==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}}:{stringValue:String(value)};
const archive=(id,status="Active")=>({name:"projects/demo/databases/(default)/documents/departmentArchives/"+id,fields:Object.fromEntries(Object.entries({name:"Programme Archive",departmentId:"programmes",departmentName:"Programmes & Field Operations",status,classification:"Internal",archiveType:"Departmental Records"}).map(([k,v])=>[k,encode(v)]))});
function setup(archives=[],identity="employee",profileOverride=null,authorityRole="Programme/Technical Officer"){
 const calls=[];
 const router=createAuthorizationWorkflowRouter({
  authenticateFirebaseRequest:async()=>({user_id:"requester",email:"requester@example.org"}),
  readAccessAuthoritySession:async()=>({authorityRole}),
  getFirestoreAdminAccessToken:async()=>"token",
  getFirestoreDocumentsByField:async(env,collection,field,value)=>collection==="employees"?(identity==="employee"?[{...employee,...(profileOverride||{})}]:[]):collection==="members"?(identity==="member"?[{...member,...(profileOverride||{})}]:[]):[],
  firestoreDocumentToPlain:value=>value,
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{...headers,"content-type":"application/json"}}),
  corsHeaders:()=>({}),
  fetchFn:async(url,options={})=>{calls.push({url:String(url),options});return new Response(JSON.stringify({documents:archives}),{status:200,headers:{"content-type":"application/json"}});}
 });
 return{router,calls};
}
const request=(path,body,headers={})=>new Request("https://gateway.example"+path,{method:body?"POST":"GET",headers:{"content-type":"application/json","x-irpa-access-session":"session-1234567890123456","Idempotency-Key":"test-request-key-0001",...headers},...(body?{body:JSON.stringify(body)}:{})});

test("archive choices expose only active registered archive records with canonical document IDs",async()=>{
 const {router}=setup([archive("active-one"),archive("inactive-one","Inactive"),{name:"projects/demo/databases/(default)/documents/departmentArchives/malformed",fields:{status:encode("Active"),name:encode("Missing department")}}]);
 const response=await router(request("/api/authorization-workflow/archives"),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(result.archives.map(x=>x.id),["active-one"]);
 assert.equal(result.archives[0].departmentId,"programmes");
});

test("creation rejects a missing archive before any workflow write",async()=>{
 const {router,calls}=setup([]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",approverUid:"approver",archiveId:""}}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,422);
 assert.equal(result.code,"ARCHIVE_REQUIRED");
 assert.equal(calls.some(x=>x.url.includes(":commit")),false);
});

test("creation rejects an inactive registered archive",async()=>{
 const {router,calls}=setup([archive("inactive-one","Inactive")]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",approverUid:"approver",archiveId:"inactive-one"}}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,422);
 assert.equal(result.code,"ARCHIVE_NOT_ACTIVE");
 assert.equal(calls.some(x=>x.url.includes(":commit")),false);
});

test("creation rejects an unregistered archive ID",async()=>{
 const {router,calls}=setup([archive("known-one")]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",approverUid:"approver",archiveId:"not-registered"}}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,422);
 assert.equal(result.code,"ARCHIVE_NOT_ACTIVE");
 assert.equal(calls.some(x=>x.url.includes(":commit")),false);
});


test("active Member Register identities can use the Authorization Gateway without an Employee Register appointment",async()=>{
 const {router}=setup([archive("active-one")],"member");
 const response=await router(request("/api/authorization-workflow/archives"),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(result.archives.map(x=>x.id),["active-one"]);
});


test("Authorization creation rejects requests without an idempotency key",async()=>{
 const {router,calls}=setup([]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",archiveId:"active-one"}},{"Idempotency-Key":""}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,400);
 assert.equal(result.code,"IDEMPOTENCY_KEY_REQUIRED");
 assert.equal(calls.some(x=>x.url.includes(":commit")),false);
});



test("requester cannot nominate the document checker during request creation",async()=>{
 const {router,calls}=setup([archive("active-one")]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",approverUid:"approver",reviewerUid:"requester",archiveId:"active-one"}}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,403);assert.equal(result.code,"CHECKER_ASSIGNMENT_ED_REQUIRED");
 assert.equal(calls.some(call=>call.url.includes(":commit")),false);
});

test("the requester cannot be assigned as the document checker",async()=>{
 const requester={uid:"requester-1",name:"Requester",status:"Active",currentAppointment:{title:"Programme Officer",effectiveFrom:"2020-01-01"}};
 const {router,calls}=setupCheckerAssignment({extraProfiles:[requester]});
 const response=await router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"requester-1"}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,422);assert.equal(result.code,"CHECKER_REQUESTER_SEPARATION_REQUIRED");
 assert.equal(calls.some(call=>call.url.includes(":commit")),false);
});

function setupCheckerAssignment({actorUid="ed-1",actorRole="Executive Director",identitySource="employee",checkerRecord=null,extraProfiles=[]}={}){
 const calls=[],record=checkerRecord||{id:"auth-checker-1",workflowType:"Authorization",module:"Authorization & Approvals",organizationalRequest:true,status:"Submitted",reference:"IRPA-AUTH-2026-0001",title:"Field activity",requestedByUid:"requester-1",requestedByName:"Requester",approverUid:"approver-1",approverName:"Approver",implementerUid:"approver-1",checkerUid:null,checkerName:null,involvedUids:["requester-1","approver-1"],history:[],workflowVersion:1,checkerAssignmentVersion:0};
 const profiles=[{uid:actorUid,status:"Active",currentAppointment:{title:actorRole,effectiveFrom:"2020-01-01"}},...extraProfiles];
 const router=createAuthorizationWorkflowRouter({
  authenticateFirebaseRequest:async()=>({user_id:actorUid,email:actorUid+"@example.org"}),
  readAccessAuthoritySession:async()=>({authorityRole:actorRole}),
  getFirestoreAdminAccessToken:async()=>"token",
  getFirestoreDocumentsByField:async(env,collection,field,value)=>collection==="employees"?(identitySource==="employee"?profiles.filter(p=>p.uid===value):[]):collection==="members"?(identitySource==="member"?profiles.filter(p=>p.uid===value):[]):collection==="workflowActions"?[record]:[],
  firestoreDocumentToPlain:value=>value,
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{...headers,"content-type":"application/json"}}),
  corsHeaders:()=>({}),
  fetchFn:async(url,options={})=>{
   calls.push({url:String(url),options});
   if(String(url).includes("/documents/workflowActions/"))return new Response(JSON.stringify({name:"projects/demo/databases/(default)/documents/workflowActions/"+record.id,updateTime:"2026-12-28T12:00:00.000Z",fields:Object.fromEntries(Object.entries(record).filter(([k])=>k!=="id").map(([k,v])=>[k,encode(v)]))}),{status:200});
   if(String(url).includes(":commit"))return new Response("{}",{status:200});
   return new Response(JSON.stringify({documents:[]}),{status:200,headers:{"content-type":"application/json"}});
  }
 });
 return{router,calls,record,profiles};
}

test("ED can assign a dedicated active Employee Register checker to a submitted request",async()=>{
 const checker={uid:"checker-1",name:"Checker One",status:"Active",currentAppointment:{title:"Programme Officer",effectiveFrom:"2020-01-01"}};
 const {router,calls}=setupCheckerAssignment({extraProfiles:[checker]});
 const response=await router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"checker-1"}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,200);assert.equal(result.record.checkerUid,"checker-1");assert.equal(result.record.checkerName,"Checker One");
 assert.equal(result.record.checkerAssignedByUid,"ed-1");assert.ok(result.record.involvedUids.includes("checker-1"));assert.ok(calls.some(call=>call.url.includes(":commit")));
});

test("Member Register identities cannot exercise the Executive Director checker-assignment route",async()=>{
 const {router,calls}=setupCheckerAssignment({actorUid:"ed-member",actorRole:"Executive Director",identitySource:"member"});
 const response=await router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"checker-1"}),{FIREBASE_PROJECT_ID:"demo"});
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"ED_CHECKER_ASSIGNMENT_REQUIRED");
 assert.equal(calls.some(call=>call.url.includes(":commit")),false);
});

test("checker assignment is refused when the actor is not the current Executive Director",async()=>{
 const checker={uid:"checker-1",name:"Checker One",status:"Active",currentAppointment:{title:"Programme Officer",effectiveFrom:"2020-01-01"}};
 const {router,calls}=setupCheckerAssignment({actorUid:"staff-1",actorRole:"Programme Officer",extraProfiles:[checker]});
 const response=await router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"checker-1"}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,403);assert.equal(result.code,"ED_CHECKER_ASSIGNMENT_REQUIRED");assert.equal(calls.some(call=>call.url.includes(":commit")),false);
});

test("checker assignment rejects an inactive employee and keeps checker separate from approver",async()=>{
 const inactive={uid:"checker-1",name:"Inactive Checker",status:"Inactive",currentAppointment:{title:"Programme Officer",effectiveFrom:"2020-01-01"}};
 const first=setupCheckerAssignment({extraProfiles:[inactive]});
 const denied=await first.router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"checker-1"}),{FIREBASE_PROJECT_ID:"demo"});
 assert.equal(denied.status,422);assert.equal((await denied.json()).code,"CHECKER_NOT_ELIGIBLE");
 const approver={uid:"approver-1",name:"Approver",status:"Active",currentAppointment:{title:"Executive Director",effectiveFrom:"2020-01-01"}};
 const second=setupCheckerAssignment({extraProfiles:[approver]});
 const same=await second.router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"approver-1"}),{FIREBASE_PROJECT_ID:"demo"});
 assert.equal(same.status,422);assert.equal((await same.json()).code,"CHECKER_APPROVER_SEPARATION_REQUIRED");
});


test("checker assignment refuses an active-looking Trial Employee Register record",async()=>{
 const trial={uid:"checker-trial",name:"Trial Checker",status:"Active",recordOrigin:"TRIAL",currentAppointment:{title:"Programme Officer",effectiveFrom:"2020-01-01"}};
 const {router,calls}=setupCheckerAssignment({extraProfiles:[trial]});
 const response=await router(request("/api/authorization-workflow/auth-checker-1/assign-checker",{checkerUid:"checker-trial"}),{FIREBASE_PROJECT_ID:"demo"});
 assert.equal(response.status,422);assert.equal((await response.json()).code,"CHECKER_NOT_ELIGIBLE");
 assert.equal(calls.some(call=>call.url.includes(":commit")),false);
});

test("only the current Executive Director can read submitted checker assignments",async()=>{
 const record={id:"auth-checker-queue",workflowType:"Authorization",module:"Authorization & Approvals",organizationalRequest:true,status:"Submitted",reference:"IRPA-AUTH-2026-0002",title:"Programme approval",requestedByName:"Requester",requestCategory:"General Organizational Request",checkerUid:null,checkerName:""};
 const {router}=setupCheckerAssignment({checkerRecord:record});
 const response=await router(request("/api/authorization-workflow/checker-assignments"),{FIREBASE_PROJECT_ID:"demo"});
 assert.equal(response.status,200);assert.equal((await response.json()).assignments[0].checkerUid,"");
});

test("inactive Member Register identities cannot use the Authorization Gateway",async()=>{
 const {router}=setup([archive("active-one")],"member",{status:"Inactive"});
 const response=await router(request("/api/authorization-workflow/archives"),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,403);
 assert.equal(result.code,"ACTIVE_MEMBER_OR_EMPLOYEE_PROFILE_REQUIRED");
});

test("active Member Register identities cannot select an authority outside their current appointment",async()=>{
 const {router}=setup([archive("active-one")],"member",null,"Executive Director");
 const response=await router(request("/api/authorization-workflow/archives"),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,403);
 assert.equal(result.code,"SELECTED_AUTHORITY_MISMATCH");
});
