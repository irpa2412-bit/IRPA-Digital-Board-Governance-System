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
 assert.match(source,/INDEPENDENT_ED_APPROVER_UNAVAILABLE/);
 assert.match(source,/Independent authorisation for ED-originated request/);
 assert.match(source,/administrativeProfiles/);
 assert.match(source,/mostSeniorDirector/);
 assert.match(source,/nextRequiredStage/);
 assert.match(source,/EMERGENCY_LOAN_TERMS_REQUIRED/);
 assert.match(source,/FUNDS_CONFIRMATION_FIELDS_REQUIRED/);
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
 assert.match(payments,/Review complete form/);
 assert.match(payments,/My pending authorisation tasks/);
});


test("staff leave forms do not require Finance handoff and Funds Availability is in the organisational approval registry",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const registry=await readFile(new URL("../../src/authorization/organizationalApplicationRegistry.mjs",import.meta.url),"utf8");
 const payments=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 const settings=await readFile(new URL("../../src/pages/StaffFormWorkflowSettings.jsx",import.meta.url),"utf8");
 assert.match(source,/FINANCIAL_FORM_TYPES\.has\(formType\)&&\(!finance/);
 assert.match(source,/status:"APPROVED",applicationStatus:"APPROVED",assignedUid:null,financeStatus:"NOT_APPLICABLE"/);
 assert.match(source,/const leavePeriodForm=/);
 assert.match(source,/LEAVE_FORM_FIELDS_REQUIRED/);
 assert.match(source,/RETURN_DATE_REQUIRED/);
 assert.match(payments,/Amount to be confirmed/);
 assert.match(payments,/form.requestedAmount/);
 assert.match(source,/FUNDS_CONFIRMATION_FIELDS_REQUIRED/);
 assert.match(registry,/"Funds Availability Confirmation"/);
 assert.match(registry,/"availableBalance"/);
 assert.match(payments,/InitiatorFormReview/);
 assert.match(payments,/LEAVE_EXTENSION_REQUEST/);
 assert.match(settings,/SPECIAL_LOAN_REQUEST/);
 assert.match(settings,/needsFinance/);
 assert.match(payments,/LEAVE_CANCELLATION_REQUEST/);
 assert.match(payments,/RETURN_FROM_LEAVE_NOTICE/);
 assert.equal(payments.split("label>Repayment period (months)").length-1,1);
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


test("approver decisions require the explicit audited Under Review transition",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 assert.match(source,/REVIEW_NOT_STARTED/);
 assert.match(source,/record\.applicationStatus!=="UNDER_REVIEW"/);
 assert.match(ui,/startReview\(r\)/);
 assert.match(ui,/applicationStatus!=="UNDER_REVIEW"/);
});


test("loan requests reserve outstanding-loan declaration to Finance and require an audited Finance declaration before completion",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 for(const type of ["SALARY_ADVANCE_REQUEST","SPECIAL_LOAN_REQUEST","EMERGENCY_LOAN_REQUEST"])assert.ok(source.includes(type));
 assert.match(source,/FINANCE_DECLARATION_RESERVED/);
 assert.match(source,/LOAN_OUTSTANDING_DECLARATION_REQUIRED/);
 assert.match(source,/declaredByUid:who\.uid/);
 assert.match(source,/declaredByAppointment:currentTitle\(who\.profile\)/);
 assert.match(source,/loanOutstandingDeclaration/);
 assert.match(ui,/FINANCE DECLARATION/);
 assert.match(ui,/NO_OUTSTANDING/);
 assert.match(ui,/OUTSTANDING/);
});

test("all organisational documents route to Authorization and Approval Portal while staff forms route to Staff Assigned Portal",async()=>{
 const registry=await readFile(new URL("../../src/documents/irpaDocumentTypes.mjs",import.meta.url),"utf8");
 assert.match(registry,/AUTHORIZATION_APPROVAL_PORTAL="Authorization and Approval Portal"/);
 assert.match(registry,/STAFF_ASSIGNED_PORTAL="Staff Assigned Portal"/);
 assert.match(registry,/documentDestinationPortalFor\(type\)\{return IRPA_DOCUMENT_TYPES\[type\]\?AUTHORIZATION_APPROVAL_PORTAL:null;\}/);
 assert.match(registry,/staffFormDestinationPortalFor\(formType\)/);
});


test("organisational document issuance is mounted in Authorization and Approval Portal; Documents Portal remains the register/archive surface",async()=>{
 const auth=await readFile(new URL("../../src/pages/AuthorizationApprovals.jsx",import.meta.url),"utf8");
 const docs=await readFile(new URL("../../src/pages/DocumentLifecycleModule.jsx",import.meta.url),"utf8");
 const workspace=await readFile(new URL("../../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 assert.match(auth,/IrpaDocumentIssueWorkspace portal="Authorization and Approval Portal"/);
 assert.match(auth,/organisational-document-issuance/);
 assert.match(docs,/IrpaDocumentIssueWorkspace portal="Documents Portal"/);
 assert.match(workspace,/documentDestinationPortalFor\(key\)===portal/);
});


test("loan forms insert a mandatory Finance declaration stage before authorisation and expose the recorded declaration",async()=>{
 const source=await readFile(new URL("../src/staffFormWorkflowRouter.mjs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 assert.match(source,/if\(LOAN_FORM_TYPES\.has\(formType\)\)\{/);
 assert.match(source,/stageName:"Finance outstanding-loan declaration"/);
 assert.match(source,/LOAN_FINANCE_PROFILE_UNAVAILABLE/);
 assert.match(source,/stage\.assigneeUid===record\.routeSnapshot\?\.financeAssigneeUid/);
 assert.match(source,/decisionType:"VERIFY"/);
 assert.match(source,/LOAN_OUTSTANDING_DECLARATION_REQUIRED/);
 assert.match(source,/loanOutstandingDeclarationRequired:LOAN_FORM_TYPES\.has\(formType\)/);
 assert.match(source,/LOAN_OUTSTANDING_DECLARATION_PENDING/);
 assert.match(ui,/FINANCE DECLARATION/);
 assert.match(ui,/Finance loan declaration:/);
});
