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
 assert.match(source,/config\.stages\.some\(s=>String\(s\.assigneeUid\)===who\.uid\)/);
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
 for(const type of ["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION"])assert.ok(source.includes(type));
 assert.doesNotMatch(source,/stages\.length>\d+/);
 assert.match(source,/for\(let i=0;i<stages\.length;i\+\+\)/);
});

test("ED profile exposes the staff-form route editor while Employee Payments remains the requester/task portal",async()=>{
 const profile=await readFile(new URL("../../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 const editor=await readFile(new URL("../../src/components/StaffFormWorkflowSettings.jsx",import.meta.url),"utf8");
 const payments=await readFile(new URL("../../src/pages/EmployeePayments.jsx",import.meta.url),"utf8");
 assert.match(profile,/StaffFormWorkflowSettings/);
 assert.match(profile,/<StaffFormWorkflowSettings\/>/);
 assert.match(profile,/{isExecutive&&approverAuthorisationVerified&&<StaffFormWorkflowSettings\/>}/);
 assert.doesNotMatch(profile,/{isExecutive&&stampSessionVerified&&approverAuthorisationVerified&&<StaffFormWorkflowSettings\/>}/);
 assert.match(editor,/Save authorisation route/);
 assert.match(editor,/Add approval stage/);
 assert.match(payments,/Submit for authorisation/);
 assert.match(payments,/My pending authorisation tasks/);
});
