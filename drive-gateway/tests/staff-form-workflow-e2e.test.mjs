import test from "node:test";
import assert from "node:assert/strict";
import {createStaffFormWorkflowRouter} from "../src/staffFormWorkflowRouter.mjs";
import {buildExecutableFormCatalog} from "../../src/authorization/formExecutionRegistry.mjs";
const now=new Date(),today=now.toISOString().slice(0,10);
const profiles=[
 {uid:"ed-1",fullName:"Executive Director",status:"Active",currentAppointment:{title:"Executive Director",effectiveFrom:"2025-01-01"}},
 {uid:"requester-1",fullName:"Programme Officer",status:"Active",currentAppointment:{title:"Programme Officer",effectiveFrom:"2025-01-01"}},
 {uid:"director-senior",fullName:"Senior Director",status:"Active",currentAppointment:{title:"Director Internal Oversight",effectiveFrom:"2025-01-01"}},
 {uid:"director-junior",fullName:"Junior Director",status:"Active",currentAppointment:{title:"Director Livestock",effectiveFrom:"2025-01-01"}},
 {uid:"finance-1",fullName:"Finance Officer",status:"Active",currentAppointment:{title:"Finance Officer",office:"Finance",effectiveFrom:"2025-01-01"}},
 {uid:"hr-1",fullName:"Human Resources Officer",status:"Active",currentAppointment:{title:"HR Officer",office:"Human Resources",effectiveFrom:"2025-01-01"}}
];
const adminProfiles=[{subjectUid:"director-senior",seniorityRank:1},{subjectUid:"director-junior",seniorityRank:2}];
const encode=v=>v===null||v===undefined?{nullValue:null}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}}:{stringValue:String(v)};
const decodeFields=fields=>{const read=v=>{if(v.stringValue!==undefined)return v.stringValue;if(v.booleanValue!==undefined)return v.booleanValue;if(v.integerValue!==undefined)return Number(v.integerValue);if(v.nullValue!==undefined)return null;if(v.arrayValue)return(v.arrayValue.values||[]).map(read);if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,read(x)]));};return Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[k,read(v)]));};
function harness(){
 const records=new Map(),audit=new Map(),envelopes=[],archiveRows=[{id:"archive-1",name:"TRIAL Staff Records",departmentId:"dept-trial",departmentName:"TRIAL Administration",classification:"Internal",archiveType:"Departmental Records",status:"Active"}];let actorUid="ed-1";
 const route=createStaffFormWorkflowRouter({
  authenticateFirebaseRequest:async()=>({user_id:actorUid}),
  readAccessAuthoritySession:async(_env,uid)=>({authorityRole:profiles.find(p=>p.uid===uid)?.currentAppointment?.title}),
  getFirestoreAdminAccessToken:async()=>"test-token",
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>{
   const source=collection==="employees"?profiles:collection==="administrativeProfiles"?adminProfiles:collection==="staffFormWorkflowRequests"?[...records.values()]:collection==="departmentArchives"?archiveRows:[];
   return source.filter(row=>String(row[field]??"")===String(value)).map(row=>({name:"projects/test/databases/(default)/documents/"+collection+"/"+(row.id||row.uid||row.subjectUid),data:collection==="departmentArchives"?Object.fromEntries(Object.entries(row).filter(([key])=>key!=="id")):row}));
  },
  getFirestoreDocumentsByFieldIn:async(_env,collection,field,values)=>{const source=collection==="departmentArchives"?archiveRows:[];return source.filter(row=>values.map(String).includes(String(row[field]??""))).map(row=>({name:"projects/test/databases/(default)/documents/"+collection+"/"+(row.id||row.uid||row.subjectUid),data:Object.fromEntries(Object.entries(row).filter(([key])=>key!=="id"))}));},
  firestoreDocumentToPlain:doc=>doc?.data||null,
  createStaffFormSignatureEnvelope:async({request,actorUid})=>{const value={envelopeId:"TRIAL-ENVELOPE-"+request.id,externalReference:"STAFFFORM-"+request.id,status:"Sent"};envelopes.push({requestId:request.id,actorUid,...value});return value;},
  json:(body,status=200,headers={})=>Response.json(body,{status,headers}),
  corsHeaders:()=>({}),
  fetchFn:async(url,init={})=>{
   const parsed=new URL(url),match=parsed.pathname.match(/documents\/([^/]+)(?:\/([^/]+))?$/);
   assert.ok(match,"Expected Firestore document URL");
   const [,collection,pathId]=match;const id=pathId||decodeURIComponent(parsed.searchParams.get("documentId")||"");
   if((init.method||"GET")==="GET"){
    const row=(collection==="staffFormWorkflowConfigs"?records.get("config:"+id):collection==="staffFormWorkflowRequests"?records.get(id):collection==="staffFormWorkflowAudit"?audit.get(id):collection==="departmentArchives"&&id==="archive-1"?{name:"TRIAL Staff Records",departmentId:"dept-trial",departmentName:"TRIAL Administration",classification:"Internal",archiveType:"Departmental Records",status:"Active"}:null);
    if(!row)return new Response("{}",{status:404});
    return Response.json({fields:Object.fromEntries(Object.entries(row).filter(([k])=>k!=="_updateTime").map(([k,v])=>[k,encode(v)])),updateTime:row._updateTime||"2026-12-19T00:00:00Z"});
   }
   const body=JSON.parse(init.body||"{}"),value=decodeFields(body.fields);
   if(parsed.searchParams.has("documentId")){
    const key=collection==="staffFormWorkflowConfigs"?"config:"+decodeURIComponent(parsed.searchParams.get("documentId")):id;
    const target=collection==="staffFormWorkflowAudit"?audit:records;
    if(target.has(key))return new Response("exists",{status:409});
    value._updateTime="2026-12-19T00:00:00Z";target.set(key,value);return Response.json({});
   }
   const target=collection==="staffFormWorkflowAudit"?audit:records,key=collection==="staffFormWorkflowConfigs"?"config:"+id:id,current=target.get(key);
   if(!current)return new Response("missing",{status:404});
   const expected=parsed.searchParams.get("currentDocument.updateTime");
   if(expected&&expected!==current._updateTime)return new Response("conflict",{status:409});
   value._updateTime="2026-12-19T00:00:01Z";target.set(key,{...current,...value});return Response.json({});
  }
 });
 return {route,records,audit,envelopes,archiveRows,setActor(uid){actorUid=uid;}};
}

const STAFF_WORKFLOW_TYPES=[...new Set(buildExecutableFormCatalog().filter(form=>form.group==="STAFF").map(form=>form.workflowType||form.formKey))];
const FINANCIAL_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION"]);
function validStaffPayload(formType){
 const payload={amount:100,currency:"TZS",period:"December 2026",justification:"TRIAL form-path verification"};
 if(formType==="LEAVE_APPLICATION"||formType==="LEAVE_EXTENSION_REQUEST")Object.assign(payload,{leaveType:"Annual leave",leaveStartDate:"2026-12-28",leaveEndDate:"2026-12-30",workingDays:3,handoverOfficer:"TRIAL Handover Officer"});
 if(["LEAVE_CANCELLATION_REQUEST","LEAVE_EXTENSION_REQUEST","RETURN_FROM_LEAVE_NOTICE"].includes(formType))payload.leaveReference="TRIAL-LEAVE-001";
 if(formType==="RETURN_FROM_LEAVE_NOTICE")payload.returnDate="2026-12-31";
 if(formType==="FUNDS_AVAILABILITY_CONFIRMATION")Object.assign(payload,{programme:"TRIAL Pastoral Livelihoods Activity",supportingReference:"TRIAL-PROGRAMME-001"});
 if(formType==="EMERGENCY_LOAN_REQUEST")Object.assign(payload,{urgencyJustification:"TRIAL urgency",recoveryMonths:24});
 if(["SPECIAL_LOAN_REQUEST","SALARY_ADVANCE_REQUEST"].includes(formType))Object.assign(payload,{urgencyJustification:"TRIAL urgency",recoveryMonths:2,monthlyRecovery:50});
 if(formType==="SPECIAL_LOAN_REQUEST")Object.assign(payload,{loanPurpose:"TRIAL purpose",loanTerms:"TRIAL repayment terms"});
 if(formType==="ALLOWANCE_REQUEST")Object.assign(payload,{allowanceType:"Field",paymentCategory:"TRIAL entitlement"});
 if(formType==="PER_DIEM_REQUEST")Object.assign(payload,{dutyStation:"TRIAL station",travelDates:"2026-12-28 to 2026-12-30"});
 if(["REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM"].includes(formType))Object.assign(payload,{expenseCategory:"TRIAL expense",expenseDate:"2026-12-24",receiptReference:"TRIAL-RECEIPT-001"});
 if(formType==="OTHER_EMPLOYEE_PAYMENT")Object.assign(payload,{paymentCategory:"TRIAL other payment",payee:"TRIAL beneficiary"});
 return payload;
}
const env={FIREBASE_PROJECT_ID:"test"};
async function call(h,uid,path,method="GET",body){
 h.setActor(uid);const requestBody=method==="POST"&&path==="/api/staff-form-workflow/requests"?{archiveId:"archive-1",...(body||{})}:body;const response=await h.route(new Request("https://gateway.test"+path,{method,headers:{"content-type":"application/json","x-irpa-access-session":"test"},...(requestBody?{body:JSON.stringify(requestBody)}:{})}),env,path);
 return {response,data:await response.json()};
}
test("staff may hold initiator and authorizer roles across documents, but cannot authorise their own",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{
  formType,
  stages:[
   {stageName:"Amount and period",assigneeUid:"ed-1",fieldNames:["amount","period"],decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]},
   {stageName:"Recovery details",assigneeUid:"ed-1",fieldNames:["recoveryMonths","monthlyRecovery"],decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}
  ],
  financeAssigneeUid:"finance-1"
 });
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{
  formType,signatureDeclaration:{type:"Internal completion"},
  payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"Test request",recoveryMonths:5,monthlyRecovery:20000}
 });
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.assignedUid,"ed-1");
 result=await call(h,"ed-1","/api/staff-form-workflow/requests","POST",{
  formType,signatureDeclaration:{type:"Internal completion"},
  payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"Test request",recoveryMonths:5,monthlyRecovery:20000}
 });
 assert.equal(result.response.status,403);
 assert.equal(result.data.code,"SELF_APPROVAL_FORBIDDEN");
 result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType:"LEAVE_APPLICATION",stages:[{stageName:"Independent leave approval",assigneeUid:"director-senior",fieldNames:["leaveType","leaveStartDate","leaveEndDate","workingDays","handoverOfficer"],decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:["LEAVE_APPLICATION"]}],financeAssigneeUid:""});
 assert.equal(result.response.status,200);
 result=await call(h,"ed-1","/api/staff-form-workflow/requests","POST",{formType:"LEAVE_APPLICATION",signatureDeclaration:{type:"Internal completion"},payload:{leaveType:"Annual leave",leaveStartDate:"2026-12-28",leaveEndDate:"2026-12-30",workingDays:3,handoverOfficer:"TRIAL Handover Officer",justification:"TRIAL leave application"}});
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.assignedUid,"director-senior");
});

test("configured request moves through independent approval to Finance; requester cannot self-approve",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"Test request",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 assert.equal(result.data.request.assignedUid,"director-senior");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,403);
 // Document verification/review remains available as an optional action, not a prerequisite to authorisation.
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200);assert.equal(result.data.request.status,"FINANCE_PENDING");assert.equal(result.data.request.assignedUid,"finance-1");
 assert.equal(h.envelopes.length,0,"final Gateway signature must wait for Finance completion");
 result=await call(h,"finance-1","/api/staff-form-workflow/requests/"+id+"/finance","POST",{decision:"COMPLETE",transactionReference:"BANK-REF-001"});
 assert.equal(result.response.status,200);assert.equal(result.data.request.status,"SIGNATURE_PENDING");assert.equal(result.data.request.paymentTransactionReference,"BANK-REF-001");
 assert.equal(result.data.request.signatureEnvelopeId,"TRIAL-ENVELOPE-"+id);
 assert.equal(result.data.request.signatureEnvelopeReference,"STAFFFORM-"+id);
 assert.equal(h.envelopes.length,1,"Finance completion must create and link the final Gateway envelope");
 assert.equal(h.audit.size,4);
});

test("non-financial staff application creates its final Gateway envelope only after the last approval",async()=>{
 const h=harness(),formType="LEAVE_CANCELLATION_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Final independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}]});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{leaveReference:"TRIAL-LEAVE-001",justification:"TRIAL cancellation request"}});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 assert.equal(h.envelopes.length,0);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"SIGNATURE_PENDING");
 assert.equal(result.data.request.signatureEnvelopeId,"TRIAL-ENVELOPE-"+id);
 assert.equal(h.envelopes.length,1);
 assert.equal(h.envelopes[0].actorUid,"director-senior");
});

test("ED-originated request retains configured HR and officer stages without automatic substitution",async()=>{
 const h=harness(),formType="EMERGENCY_LOAN_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[
  {stageName:"HR eligibility",assigneeUid:"hr-1",fieldNames:["hrEligibilityStatus","hrEligibilityNotes"],decisionType:"VERIFY",mandatory:true,effectiveFrom:today,formTypes:[formType]},
  {stageName:"ED Office Decision",assigneeUid:"director-junior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}
 ],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"ed-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:250000,currency:"TZS",period:"December 2026",justification:"Urgent request",urgencyJustification:"Emergency",recoveryMonths:5}});
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.assignedUid,"hr-1","the configured HR eligibility stage must remain first");
 assert.deepEqual(result.data.request.routeSnapshot.stages.map(stage=>stage.assigneeUid),["hr-1","director-junior"]);
 assert.equal(result.data.request.routeSnapshot.edOriginIndependentApproval,true);
 assert.notEqual(result.data.request.assignedUid,"director-senior","the Gateway must not auto-select the highest-ranked director");
});


test("all 14 distinct registered staff form workflows require the Gateway declaration",async()=>{
 const h=harness();
 const staffTemplates=buildExecutableFormCatalog().filter(form=>form.group==="STAFF");
 assert.equal(staffTemplates.length,15,"The visible staff catalogue contains 15 templates including the Special Leave alias");
 assert.equal(STAFF_WORKFLOW_TYPES.length,14,"Special Leave is an alias of LEAVE_APPLICATION, not a fifteenth workflow type");
 assert.ok(staffTemplates.some(form=>form.formKey==="SPECIAL_LEAVE_FORM"&&form.workflowType==="LEAVE_APPLICATION"),"Special Leave must retain the existing Staff Leave workflow alias");
 for(const formType of STAFF_WORKFLOW_TYPES){
  const stages=formType==="EMERGENCY_LOAN_REQUEST"?[
   {stageName:"HR eligibility",assigneeUid:"hr-1",fieldNames:["hrEligibilityStatus","hrEligibilityNotes"],decisionType:"VERIFY",mandatory:true,effectiveFrom:today,formTypes:[formType]},
   {stageName:"ED Office Decision",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}
  ]:[{stageName:"TRIAL independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}];
  const config=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages,financeAssigneeUid:FINANCIAL_TYPES.has(formType)?"finance-1":""});
  assert.equal(config.response.status,200,formType+" route configuration: "+JSON.stringify(config.data));
  const payload=validStaffPayload(formType);
  let result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,payload});
  assert.equal(result.response.status,422,formType+" must reject a missing declaration");
  assert.equal(result.data.code,"SIGNATURE_DECLARATION_REQUIRED",formType+" missing declaration reason");
  result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,payload,signatureDeclaration:{type:"Internal completion"}});
  assert.equal(result.response.status,201,formType+" TRIAL submission: "+JSON.stringify(result.data));
  assert.equal(result.data.request.signatureDeclaration.type,"Internal completion");
  assert.equal(result.data.request.externalSignatureDeliveryStatus,"NOT_REQUIRED");
  const externalDeclaration={type:"Requires external signature",externalSignerName:"TRIAL External Signer",externalSignerRole:"TRIAL Partner",externalSignerEmail:"trial.signer@example.invalid"};
  result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,payload,signatureDeclaration:externalDeclaration});
  assert.equal(result.response.status,201,formType+" external-signature TRIAL submission: "+JSON.stringify(result.data));
  assert.deepEqual(result.data.request.signatureDeclaration,externalDeclaration);
  assert.equal(result.data.request.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 }
});

test("staff form declaration is mandatory when delivery flags are OFF",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 const payload={amount:100000,currency:"TZS",period:"December 2026",justification:"Test request",recoveryMonths:5,monthlyRecovery:20000};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,payload});
 assert.equal(result.response.status,422);assert.equal(result.data.code,"SIGNATURE_DECLARATION_REQUIRED");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,payload,signatureDeclaration:{type:"Internal completion"}});
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.signatureDeclaration.type,"Internal completion");
 assert.equal(result.data.request.externalSignatureDeliveryStatus,"NOT_REQUIRED");
});

test("external-signature staff requests cannot be marked completed while delivery/signature is pending",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 const signatureDeclaration={type:"Requires external signature",externalSignerName:"External Reviewer",externalSignerRole:"Project Partner",externalSignerEmail:"reviewer@example.org"};
 const payload={amount:100000,currency:"TZS",period:"December 2026",justification:"Trial request",recoveryMonths:5,monthlyRecovery:20000};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration,payload});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/review","POST",{});
 assert.equal(result.response.status,200);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"FINANCE_PENDING");
 result=await call(h,"finance-1","/api/staff-form-workflow/requests/"+id+"/finance","POST",{decision:"COMPLETE",transactionReference:"TRIAL-BANK-001"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"EXTERNAL_SIGNATURE_PENDING");
 const stored=h.records.get(id);
 assert.equal(stored.status,"FINANCE_PENDING");
 assert.equal(stored.applicationStatus,"APPROVED");
 assert.equal(stored.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 assert.equal(stored.paymentTransactionReference,undefined);
});

test("requester can cancel an undelivered external-signature request; cancellation is audited and terminal",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 const signatureDeclaration={type:"Requires external signature",externalSignerName:"TRIAL External Reviewer",externalSignerRole:"TRIAL Partner",externalSignerEmail:"trial.reviewer@example.invalid"};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration,payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"TRIAL cancellation lifecycle",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/cancel","POST",{reason:"Wrong signer details"});
 assert.equal(result.response.status,403);
 assert.equal(result.data.code,"CANCELLATION_FORBIDDEN");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/cancel","POST",{});
 assert.equal(result.response.status,422);
 assert.equal(result.data.code,"CANCELLATION_REASON_REQUIRED");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/cancel","POST",{reason:"TRIAL requester cancellation"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"CANCELLED");
 assert.equal(result.data.request.applicationStatus,"CANCELLED");
 assert.equal(result.data.request.externalSignatureDeliveryStatus,"CANCELLED");
 assert.equal(result.data.request.assignedUid,null);
 assert.ok(result.data.request.audit.some(event=>event.event==="CANCELLED"&&event.actorUid==="requester-1"));
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/resubmit","POST",{});
 assert.equal(result.response.status,403);
 assert.equal(result.data.code,"RESUBMISSION_FORBIDDEN");
});
test("external-signature cancellation is refused after delivery has started or signature is recorded",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 const declaration={type:"Requires external signature",externalSignerName:"TRIAL Signer",externalSignerRole:"TRIAL Partner",externalSignerEmail:"trial.signer@example.invalid"};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:declaration,payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"TRIAL delivery boundary",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 h.records.set(id,{...h.records.get(id),externalDeliveryDispatchedAt:"2026-12-24T00:00:00Z"});
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/cancel","POST",{reason:"Too late"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"EXTERNAL_DELIVERY_ALREADY_STARTED");
 h.records.set(id,{...h.records.get(id),externalSignatureDeliveryStatus:"SIGNED",externalDeliveryDispatchedAt:null});
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/cancel","POST",{reason:"Already signed"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"EXTERNAL_SIGNATURE_ALREADY_COMPLETED");
});
test("returned external-signature request retains its declaration and validates corrected payload on resubmit",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 const signatureDeclaration={type:"Requires external signature",externalSignerName:"External Reviewer",externalSignerRole:"Project Partner",externalSignerEmail:"reviewer@example.org"};
 const originalPayload={amount:100000,currency:"TZS",period:"December 2026",justification:"Initial request",recoveryMonths:5,monthlyRecovery:20000};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration,payload:originalPayload});
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 const id=result.data.request.id;
 const originalArchiveReference=result.data.request.archiveReference;
 const historicalDeclaration={type:"Requires external signature",externalSignerName:"Historical Signer",externalSignerRole:"Partner",externalSignerEmail:"historical@example.org"};
 h.records.set(id,{...h.records.get(id),signatureDeclaration:historicalDeclaration});
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/review","POST",{});
 assert.equal(result.response.status,200);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"RETURN",reason:"Please correct the justification."});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"RETURNED_TO_REQUESTER");
 const correctedPayload={...originalPayload,period:"January 2027",justification:"Corrected request after return"};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/resubmit","POST",{payload:correctedPayload,archiveId:"unregistered-archive"});
 assert.equal(result.response.status,200);
 assert.deepEqual(result.data.request.signatureDeclaration,historicalDeclaration);
 assert.deepEqual(result.data.request.archiveReference,originalArchiveReference,"resubmission must retain the original archive snapshot and ignore a replacement archive ID");
 assert.equal(result.data.request.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 assert.deepEqual(result.data.request.payload,correctedPayload);
 assert.equal(result.data.request.status,"PENDING_APPROVAL");
 assert.equal(result.data.request.applicationStatus,"SUBMITTED");
 assert.equal(result.data.request.assignedUid,"director-senior");
 assert.ok(result.data.request.audit.some(event=>event.event==="RESUBMITTED"));
});


test("stage-owned fields are deferred from applicant entry and editable only by the current assigned approver",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[
  {stageName:"Department data completion",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType],fieldNames:["period","justification"]},
  {stageName:"Final authorisation",assigneeUid:"director-junior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType],fieldNames:["monthlyRecovery"]}
 ],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100000,currency:"TZS",recoveryMonths:5}});
 assert.equal(result.response.status,201,JSON.stringify(result.data));
 const id=result.data.request.id;
 assert.equal(result.data.request.payload.period,undefined);
 assert.equal(result.data.request.payload.justification,undefined);
 assert.equal(result.data.request.payload.monthlyRecovery,undefined);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{period:"Blocked"}});
 assert.equal(result.response.status,403);
 result=await call(h,"director-junior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{period:"Blocked"}});
 assert.equal(result.response.status,403);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{period:"January 2027",justification:"Updated by the assigned stage"}});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.request.payload.period,"January 2027");
 assert.equal(result.data.request.payload.justification,"Updated by the assigned stage");
 assert.equal(result.data.request.audit.at(-1).event,"STAGE_FIELDS_UPDATED");
 assert.deepEqual(result.data.updatedFields,["period","justification"]);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{monthlyRecovery:20000}});
 assert.equal(result.response.status,403);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"PENDING_APPROVAL");
 assert.equal(result.data.request.assignedUid,"director-junior");
 result=await call(h,"director-junior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"STAGE_FIELDS_REQUIRED");
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{monthlyRecovery:20000}});
 assert.equal(result.response.status,403);
 result=await call(h,"director-junior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{monthlyRecovery:20000}});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.request.payload.monthlyRecovery,20000);
 assert.equal(result.data.request.stageFieldUpdates.at(-1).actorUid,"director-junior");
 result=await call(h,"director-junior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"FINANCE_PENDING");
 assert.equal(result.data.request.assignedUid,"finance-1");
});

test("same active employee may authorise all assigned fields across multiple stages and cannot Finance-process their own request",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 const base={stageName:"Review",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]};
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{...base,fieldNames:["amount","currency"]},{...base,stageName:"Final authorisation",fieldNames:["period","justification"]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.config.stages[1].finalAuthorisingStage,true);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201,JSON.stringify(result.data));
 const id=result.data.request.id;
 assert.equal(result.data.request.assignedUid,"director-senior");
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{amount:100000,currency:"TZS"}});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.request.currentStage,2);
 assert.equal(result.data.request.assignedUid,"director-senior");
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{period:"December 2026",justification:"TRIAL multi-stage authorisation"}});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.request.status,"FINANCE_PENDING");
 assert.equal(result.data.request.assignedUid,"finance-1");
 assert.equal(h.envelopes.length,0,"The test stops before Finance completion or signature creation.");
 result=await call(h,"finance-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"TRIAL Finance self-approval",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,403);
 assert.equal(result.data.code,"SELF_APPROVAL_FORBIDDEN");
});

test("Finance-owned Funds Availability fields cannot be supplied by an applicant",async()=>{
 const h=harness(),formType="FUNDS_AVAILABILITY_CONFIRMATION";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100,currency:"TZS",period:"December 2026",justification:"TRIAL funds confirmation",programme:"Applicant supplied",budgetLine:"BAD",fundingSource:"BAD",availableBalance:100,confirmationBasis:"BAD",availabilityNotes:"BAD"}});
 assert.equal(result.response.status,422);
 assert.equal(result.data.code,"FINANCE_FIELDS_APPLICANT_FORBIDDEN");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100,currency:"TZS",period:"December 2026",justification:"TRIAL funds confirmation",programme:"TRIAL applicant programme",supportingReference:"TRIAL-PROGRAMME-REF"}});
 assert.equal(result.response.status,201,JSON.stringify(result.data));
 assert.equal(result.data.request.payload.programme,"TRIAL applicant programme");
 assert.equal(result.data.request.payload.supportingReference,"TRIAL-PROGRAMME-REF");
});

test("archive selection is mandatory, server-resolved, audited and independent of departmental field assignments",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[
  {stageName:"Professional assessment",assigneeUid:"director-senior",fieldNames:["recoveryMonths"],decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]},
  {stageName:"Final review",assigneeUid:"director-junior",fieldNames:["monthlyRecovery"],decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}
 ],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,archiveId:"",signatureDeclaration:{type:"Internal completion"},payload:validStaffPayload(formType)});
 assert.equal(result.response.status,422);
 assert.equal(result.data.code,"ARCHIVE_SELECTION_REQUIRED");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,archiveId:"unregistered-archive",signatureDeclaration:{type:"Internal completion"},payload:validStaffPayload(formType)});
 assert.equal(result.response.status,422);
 assert.equal(result.data.code,"ARCHIVE_SELECTION_INVALID");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:validStaffPayload(formType)});
 assert.equal(result.response.status,201);
 const request=result.data.request;
 assert.deepEqual(request.archiveReference,{id:"archive-1",name:"TRIAL Staff Records",departmentId:"dept-trial",departmentName:"TRIAL Administration",classification:"Internal",archiveType:"Departmental Records",selectedAt:request.archiveReference.selectedAt});
 assert.deepEqual(request.routeSnapshot.stages.map(stage=>stage.fieldNames),[["recoveryMonths"],["monthlyRecovery"]]);
 assert.equal(request.assignedUid,"director-senior");
 assert.equal(h.audit.size>0,true);
 const submitted=[...h.audit.values()].find(event=>event.event==="SUBMITTED");
 assert.equal(submitted.archiveId,"archive-1");
 assert.equal(submitted.archiveName,"TRIAL Staff Records");
});

test("archive choices include active records beyond the equality-query cap and exclude inactive records",async()=>{
 const h=harness();
 for(let i=2;i<=125;i++)h.archiveRows.push({id:"archive-"+i,name:"TRIAL Archive "+String(i).padStart(3,"0"),departmentId:"dept-trial",departmentName:"TRIAL Administration",classification:"Internal",archiveType:"Departmental Records",status:"Active"});
 h.archiveRows.push({id:"archive-inactive",name:"Inactive Archive",departmentId:"dept-trial",departmentName:"TRIAL Administration",classification:"Internal",archiveType:"Departmental Records",status:"Inactive"});
 const result=await call(h,"requester-1","/api/staff-form-workflow/archives");
 assert.equal(result.response.status,200);
 assert.equal(result.data.archives.length,125);
 assert.ok(result.data.archives.some(item=>item.id==="archive-125"));
 assert.equal(result.data.archives.some(item=>item.id==="archive-inactive"),false);
});

test("archive choices use Firestore document IDs even when the stored archive data has no id field",async()=>{
 const h=harness();
 const result=await call(h,"requester-1","/api/staff-form-workflow/archives");
 assert.equal(result.response.status,200);
 assert.deepEqual(result.data.archives.map(item=>item.id),["archive-1"]);
 assert.equal(result.data.archives[0].name,"TRIAL Staff Records");
});
