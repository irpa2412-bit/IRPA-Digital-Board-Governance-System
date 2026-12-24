import test from "node:test";
import assert from "node:assert/strict";
import {createCloudflareGovernanceStore} from "../src/cloudflareGovernanceStore.mjs";
import {createDocumentGovernanceRouter,assertGovernanceIssue,governanceEnforced} from "../src/documentGovernanceRouter.mjs";

function namespace(){
 const objects=new Map();
 return {get(name){return {fetch:async(_url,init)=>{const body=JSON.parse(init.body),key=body.key;let value=objects.get(name)||null;
  if(key==="__index__"){
   const index=value||{};
   if(body.op==="add")index[body.recordKey]=true;
   if(body.op==="remove")delete index[body.recordKey];
   if(body.op==="list")return Response.json({ok:true,keys:Object.keys(index)});
   objects.set(name,index);return Response.json({ok:true});
  }
  if(body.op==="get")return Response.json({ok:true,value});
  if(body.op==="create"){if(value)return Response.json({ok:false,error:"exists"},{status:409});objects.set(name,{...body.value,_v:1});return Response.json({ok:true});}
  if(body.op==="update"){if(!value)return Response.json({ok:false,error:"not found"},{status:404});if(body.ifVersion!==undefined&&value._v!==body.ifVersion)return Response.json({ok:false,error:"version conflict"},{status:409});objects.set(name,{...value,...body.patch,_v:value._v+1});return Response.json({ok:true});}
  if(body.op==="delete"){objects.delete(name);return Response.json({ok:true});}
  return Response.json({ok:false,error:"unsupported"},{status:400});
 }}},idFromName:key=>key};
}
const T=Date.parse("2026-12-16T05:00:00Z");
const encodeField=value=>Array.isArray(value)?{arrayValue:{values:value.map(encodeField)}}:value&&typeof value==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,encodeField(item)]))}}:typeof value==="boolean"?{booleanValue:value}:typeof value==="number"?{integerValue:String(value)}:{stringValue:String(value)};
const decodeField=value=>value?.arrayValue?(value.arrayValue.values||[]).map(decodeField):value?.mapValue?decodeFields(value.mapValue.fields):value?.stringValue??value?.booleanValue??(value?.integerValue!==undefined?Number(value.integerValue):value);
const decodeFields=fields=>Object.fromEntries(Object.entries(fields||{}).map(([key,value])=>[key,decodeField(value)]));
function setup(){
 let now=T;const env={ESIGN_DO:namespace(),DOCUMENT_GOVERNANCE_ENFORCED:"false"};
 const profiles={
  "director-1":{uid:"director-1",role:"Director Internal Oversight",position:"Director Internal Oversight",appointmentStartDate:"2025-01-01",seniorityRank:1,status:"Active",emailAddress:"director1@irpa.or.tz",assignedRoleEntries:[{assignmentId:"assignment-director-1",assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE",roleId:"director-internal-oversight",roleTitle:"Director Internal Oversight",status:"ACTIVE",effectiveFrom:"2025-01-01",reviewBy:"2027-01-01"}]},
  "director-2":{uid:"director-2",role:"Director Finance & Administration",position:"Director Finance & Administration",appointmentStartDate:"2025-01-01",seniorityRank:3,status:"Active",emailAddress:"director2@irpa.or.tz",assignedRoleEntries:[{assignmentId:"assignment-director-2",assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE",roleId:"director-finance-administration",roleTitle:"Director Finance & Administration",status:"ACTIVE",effectiveFrom:"2025-01-01",reviewBy:"2027-01-01"}]},
  "appeal-1":{role:"Programme Officer",status:"Active",emailAddress:"appeal@irpa.or.tz",documentGovernanceAuthoriser:true},
  "ed-1":{uid:"ed-1",role:"Executive Director",position:"Executive Director",appointmentStartDate:"2025-01-01",seniorityRank:2,status:"Active",emailAddress:"ed@irpa.or.tz"},
  "employee-1":{uid:"employee-1",role:"Programme Officer",position:"Programme Officer",appointmentStartDate:"2025-01-01",status:"Active",emailAddress:"employee1@irpa.or.tz"},
  "unauthorised-1":{uid:"unauthorised-1",role:"Programme Officer",position:"Programme Officer",appointmentStartDate:"2025-01-01",status:"Active",emailAddress:"unauthorised@irpa.or.tz"}
 };
 const delegations=[
  {id:"delegate-director-1",employeeUid:"director-1",edUid:"ed-1",status:"ACTIVE",portal:"BOTH",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:true},
  {id:"delegate-director-2",employeeUid:"director-2",edUid:"ed-1",status:"ACTIVE",portal:"BOTH",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:false},
  {id:"initiator-employee-1",employeeUid:"employee-1",edUid:"ed-1",grantType:"INITIATOR",status:"ACTIVE",portal:"FINANCE",docTypes:["PAYMENT_VOUCHER","INVOICE","CASH_RECEIPT"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"}
 ];
 const adminProfiles={
  "director-1":{recordType:"EMPLOYEE",subjectUid:"director-1",institutionalDesignation:"Director Internal Oversight",status:"Active",seniorityRank:"1",documentApprovalAvailable:true},
  "director-2":{recordType:"EMPLOYEE",subjectUid:"director-2",institutionalDesignation:"Director Finance & Administration",status:"Active",seniorityRank:"2",documentApprovalAvailable:true},
  "appeal-1":{recordType:"EMPLOYEE",subjectUid:"appeal-1",institutionalDesignation:"Programme Officer",status:"Active",documentApprovalAvailable:true},
  "ed-1":{recordType:"EMPLOYEE",subjectUid:"ed-1",institutionalDesignation:"Executive Director",status:"Active",seniorityRank:"1",documentApprovalAvailable:true}
 };
 const deps={
  authenticateFirebaseRequest:async request=>{const uid=request.headers.get("x-test-uid");return {user_id:uid,uid,email:uid+"@irpa.or.tz",token:"test-token",firebaseClaims:{}};},
  readAccessAuthoritySession:async(_env,_uid,sessionId)=>({authorityRole:sessionId}),
  verifyAuthority:async(_env,_claims,authorityRole)=>({verified:true,authorityRole}),
  getFirestoreAdminAccessToken:async()=>"admin-token",
  getFirestoreDocument:async(_env,path)=>{const [collection,uid]=path.split("/");const p=collection==="employees"?profiles[uid]:collection==="administrativeProfiles"?adminProfiles[uid]:null;return p?{fields:Object.fromEntries(Object.entries(p).map(([k,v])=>[k,encodeField(v)]))}:null;},
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>{const source=collection==="employees"?Object.values(profiles):collection==="administrativeProfiles"?Object.values(adminProfiles):collection==="approverDelegations"?delegations:[];return source.filter(p=>p[field]===value).map(p=>({fields:Object.fromEntries(Object.entries(p).map(([k,v])=>[k,encodeField(v)]))}));},
  firestoreDocumentToPlain:doc=>doc?.fields?decodeFields(doc.fields):null,
  clock:()=>now,
  sendNotification:async(_env,message)=>{notifications.push(message)}
 };
 const notifications=[];
 const route=createDocumentGovernanceRouter(deps);
 const store=createCloudflareGovernanceStore(env);
 const call=async(path,uid,role,method="GET",body={})=>{const response=await route(new Request("https://gateway.test"+path,{method,headers:{"content-type":"application/json","x-test-uid":uid,"x-irpa-access-session":role},body:method==="GET"?undefined:JSON.stringify(body)}),env,new URL("https://gateway.test"+path).pathname);return {status:response.status,body:await response.json()};};
 return {env,route,store,call,notifications,setNow:value=>{now=value},profiles,adminProfiles,delegations};
}
test("durable request route persists request, assignment, decision, timeline and append-only audit events",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-1",{rights:{PAYMENT_VOUCHER:true}});
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"director-1"});
 assert.equal(created.status,201);const id=created.body.request.id;
 const assigned=created;
 assert.equal(assigned.status,201);assert.equal(assigned.body.request.assigneeUid,"director-1");
 const selfApproval=await x.call("/api/document-governance/requests/"+id+"/approve","employee-1","Programme Officer","POST",{});
 assert.equal(selfApproval.status,403);
 const tasks=await x.call("/api/document-governance/my-tasks","director-1","Director Internal Oversight");
 assert.equal(tasks.body.tasks.length,1);
 const approved=await x.call("/api/document-governance/requests/"+id+"/approve","director-1","Director Internal Oversight","POST",{});
 assert.equal(approved.body.request.status,"APPROVED");
 const timeline=await x.call("/api/document-governance/requests/"+id+"/timeline","employee-1","Programme Officer");
 assert.deepEqual(timeline.body.request.audit.map(e=>e.action),["REQUESTED","ASSIGNED","APPROVED"]);
 const audit=await x.store.list("documentGovernanceAudit");assert.equal(audit.length,3);
});

test("selected Executive Director receives the initiator request and the approved status is reflected to the requester",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-1",{rights:{PAYMENT_VOUCHER:true}});
 const choices=await x.call("/api/document-governance/authorisers?documentType=PAYMENT_VOUCHER","employee-1","Programme Officer");
 assert.equal(choices.status,200);assert.ok(choices.body.authorisers.some(item=>item.uid==="ed-1"));
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"ed-1",details:{purpose:"Selected ED pathway verification",amount:"125000"}});
 assert.equal(created.status,201);assert.equal(created.body.request.assigneeUid,"ed-1");assert.equal(created.body.request.status,"ASSIGNED");
 assert.equal(created.body.notificationSent,true);
 const tasks=await x.call("/api/document-governance/my-tasks","ed-1","Executive Director");
 assert.equal(tasks.status,200);assert.equal(tasks.body.tasks.length,1);assert.equal(tasks.body.tasks[0].id,created.body.request.id);
 const approved=await x.call("/api/document-governance/requests/"+created.body.request.id+"/approve","ed-1","Executive Director","POST",{});
 assert.equal(approved.status,200);assert.equal(approved.body.request.status,"APPROVED");
 const reflected=await x.call("/api/document-governance/my-requests","employee-1","Programme Officer");
 assert.equal(reflected.status,200);assert.equal(reflected.body.requests[0].status,"APPROVED");
 const timeline=await x.call("/api/document-governance/requests/"+created.body.request.id+"/timeline","employee-1","Programme Officer");
 assert.deepEqual(timeline.body.request.audit.map(item=>item.action),["REQUESTED","ASSIGNED","APPROVED"]);
});


test("Executive Director rejection is reflected in the initiator request history after reload",async()=>{
 const x=setup();
 await x.store.create("documentRequestRights","employee-1",{rights:{PAYMENT_VOUCHER:true}});
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"ed-1"});
 assert.equal(created.status,201);
 const rejected=await x.call("/api/document-governance/requests/"+created.body.request.id+"/reject","ed-1","Executive Director","POST",{reason:"Supporting evidence is incomplete."});
 assert.equal(rejected.status,200);
 assert.equal(rejected.body.request.status,"REJECTED");
 const refreshed=await x.call("/api/document-governance/my-requests","employee-1","Programme Officer");
 assert.equal(refreshed.status,200);
 assert.equal(refreshed.body.requests[0].status,"REJECTED");
 assert.equal(refreshed.body.requests[0].decisionReason,"Supporting evidence is incomplete.");
});
test("initiator-selected Executive Director receives the request in the ED task inbox",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-1",{rights:{PAYMENT_VOUCHER:true}});
 const authorisers=await x.call("/api/document-governance/authorisers?documentType=PAYMENT_VOUCHER","employee-1","Programme Officer");
 assert.equal(authorisers.status,200);
 assert.ok(authorisers.body.authorisers.some(item=>item.uid==="ed-1"));
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"ed-1"});
 assert.equal(created.status,201);
 assert.equal(created.body.request.assigneeUid,"ed-1");
 assert.equal(created.body.request.status,"ASSIGNED");
 const tasks=await x.call("/api/document-governance/my-tasks","ed-1","Executive Director");
 assert.equal(tasks.status,200);
 assert.ok(tasks.body.tasks.some(task=>task.id===created.body.request.id&&task.requesterUid==="employee-1"));
});
test("Executive Director decides assigned Documents management request regardless of another assignee",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-1",{rights:{PAYMENT_VOUCHER:true}});
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"director-1"});
 assert.equal(created.status,201);const id=created.body.request.id;
 const approved=await x.call("/api/document-governance/requests/"+id+"/approve","ed-1","Executive Director","POST",{});
 assert.equal(approved.status,200);assert.equal(approved.body.request.status,"APPROVED");assert.equal(approved.body.request.audit.at(-1).approverId,"ed-1");
});
test("Board Secretary is denied requests and receives only read-only board reports",async()=>{
 const x=setup();await x.store.create("documentRequestRights","board-1",{rights:{PAYMENT_VOUCHER:true}});
 const denied=await x.call("/api/document-governance/requests","board-1","Board Secretary","POST",{documentType:"PAYMENT_VOUCHER"});
 assert.equal(denied.status,403);assert.equal(denied.body.code,"BOARD_SECRETARY_READ_ONLY");
 const reports=await x.call("/api/document-governance/board-reports","board-1","Board Secretary");
 assert.equal(reports.status,200);assert.ok(Array.isArray(reports.body.reports));
 const tasks=await x.call("/api/document-governance/my-tasks","board-1","Board Secretary");
 assert.equal(tasks.status,403);
});
test("rejection requires reason; reminders and emergency appeals are persisted and notified",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-2",{rights:{DONOR_FINANCIAL_REPORT:true}});
 const created=await x.call("/api/document-governance/requests","employee-2","Programme Officer","POST",{documentType:"DONOR_FINANCIAL_REPORT",authorisingOfficerUid:"director-1"});
 const id=created.body.request.id;
 const noReason=await x.call("/api/document-governance/requests/"+id+"/reject","director-1","Director Internal Oversight","POST",{});
 assert.equal(noReason.status,400);
 const reminder=await x.call("/api/document-governance/requests/"+id+"/remind","employee-2","Programme Officer","POST",{});
 assert.equal(reminder.status,200);
 const appeal=await x.call("/api/document-governance/requests/"+id+"/appeal","employee-2","Programme Officer","POST",{authorityUid:"appeal-1",reason:"Emergency deadline"});
 assert.equal(appeal.status,200);
 assert.equal(x.notifications.length,3);
 const inbox=await x.call("/api/document-governance/inbox","director-1","Director Internal Oversight");
 assert.equal(inbox.body.notifications[0].kind,"EMERGENCY_APPEAL");
 assert.match(inbox.body.notifications[0].title,/URGENT/);
 const timeline=await x.call("/api/document-governance/requests/"+id+"/timeline","employee-2","Programme Officer");
 assert.deepEqual(timeline.body.request.audit.slice(-2).map(e=>e.action),["REMINDER_SENT","EMERGENCY_APPEAL"]);
});
test("Employee Register INITIATOR delegation authorises requests and denial names the rule and profile",async()=>{
 const x=setup();
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"ed-1"});
 assert.equal(created.status,201);
 assert.equal(created.body.request.assigneeUid,"ed-1");
 assert.equal(created.body.request.status,"ASSIGNED");
 const denied=await x.call("/api/document-governance/requests","unauthorised-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"ed-1"});
 assert.equal(denied.status,403);
 assert.equal(denied.body.code,"ACTIVE_INITIATOR_GRANT_REQUIRED");
 assert.match(denied.body.error,/Programme Officer profile unauthorised-1/);
 assert.match(denied.body.error,/ACTIVE_INITIATOR_GRANT_REQUIRED/);
});
test("INVOICE remains requestable and requires approval; Cash Receipt is direct issue only",async()=>{
  const x=setup();x.env.DOCUMENT_GOVERNANCE_ENFORCED="true";
  const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"INVOICE",authorisingOfficerUid:"ed-1",details:{purpose:"Approved fixture",amount:"500"}});
  assert.equal(created.status,201,"INVOICE request should persist");
  await assert.rejects(()=>assertGovernanceIssue({env:x.env,requestId:created.body.request.id,type:"INVOICE",store:x.store}),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
  const approved=await x.call("/api/document-governance/requests/"+created.body.request.id+"/approve","ed-1","Executive Director","POST",{});
  assert.equal(approved.status,200,"INVOICE should be authorisable");
  const allowed=await assertGovernanceIssue({env:x.env,requestId:created.body.request.id,type:"INVOICE",store:x.store});
  assert.equal(allowed.status,"APPROVED","INVOICE should become issuable only after approval");
  const cashRequest=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"CASH_RECEIPT",authorisingOfficerUid:"ed-1",details:{purpose:"Direct receipt",amount:"500"}});
  assert.equal(cashRequest.status,400,"Cash Receipt must not create an approval request");
  assert.equal(cashRequest.body.code,"DOCUMENT_AUTHORIZATION_NOT_REQUIRED");
  assert.equal(await assertGovernanceIssue({env:x.env,type:"CASH_RECEIPT",requestId:"",store:x.store}),null,"Cash Receipt must bypass the request/approval workflow");
 });
test("ED requester auto-routes to the most senior available director other than the requester",async()=>{
 const x=setup();
 const result=await x.call("/api/document-governance/requests","ed-1","Executive Director","POST",{documentType:"PURCHASE_ORDER",candidateUids:["director-2"]});
 assert.equal(result.status,201);assert.equal(result.body.autoAssigned,true);assert.equal(result.body.request.assigneeUid,"director-1");
 assert.equal(result.body.request.assigneeRole,"Director Internal Oversight");
 assert.notEqual(result.body.request.assigneeUid,"ed-1");
});
test("an unranked active director remains eligible and deterministic tie-breaking avoids fail-closed on missing rank",async()=>{
 const x=setup();await x.store.create("documentRequestRights","ed-1",{rights:{PAYMENT_VOUCHER:true}});
 delete x.profiles["director-1"].seniorityRank;delete x.profiles["director-2"].seniorityRank;
 const result=await x.call("/api/document-governance/requests","ed-1","Executive Director","POST",{documentType:"PAYMENT_VOUCHER"});
 assert.equal(result.status,201);assert.equal(result.body.request.assigneeUid,"director-1");
});
test("ED requester routing fails closed only when no eligible director exists and creates no orphan request",async()=>{
 const x=setup();await x.store.create("documentRequestRights","ed-1",{rights:{PAYMENT_VOUCHER:true}});
 x.profiles["director-1"].documentApprovalAvailable=false;
 x.profiles["director-2"].documentApprovalAvailable=false;
 const result=await x.call("/api/document-governance/requests","ed-1","Executive Director","POST",{documentType:"PAYMENT_VOUCHER"});
 assert.equal(result.status,409);assert.equal(result.body.code,"ED_REQUEST_NO_ELIGIBLE_DIRECTOR");
 assert.equal((await x.store.list("documentGovernanceRequests")).length,0);
});
test("withdrawal is blocked before 14 days and injectable clock permits reassignment after 14 days",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-3",{rights:{PAYMENT_VOUCHER:true}});
 const created=await x.call("/api/document-governance/requests","employee-3","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER",authorisingOfficerUid:"director-2"});
 assert.equal(created.status,201);
 assert.equal(created.body.request.assigneeUid,"director-2");
 const id=created.body.request.id;
 const early=await x.call("/api/document-governance/requests/"+id+"/withdraw","employee-3","Programme Officer","POST",{nextAssigneeUid:"director-1"});
 assert.equal(early.status,409);assert.equal(early.body.code,"WITHDRAWAL_TOO_EARLY");
 x.setNow(T+14*24*60*60*1000);
 const late=await x.call("/api/document-governance/requests/"+id+"/withdraw","employee-3","Programme Officer","POST",{nextAssigneeUid:"director-1"});
 assert.equal(late.status,200);
 assert.equal(late.body.request.assignments[0].status,"WITHDRAWN_NO_RESPONSE");
 assert.equal(late.body.request.assignments[1].assigneeUid,"director-1");
 const audit=await x.store.list("documentGovernanceAudit");
 assert.ok(audit.some(e=>e.action==="WITHDRAWN_NO_RESPONSE"));
});
test("enforcement switch defaults off; when on Tier 1/2 require matching approved request and Tier 3 remains direct",async()=>{
 const x=setup();assert.equal(governanceEnforced({}),false);
 assert.equal(await assertGovernanceIssue({env:x.env,type:"PAYMENT_VOUCHER",requestId:"",store:x.store}),null);
 assert.equal(await assertGovernanceIssue({env:x.env,type:"PAYMENT_VOUCHER",requestId:"unapproved-request",store:x.store}),null);
 x.env.DOCUMENT_GOVERNANCE_ENFORCED="true";
 await assert.rejects(()=>assertGovernanceIssue({env:x.env,type:"PAYMENT_VOUCHER",requestId:"",store:x.store}),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
 await assert.rejects(()=>assertGovernanceIssue({env:x.env,type:"INVOICE",requestId:"",store:x.store}),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
 assert.equal(await assertGovernanceIssue({env:x.env,type:"GOODS_SERVICES_RECEIVED_NOTE",requestId:"",store:x.store}),null);
 assert.equal(await assertGovernanceIssue({env:x.env,type:"CASH_RECEIPT",requestId:"",store:x.store}),null,"Cash Receipt is direct issue only and never requires an approval request");
});


test("authorised inbox separates new unassigned requests from assigned pending tasks and emits notifications",async()=>{
 const x=setup();
 await x.store.create("documentGovernanceRequests","new-request-1",{id:"new-request-1",type:"PAYMENT_VOUCHER",status:"REQUESTED",requesterUid:"employee-1",createdAt:new Date(T).toISOString(),updatedAt:new Date(T).toISOString(),audit:[{action:"REQUESTED",at:new Date(T).toISOString()}]});
 await x.store.create("documentGovernanceRequests","assigned-request-1",{id:"assigned-request-1",type:"PAYMENT_VOUCHER",status:"ASSIGNED",requesterUid:"employee-2",assigneeUid:"director-1",createdAt:new Date(T).toISOString(),updatedAt:new Date(T).toISOString(),audit:[{action:"ASSIGNED",at:new Date(T+1000).toISOString()}]});
 const edInbox=await x.call("/api/document-governance/inbox","ed-1","Executive Director");
 assert.equal(edInbox.status,200);
 assert.equal(edInbox.body.summary.new,1);
 assert.equal(edInbox.body.requests[0].id,"new-request-1");
 assert.equal(edInbox.body.notifications[0].kind,"NEW_REQUEST");
 const directorInbox=await x.call("/api/document-governance/inbox","director-1","Director Internal Oversight");
 assert.equal(directorInbox.status,200);
 assert.equal(directorInbox.body.summary.pending,1);
 assert.equal(directorInbox.body.requests[0].id,"assigned-request-1");
 assert.equal(directorInbox.body.notifications[0].kind,"TASK_ASSIGNED");
 const boardDenied=await x.call("/api/document-governance/inbox","board-1","Board Secretary");
 assert.equal(boardDenied.status,403);
});

test("authoriser choices are document-specific and request creation assigns and alerts the selected officer",async()=>{
 const x=setup();
 const donorReportChoices=await x.call("/api/document-governance/authorisers?documentType=DONOR_FINANCIAL_REPORT","employee-1","Programme Officer");
 assert.equal(donorReportChoices.status,200);
 assert.deepEqual(donorReportChoices.body.authorisers.map(item=>item.uid),["director-1","ed-1","director-2"]);
 const poChoices=await x.call("/api/document-governance/authorisers?documentType=PURCHASE_ORDER","employee-1","Programme Officer");
 assert.equal(poChoices.status,200);
 assert.deepEqual(poChoices.body.authorisers.map(item=>item.uid),["director-1","ed-1"]);
 await x.store.create("documentRequestRights","employee-1",{rights:{DONOR_FINANCIAL_REPORT:true,PURCHASE_ORDER:true}});
 const created=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{
  documentType:"DONOR_FINANCIAL_REPORT",authorisingOfficerUid:"director-2",details:{amount:"1250",currency:"TZS"}
 });
 assert.equal(created.status,201);
 assert.equal(created.body.request.status,"ASSIGNED");
 assert.equal(created.body.request.assigneeUid,"director-2");
 assert.equal(created.body.notificationSent,true);
 assert.match(x.notifications[0].text,/enquiry details/);
 const invalid=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{
  documentType:"PURCHASE_ORDER",authorisingOfficerUid:"director-2",details:{amount:"1250"}
 });
 assert.equal(invalid.status,403);
 assert.equal(invalid.body.code,"INVALID_DOCUMENT_AUTHORISER");
});

test("non-ED creators must select an eligible officer and non-approval document types cannot enter the request workflow",async()=>{
 const x=setup();await x.store.create("documentRequestRights","employee-1",{rights:{PAYMENT_VOUCHER:true,GOODS_SERVICES_RECEIVED_NOTE:true}});
 const missing=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"PAYMENT_VOUCHER"});
 assert.equal(missing.status,400);assert.equal(missing.body.code,"DOCUMENT_AUTHORISER_REQUIRED");
 const direct=await x.call("/api/document-governance/requests","employee-1","Programme Officer","POST",{documentType:"GOODS_SERVICES_RECEIVED_NOTE",authorisingOfficerUid:"director-1"});
 assert.equal(direct.status,400);assert.equal(direct.body.code,"DOCUMENT_AUTHORIZATION_NOT_REQUIRED");
});

test("Executive Director Purchase Order requests auto-route only to an eligible PO authoriser",async()=>{
 const x=setup();await x.store.create("documentRequestRights","ed-1",{rights:{PURCHASE_ORDER:true}});
 const created=await x.call("/api/document-governance/requests","ed-1","Executive Director","POST",{documentType:"PURCHASE_ORDER"});
 assert.equal(created.status,201);
 assert.equal(created.body.request.assigneeUid,"director-1");
 assert.equal(created.body.request.assigneeRole,"Director Internal Oversight");
});
