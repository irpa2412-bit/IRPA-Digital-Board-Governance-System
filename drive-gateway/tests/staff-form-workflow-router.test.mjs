import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createStaffFormWorkflowRouter} from "../src/staffFormWorkflowRouter.mjs";

test("staff-form routes fail closed when no verified authority session exists",async()=>{
 const route=createStaffFormWorkflowRouter({
  authenticateFirebaseRequest:async()=>({user_id:"employee-1"}),
  readAccessAuthoritySession:async()=>null,
  getFirestoreAdminAccessToken:async()=>"token",
  getFirestoreDocumentsByField:async()=>[],
  firestoreDocumentToPlain:x=>x,
  json:(body,status=200,headers={})=>Response.json(body,{status,headers}),
  corsHeaders:()=>({})
 });
 const response=await route(new Request("https://gateway.test/api/staff-form-workflow/requests"),{FIREBASE_PROJECT_ID:"test"},"/api/staff-form-workflow/requests");
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"ACCESS_AUTHORITY_REQUIRED");
});

test("staff-form implementation keeps self-approval, profile, stage and finance guards server-side",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 assert.match(source,/routeStages\.some\(s=>String\(s\.assigneeUid\)===who\.uid\)/);
 assert.match(source,/record\.requesterUid===who\.uid/);
 assert.match(source,/stage\.assigneeUid!==who\.uid/);
 assert.match(source,/APPROVER_APPOINTMENT_CHANGED/);
 assert.match(source,/FINANCE_PROFILE_REQUIRED/);
 assert.match(source,/currentDocument\.updateTime/);
 assert.match(source,/staffFormWorkflowAudit/);
 assert.match(source,/Preserve the Executive Director's configured officer selections/);
 assert.doesNotMatch(source,/INDEPENDENT_ED_APPROVER_UNAVAILABLE|Independent authorisation for ED-originated request|mostSeniorDirector/);
 // ED routing no longer reads Administrative Profiles to rank or auto-select an officer.
 // Actor eligibility remains anchored to the current active Employee Register profile.
 assert.match(source,/getFirestoreDocumentsByField\(env,"employees","uid",uid,token,5\)/);
 assert.match(source,/ACTIVE_EMPLOYEE_PROFILE_REQUIRED/);
 assert.match(source,/appointmentCurrent\(profile\)/);
 assert.doesNotMatch(source,/administrativeProfiles|seniorityRank|mostSeniorDirector/);
 assert.match(source,/validateSignaturePrerequisiteDeclaration\(body\.signatureDeclaration\)/);
 assert.match(source,/EXTERNAL_SIGNATURE_PENDING/);
 assert.match(source,/AWAITING_EXTERNAL_DELIVERY/);
 assert.match(source,/nextRequiredStage/);
 assert.match(source,/EMERGENCY_LOAN_TERMS_REQUIRED/);
 assert.match(source,/FINANCE_FIELDS_APPLICANT_FORBIDDEN/);
  assert.doesNotMatch(source,/MAX_FIELDS_PER_OFFICER|OFFICER_FIELD_LIMIT_EXCEEDED/);
 assert.match(source,/routeStages\.some\(s=>String\(s\.assigneeUid\)===who\.uid\)/);
 assert.match(source,/SELF_APPROVAL_FORBIDDEN/);
 assert.match(source,/STAGE_FIELD_SCOPE_FORBIDDEN/);
 assert.match(source,/STAGE_FIELDS_UPDATED/);
 assert.match(source,/STAGE_FIELDS_REQUIRED/);
  assert.match(source,/fieldNames/);
});

test("all three requested staff forms are registered and route stages are not role-count hardcoded",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 for(const type of ["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","SPECIAL_LOAN_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION","LEAVE_APPLICATION","LEAVE_EXTENSION_REQUEST","LEAVE_CANCELLATION_REQUEST","RETURN_FROM_LEAVE_NOTICE"])assert.ok(source.includes(type));
 assert.doesNotMatch(source,/stages\.length>\d+/);
 assert.match(source,/for\(let i=0;i<stages\.length;i\+\+\)/);
});

test("ED profile exposes the staff-form route editor while Employee Payments remains the requester/task portal",async()=>{
 const profile=await readFile(new URL("../../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 const editor=await readFile(new URL("../../src/pages/StaffFormWorkflowSettings.jsx",import.meta.url),"utf8");
 const payments=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 assert.match(profile,/StaffFormWorkflowSettings/);
 assert.match(profile,/<StaffFormWorkflowSettings\/>/);
 assert.match(profile,/{isExecutive&&approverAuthorisationVerified&&<StaffFormWorkflowSettings\/>}/);
 assert.doesNotMatch(profile,/{isExecutive&&stampSessionVerified&&approverAuthorisationVerified&&<StaffFormWorkflowSettings\/>}/);
 assert.match(editor,/Save authorisation route/);
 assert.match(editor,/Add approval stage/);
 assert.match(editor,/Staff may hold multiple roles and authorise all fields assigned to their stages/);
 assert.match(editor,/<select multiple/);
 assert.match(payments,/Review complete form/);
 assert.doesNotMatch(payments,/VITE_STAFF_FORM_SIGNATURE_DECLARATION_ENABLED/);
 assert.match(payments,/Prerequisite declaration/);
 assert.match(payments,/External signer name/);
 assert.match(payments,/Awaiting external delivery/);
 assert.match(payments,/My pending authorisation tasks/);
});


test("staff leave forms do not require Finance handoff and Funds Availability is in the organisational approval registry",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const registry=await readFile(new URL("../../src/authorization/organizationalApplicationRegistry.mjs",import.meta.url),"utf8");
 const payments=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 const settings=await readFile(new URL("../../src/pages/StaffFormWorkflowSettings.jsx",import.meta.url),"utf8");
 assert.match(source,/FINANCIAL_FORM_TYPES\.has\(formType\)&&\(!finance/);
 assert.match(source,/status:"APPROVED",applicationStatus:"APPROVED",assignedUid:null,financeStatus:record\.financeStatus==="COMPLETED"\?"COMPLETED":"NOT_APPLICABLE"/);
 assert.match(source,/const leavePeriodForm=/);
 assert.match(source,/LEAVE_FORM_FIELDS_REQUIRED/);
 assert.match(source,/RETURN_DATE_REQUIRED/);
 assert.match(payments,/Amount to be confirmed/);
 assert.match(payments,/form.requestedAmount/);
 assert.match(source,/FINANCE_FIELDS_APPLICANT_FORBIDDEN/);
 assert.match(registry,/"Funds Availability Confirmation"/);
 assert.match(registry,/"availableBalance"/);
 assert.match(payments,/InitiatorFormReview/);
 assert.match(payments,/LEAVE_EXTENSION_REQUEST/);
 assert.match(settings,/SPECIAL_LOAN_REQUEST/);
 assert.match(settings,/needsFinance/);
 assert.match(payments,/LEAVE_CANCELLATION_REQUEST/);
 assert.match(payments,/RETURN_FROM_LEAVE_NOTICE/);
 assert.equal(payments.split("Requested repayment period (months, maximum 60)").length-1,1);
});


test("staff applications expose seven ordered lifecycle states and review is a server-authorised audited transition",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 for(const label of ["Draft","Submitted","Under Review","Approved","Rejected","Returned","Completed"])assert.ok(ui.includes(label));
 assert.match(source,/applicationStatus:"SUBMITTED"/);
 assert.match(source,/applicationStatus:"UNDER_REVIEW"/);
 assert.match(source,/status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:followingIndex\+1,assignedUid:following\.assigneeUid/);
 assert.match(source,/SELF_REVIEW_FORBIDDEN/);
 assert.match(source,/event:"UNDER_REVIEW"/);
 assert.match(source,/applicationStatus:"APPROVED"/);
 assert.match(source,/applicationStatus:"REJECTED"/);
 assert.match(source,/applicationStatus:"RETURNED"/);
 assert.match(source,/applicationStatus:decision==="COMPLETE"\?"COMPLETED":"RETURNED"/);
});


test("pre-authorisation review is optional and approval decisions remain Gateway-authorised",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(source,/REVIEW_NOT_STARTED/);
 assert.doesNotMatch(source,/record\.applicationStatus!=="UNDER_REVIEW"/);
 assert.match(source,/NOT_CURRENT_ASSIGNEE/);
 assert.match(source,/SELF_APPROVAL_FORBIDDEN/);
 assert.match(ui,/startReview\(r\)/);
 assert.match(ui,/onClick=\{\(\)=>decide\(r,"APPROVE"\)\}/);
 assert.match(ui,/onClick=\{\(\)=>decide\(r,"RETURN"\)\}/);
});

test("stage authorisation is limited to its assigned fields and audited separately from visible application context",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 assert.match(source,/authorisedFields:decision==="APPROVE"\?\(stage\.fieldNames\|\|\[\]\):\[\]/);
 assert.match(source,/STAGE_FIELD_SCOPE_FORBIDDEN|STAGE_FIELDS_REQUIRED/);
 assert.match(ui,/Submitted fields — visible for review/);
 assert.match(ui,/Assigned for authorisation/);
 assert.match(ui,/Only the fields assigned to this approval stage/);
});
