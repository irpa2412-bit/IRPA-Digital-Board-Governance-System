import test from "node:test";
import assert from "node:assert/strict";
import {createStaffFormWorkflowRouter} from "../src/staffFormWorkflowRouter.mjs";
import {buildExecutableFormCatalog} from "../../src/authorization/formExecutionRegistry.mjs";
const now=new Date(),today=now.toISOString().slice(0,10);
const profiles=[
 {uid:"ed-1",fullName:"Executive Director",email:"ed@irpa.test",status:"Active",currentAppointment:{title:"Executive Director",effectiveFrom:"2025-01-01"}},
 {uid:"requester-1",fullName:"Programme Officer",email:"requester@irpa.test",status:"Active",currentAppointment:{title:"Programme Officer",effectiveFrom:"2025-01-01"}},
 {uid:"director-senior",fullName:"Senior Director",email:"dio@irpa.test",status:"Active",currentAppointment:{title:"Director Internal Oversight",effectiveFrom:"2025-01-01"}},
 {uid:"director-junior",fullName:"Junior Director",email:"livestock@irpa.test",status:"Active",currentAppointment:{title:"Director Livestock",effectiveFrom:"2025-01-01"}},
 {uid:"finance-1",fullName:"Finance Officer",email:"finance@irpa.test",status:"Active",currentAppointment:{title:"Finance Officer",effectiveFrom:"2025-01-01"}}
];
const adminProfiles=[{subjectUid:"director-senior",seniorityRank:1},{subjectUid:"director-junior",seniorityRank:2}];
const encode=v=>v===null||v===undefined?{nullValue:null}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}}:{stringValue:String(v)};
const decodeFields=fields=>{const read=v=>{if(v.stringValue!==undefined)return v.stringValue;if(v.booleanValue!==undefined)return v.booleanValue;if(v.integerValue!==undefined)return Number(v.integerValue);if(v.nullValue!==undefined)return null;if(v.arrayValue)return(v.arrayValue.values||[]).map(read);if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,read(x)]));};return Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[k,read(v)]));};
function harness(){
 const records=new Map(),audit=new Map(),notifications=new Map();let actorUid="ed-1";
 const route=createStaffFormWorkflowRouter({
  authenticateFirebaseRequest:async()=>({user_id:actorUid,email:profiles.find(p=>p.uid===actorUid)?.email}),
  readAccessAuthoritySession:async(_env,uid)=>({authorityRole:profiles.find(p=>p.uid===uid)?.currentAppointment?.title}),
  getFirestoreAdminAccessToken:async()=>"test-token",
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>{
   const source=collection==="employees"?profiles:collection==="administrativeProfiles"?adminProfiles:collection==="staffFormWorkflowRequests"?[...records.values()]:[];
   return source.filter(row=>String(row[field]??"")===String(value)).map(row=>({name:"projects/test/databases/(default)/documents/"+collection+"/"+(row.id||row.uid||row.subjectUid),data:row}));
  },
  firestoreDocumentToPlain:doc=>doc?.data||null,
  json:(body,status=200,headers={})=>Response.json(body,{status,headers}),
  corsHeaders:()=>({}),
  createStaffFormSignatureEnvelope:async({record,signers,attempt})=>({
   envelopeId:"ENV-"+record.id.slice(0,12)+"-"+attempt,
   sourceDocumentId:"STAFF-SOURCE-"+record.id.slice(0,12)+"-"+attempt,
   signatureSigners:signers.map((signer,index)=>({...signer,signerId:"S"+(index+1),order:index+1})),
   invitationStatus:"Sent"
  }),
  voidStaffFormSignatureEnvelope:async()=>true,
  verifyCanonicalSignatureEnvelope:async(_env,envelopeId)=>({ok:true,finalHash:"a".repeat(64),envelopeId}),
  issueStaffApplicationDocument:async({requestRecord,envelope,completion,myDocumentsEntry})=>({
   documentId:"IRPA-STAFF-"+requestRecord.id.slice(0,8),
   reference:"IRPA-STAFF-2026-000001",
   fileId:"drive-signed-pdf",
   archiveFolderId:"archive-signed-staff",
   issuanceStatus:"ISSUED",
   envelopeId:envelope.id,
   finalHash:completion.finalHash,
   myDocumentsEntryId:myDocumentsEntry.id
  }),
  sendStaffApplicationIssuedNotification:async()=>({accepted:true,messageId:"trial-notice"}),
  fetchFn:async(url,init={})=>{
   const parsed=new URL(url),match=parsed.pathname.match(/documents\/([^/]+)(?:\/([^/]+))?$/);
   assert.ok(match,"Expected Firestore document URL");
   const [,collection,pathId]=match;const id=pathId||decodeURIComponent(parsed.searchParams.get("documentId")||"");
   if((init.method||"GET")==="GET"){
    const row=(collection==="staffFormWorkflowConfigs"?records.get("config:"+id):collection==="staffFormWorkflowRequests"?records.get(id):collection==="staffFormWorkflowAudit"?audit.get(id):collection==="staffFormCompletionNotifications"?notifications.get(id):null);
    if(!row)return new Response("{}",{status:404});
    return Response.json({fields:Object.fromEntries(Object.entries(row).filter(([k])=>k!=="_updateTime").map(([k,v])=>[k,encode(v)])),updateTime:row._updateTime||"2026-12-19T00:00:00Z"});
   }
   const body=JSON.parse(init.body||"{}"),value=decodeFields(body.fields);
   if(parsed.searchParams.has("documentId")){
    const key=collection==="staffFormWorkflowConfigs"?"config:"+decodeURIComponent(parsed.searchParams.get("documentId")):id;
    const target=collection==="staffFormWorkflowAudit"?audit:collection==="staffFormCompletionNotifications"?notifications:records;
    if(target.has(key))return new Response("exists",{status:409});
    value._updateTime="2026-12-19T00:00:00Z";target.set(key,value);return Response.json({});
   }
   const target=collection==="staffFormWorkflowAudit"?audit:collection==="staffFormCompletionNotifications"?notifications:records,current=target.get(id);
   if(!current)return new Response("missing",{status:404});
   const expected=parsed.searchParams.get("currentDocument.updateTime");
   if(expected&&expected!==current._updateTime)return new Response("conflict",{status:409});
   value._updateTime="2026-12-19T00:00:01Z";target.set(id,{...current,...value});return Response.json({});
  }
 });
 return {route,records,audit,notifications,setActor(uid){actorUid=uid;}};
}

const STAFF_WORKFLOW_TYPES=[...new Set(buildExecutableFormCatalog().filter(form=>form.group==="STAFF").map(form=>form.workflowType||form.formKey))];
const FINANCIAL_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION"]);
function validStaffPayload(formType){
 const payload={amount:100,currency:"TZS",period:"December 2026",justification:"TRIAL form-path verification"};
 if(formType==="LEAVE_APPLICATION"||formType==="LEAVE_EXTENSION_REQUEST")Object.assign(payload,{leaveType:"Annual leave",leaveStartDate:"2026-12-28",leaveEndDate:"2026-12-30",workingDays:3,handoverOfficer:"TRIAL Handover Officer"});
 if(["LEAVE_CANCELLATION_REQUEST","LEAVE_EXTENSION_REQUEST","RETURN_FROM_LEAVE_NOTICE"].includes(formType))payload.leaveReference="TRIAL-LEAVE-001";
 if(formType==="RETURN_FROM_LEAVE_NOTICE")payload.returnDate="2026-12-31";
 if(formType==="FUNDS_AVAILABILITY_CONFIRMATION")Object.assign(payload,{requestedAmount:100});
 if(["EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","SALARY_ADVANCE_REQUEST"].includes(formType))Object.assign(payload,{urgencyJustification:"TRIAL urgency",recoveryMonths:2,monthlyRecovery:50});
 if(formType==="SPECIAL_LOAN_REQUEST")Object.assign(payload,{loanPurpose:"TRIAL purpose",loanTerms:"TRIAL repayment terms"});
 if(formType==="ALLOWANCE_REQUEST")Object.assign(payload,{allowanceType:"Field",paymentCategory:"TRIAL entitlement"});
 if(formType==="PER_DIEM_REQUEST")Object.assign(payload,{dutyStation:"TRIAL station",travelDates:"2026-12-28 to 2026-12-30"});
 if(["REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM"].includes(formType))Object.assign(payload,{expenseCategory:"TRIAL expense",expenseDate:"2026-12-24",receiptReference:"TRIAL-RECEIPT-001"});
 if(formType==="OTHER_EMPLOYEE_PAYMENT")Object.assign(payload,{paymentCategory:"TRIAL other payment",payee:"TRIAL beneficiary"});
 return payload;
}
const env={FIREBASE_PROJECT_ID:"test"};
async function call(h,uid,path,method="GET",body){
 h.setActor(uid);const response=await h.route(new Request("https://gateway.test"+path,{method,headers:{"content-type":"application/json","x-irpa-access-session":"test"},...(body?{body:JSON.stringify(body)}:{})}),env,path);
 return {response,data:await response.json()};
}
test("staff application signs applicant-first, records each authoriser, verifies, issues, files and notifies before Finance",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"TRIAL request",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201,JSON.stringify(result.data));
 const id=result.data.request.id,created=result.data.request;
 assert.equal(created.status,"AWAITING_APPLICANT_SIGNATURE");
 assert.equal(created.assignedUid,null);
 assert.equal(created.signatureSigners.length,2);
 assert.equal(created.signatureSigners[0].kind,"APPLICANT");
 assert.equal(created.signatureSigners[1].uid,"director-senior");
 assert.equal(created.signatureAttempt,1);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,403);
 const applicantSigned={id:"S1",order:1,status:"Signed",email:"requester@irpa.test",profileUid:"requester-1",identityType:"email-link",emailHash:"1".repeat(64),signedAt:"2026-12-24T11:00:00.000Z"};
 const approverPending={id:"S2",order:2,status:"Pending",email:"dio@irpa.test",identityType:"email-link",emailHash:"2".repeat(64)};
 let envelope={id:created.signatureEnvelopeId,externalReference:created.signatureExternalReference,status:"InProgress",signers:[applicantSigned,approverPending]};
 await h.route.onStaffFormSignerProgress({env,envelope});
 let stored=h.records.get(id);
 assert.equal(stored.status,"PENDING_APPROVAL");
 assert.equal(stored.assignedUid,"director-senior");
 assert.equal(stored.signatureProgressCount,1);
 assert.equal(stored.audit.at(-1).event,"APPLICANT_SIGNED");
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"SIGNATURE_REQUIRED");
 const approverSigned={...approverPending,status:"Signed",profileUid:"director-senior",signedAt:"2026-12-24T11:02:00.000Z"};
 envelope={...envelope,status:"Completed",signers:[applicantSigned,approverSigned]};
 await h.route.onStaffFormSignerProgress({env,envelope});
 stored=h.records.get(id);
 assert.equal(stored.status,"SIGNATURES_COMPLETED");
 assert.equal(stored.assignedUid,null);
 assert.equal(stored.signatureProgressCount,2);
 assert.ok(stored.audit.some(event=>event.event==="AUTHORISATION_SIGNED"&&event.assignedOfficerUid==="director-senior"));
 const completion={finalHash:"a".repeat(64),primaryStorageId:"completed-pdf",completedAt:"2026-12-24T11:02:00.000Z",cryptographicEvidenceIds:["e1","e2"],fileName:"signed-staff.pdf"};
 const personalCopies={files:[{kind:"owner-copy",recipientUid:"requester-1",id:"my-docs-entry",path:"My Documents/signed-staff.pdf"}],stored:1,failed:0,pending:0};
 await h.route.onStaffFormEnvelopeCompleted({env,envelope,completion,bytes:new Uint8Array([1,2,3]),personalCopies});
 stored=h.records.get(id);
 assert.equal(stored.status,"FINANCE_PENDING");
 assert.equal(stored.signatureStatus,"SIGNED");
 assert.equal(stored.issuedDocumentReference,"IRPA-STAFF-2026-000001");
 assert.equal(stored.myDocumentsEntryId,"my-docs-entry");
 assert.equal(stored.completionNotificationStatus,"SENT");
 result=await call(h,"finance-1","/api/staff-form-workflow/requests/"+id+"/finance","POST",{decision:"COMPLETE",transactionReference:"TRIAL-BANK-REF-001"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"COMPLETED");
 assert.equal(result.data.request.paymentTransactionReference,"TRIAL-BANK-REF-001");
 assert.ok(h.audit.size>=5);
});
test("ED-originated request routes first to the highest-ranked independent director",async()=>{
 const h=harness(),formType="EMERGENCY_LOAN_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Management review",assigneeUid:"director-junior",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"ed-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:250000,currency:"TZS",period:"December 2026",justification:"Urgent request",urgencyJustification:"Emergency",recoveryMonths:5,monthlyRecovery:50000}});
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.status,"AWAITING_APPLICANT_SIGNATURE");
 assert.equal(result.data.request.assignedUid,null);
 assert.equal(result.data.request.routeSnapshot.edOriginIndependentApproval,true);
 assert.equal(result.data.request.signatureSigners[0].kind,"APPLICANT");
 assert.equal(result.data.request.signatureSigners[1].uid,"director-senior");
 assert.equal(result.data.request.signatureSigners[2].uid,"director-junior");
});


test("all 14 distinct registered staff form workflows require the Gateway declaration",async()=>{
 const h=harness();
 const staffTemplates=buildExecutableFormCatalog().filter(form=>form.group==="STAFF");
 assert.equal(staffTemplates.length,15,"The visible staff catalogue contains 15 templates including the Special Leave alias");
 assert.equal(STAFF_WORKFLOW_TYPES.length,14,"Special Leave is an alias of LEAVE_APPLICATION, not a fifteenth workflow type");
 assert.ok(staffTemplates.some(form=>form.formKey==="SPECIAL_LEAVE_FORM"&&form.workflowType==="LEAVE_APPLICATION"),"Special Leave must retain the existing Staff Leave workflow alias");
 for(const formType of STAFF_WORKFLOW_TYPES){
  const config=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"TRIAL independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:FINANCIAL_TYPES.has(formType)?"finance-1":""});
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

test("external-signature staff requests remain pending and cannot bypass the disabled delivery gate",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 const signatureDeclaration={type:"Requires external signature",externalSignerName:"External Reviewer",externalSignerRole:"Project Partner",externalSignerEmail:"reviewer@example.org"};
 const payload={amount:100000,currency:"TZS",period:"December 2026",justification:"Trial request",recoveryMonths:5,monthlyRecovery:20000};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration,payload});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 assert.equal(result.data.request.status,"PENDING_APPROVAL");
 assert.equal(result.data.request.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 assert.equal(result.data.request.signatureEnvelopeId,undefined);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/review","POST",{});
 assert.equal(result.response.status,200);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"APPROVE"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"SIGNATURE_REQUIRED");
 const stored=h.records.get(id);
 assert.equal(stored.status,"PENDING_APPROVAL");
 assert.equal(stored.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 assert.equal(stored.signatureEnvelopeId,undefined);
 h.records.set(id,{...stored,status:"FINANCE_PENDING",assignedUid:"finance-1"});
 result=await call(h,"finance-1","/api/staff-form-workflow/requests/"+id+"/finance","POST",{decision:"COMPLETE",transactionReference:"TRIAL-BANK-001"});
 assert.equal(result.response.status,409);
 assert.equal(result.data.code,"EXTERNAL_SIGNATURE_PENDING");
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
 const historicalDeclaration={type:"Requires external signature",externalSignerName:"Historical Signer",externalSignerRole:"Partner",externalSignerEmail:"historical@example.org"};
 h.records.set(id,{...h.records.get(id),signatureDeclaration:historicalDeclaration});
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/review","POST",{});
 assert.equal(result.response.status,200);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"RETURN",reason:"Please correct the justification."});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"RETURNED_TO_REQUESTER");
 const correctedPayload={...originalPayload,period:"January 2027",justification:"Corrected request after return"};
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/resubmit","POST",{payload:correctedPayload});
 assert.equal(result.response.status,200);
 assert.deepEqual(result.data.request.signatureDeclaration,historicalDeclaration);
 assert.equal(result.data.request.externalSignatureDeliveryStatus,"AWAITING_EXTERNAL_DELIVERY");
 assert.deepEqual(result.data.request.payload,correctedPayload);
 assert.equal(result.data.request.status,"PENDING_APPROVAL");
 assert.equal(result.data.request.applicationStatus,"SUBMITTED");
 assert.equal(result.data.request.assignedUid,"director-senior");
 assert.ok(result.data.request.audit.some(event=>event.event==="RESUBMITTED"));
});


test("returned internal staff application receives a new applicant-first signature attempt",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Independent approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"Initial request",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201);
 const id=result.data.request.id,firstEnvelope=result.data.request.signatureEnvelopeId;
 const applicantSigned={id:"S1",order:1,status:"Signed",email:"requester@irpa.test",profileUid:"requester-1",identityType:"email-link",emailHash:"1".repeat(64),signedAt:"2026-12-24T10:00:00.000Z"};
 const approverPending={id:"S2",order:2,status:"Pending",email:"dio@irpa.test",identityType:"email-link",emailHash:"2".repeat(64)};
 await h.route.onStaffFormSignerProgress({env,envelope:{id:firstEnvelope,externalReference:result.data.request.signatureExternalReference,signers:[applicantSigned,approverPending]}});
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/decision","POST",{decision:"RETURN",reason:"TRIAL correction required"});
 assert.equal(result.response.status,200);
 assert.equal(result.data.request.status,"RETURNED_TO_REQUESTER");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests/"+id+"/resubmit","POST",{payload:{...result.data.request.payload,period:"January 2027",justification:"Corrected application"}});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.request.status,"AWAITING_APPLICANT_SIGNATURE");
 assert.equal(result.data.request.signatureAttempt,2);
 assert.notEqual(result.data.request.signatureEnvelopeId,firstEnvelope);
 assert.match(result.data.request.signatureExternalReference,/-A2$/);
 assert.equal(result.data.request.signatureSigners[0].kind,"APPLICANT");
});

test("only the current mandatory stage may update its assigned fields and all edits are audited",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[
  {stageName:"Department data completion",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType],fieldNames:["period","justification"]},
  {stageName:"Final authorisation",assigneeUid:"director-junior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType],fieldNames:["monthlyRecovery"]}
 ],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100000,currency:"TZS",period:"December 2026",justification:"Original justification",recoveryMonths:5,monthlyRecovery:20000}});
 assert.equal(result.response.status,201);
 const id=result.data.request.id;
 const applicantSigned={id:"S1",order:1,status:"Signed",email:"requester@irpa.test",profileUid:"requester-1",identityType:"email-link",emailHash:"1".repeat(64),signedAt:"2026-12-24T10:00:00.000Z"};
 const approverPending={id:"S2",order:2,status:"Pending",email:"dio@irpa.test",identityType:"email-link",emailHash:"2".repeat(64)};
 await h.route.onStaffFormSignerProgress({env,envelope:{id:result.data.request.signatureEnvelopeId,externalReference:result.data.request.signatureExternalReference,signers:[applicantSigned,approverPending]}});
 result=await call(h,"director-junior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{period:"Blocked change"}});
 assert.equal(result.response.status,403);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{period:"January 2027",justification:"Updated by owning stage"}});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.request.payload.period,"January 2027");
 assert.equal(result.data.request.payload.justification,"Updated by owning stage");
 assert.equal(result.data.request.audit.at(-1).event,"STAGE_FIELDS_UPDATED");
 assert.deepEqual(result.data.updatedFields,["period","justification"]);
 result=await call(h,"director-senior","/api/staff-form-workflow/requests/"+id+"/fields","POST",{fields:{monthlyRecovery:10000}});
 assert.equal(result.response.status,403);
});

test("same active employee may hold multiple route stages but no more than three assigned fields",async()=>{
 const h=harness(),formType="SALARY_ADVANCE_REQUEST";
 const base={stageName:"Review",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]};
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{...base,fieldNames:["amount","currency"]},{...base,stageName:"Final authorisation",fieldNames:["period"]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200,JSON.stringify(result.data));
 assert.equal(result.data.config.stages[1].finalAuthorisingStage,true);
 result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{...base,fieldNames:["amount","currency"]},{...base,stageName:"Final authorisation",fieldNames:["period","justification"]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,422);
 assert.equal(result.data.code,"OFFICER_FIELD_LIMIT_EXCEEDED");
});

test("Finance-owned Funds Availability fields cannot be supplied by an applicant",async()=>{
 const h=harness(),formType="FUNDS_AVAILABILITY_CONFIRMATION";
 let result=await call(h,"ed-1","/api/staff-form-workflow/config","PUT",{formType,stages:[{stageName:"Approval",assigneeUid:"director-senior",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:today,formTypes:[formType]}],financeAssigneeUid:"finance-1"});
 assert.equal(result.response.status,200);
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100,currency:"TZS",period:"December 2026",justification:"TRIAL funds confirmation",programme:"Applicant supplied",budgetLine:"BAD",fundingSource:"BAD",availableBalance:100,confirmationBasis:"BAD",availabilityNotes:"BAD"}});
 assert.equal(result.response.status,422);
 assert.equal(result.data.code,"FINANCE_FIELDS_APPLICANT_FORBIDDEN");
 result=await call(h,"requester-1","/api/staff-form-workflow/requests","POST",{formType,signatureDeclaration:{type:"Internal completion"},payload:{amount:100,currency:"TZS",period:"December 2026",justification:"TRIAL funds confirmation"}});
 assert.equal(result.response.status,201);
 assert.equal(result.data.request.payload.programme,undefined);
});
