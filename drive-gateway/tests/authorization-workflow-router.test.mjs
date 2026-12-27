import test from "node:test";
import assert from "node:assert/strict";
import { createAuthorizationWorkflowRouter } from "../src/authorizationWorkflowRouter.mjs";

const employee={uid:"requester",status:"Active",currentAppointment:{title:"Programme/Technical Officer",effectiveFrom:"2020-01-01"}};
const member={uid:"requester",status:"Active",currentAppointment:{title:"Programme/Technical Officer",effectiveFrom:"2020-01-01"}};
const encode=value=>value===null?{nullValue:null}:typeof value==="boolean"?{booleanValue:value}:typeof value==="number"?{integerValue:String(value)}:typeof value==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}}:{stringValue:String(value)};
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
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",reviewerUid:"reviewer",approverUid:"approver",archiveId:""}}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,422);
 assert.equal(result.code,"ARCHIVE_REQUIRED");
 assert.equal(calls.some(x=>x.url.includes(":commit")),false);
});

test("creation rejects an inactive registered archive",async()=>{
 const {router,calls}=setup([archive("inactive-one","Inactive")]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",reviewerUid:"reviewer",approverUid:"approver",archiveId:"inactive-one"}}),{FIREBASE_PROJECT_ID:"demo"});
 const result=await response.json();
 assert.equal(response.status,422);
 assert.equal(result.code,"ARCHIVE_NOT_ACTIVE");
 assert.equal(calls.some(x=>x.url.includes(":commit")),false);
});

test("creation rejects an unregistered archive ID",async()=>{
 const {router,calls}=setup([archive("known-one")]);
 const response=await router(request("/api/authorization-workflow/create",{input:{title:"Field activity",justification:"Need approval",requestedAction:"Deploy",authorityBasis:"Approved workplan",requestCategory:"General Organizational Request",applicationDetails:{requestDetails:"Field deployment details"},urgency:"Normal",decisionAuthority:"Executive Director",reviewerUid:"reviewer",approverUid:"approver",archiveId:"not-registered"}}),{FIREBASE_PROJECT_ID:"demo"});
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
