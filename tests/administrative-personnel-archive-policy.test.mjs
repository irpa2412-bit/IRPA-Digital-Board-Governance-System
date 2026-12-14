import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {authorityHasCapability} from "../drive-gateway/src/authorityRegistry.mjs";

const read=path=>readFile(new URL(path,import.meta.url),"utf8");

test("administrative personnel workspace is additive and separate from existing workspaces",async()=>{
 const app=await read("../src/App.jsx");
 const page=await read("../src/pages/AdministrativeProfiles.jsx");
 assert.match(app,/AdministrativeProfiles from".\/pages\/AdministrativeProfiles"/);
 assert.match(app,/active==="Administrative Profiles & Archives"&&<AdministrativeProfiles/);
 assert.match(page,/doc\(db,"administrativeProfiles",id\)/);
 assert.doesNotMatch(page,/getDocs\(query\(collection\(db,"administrativeProfiles"/);
 assert.match(page,/collection\(db,"administrativeProfileDocuments"\)/);
 assert.doesNotMatch(page,/updateDoc\(doc\(db,"employees"/);
 assert.doesNotMatch(page,/updateDoc\(doc\(db,"members"/);
 assert.match(page,/Profile owners cannot access their own administrative profile or archive/);
});

test("administrative profiles capture required identity, contact and institutional particulars",async()=>{
 const page=await read("../src/pages/AdministrativeProfiles.jsx");
 for(const field of ["particulars","physicalAddress","emailAddress","registrationNumber","titleOccupation","institutionalDesignation","department","unit","appointmentDate","tenureStart","tenureEnd"])assert.ok(page.includes(field),field);
 assert.match(page,/Employment number/);
 assert.match(page,/Board registration number/);
});

test("employee and Board Member archive folders are restricted and assigned to their custodians",async()=>{
 const worker=await read("../drive-gateway/src/index.js");
 assert.match(worker,/\/api\/personnel-archive\/provision/);
 assert.match(worker,/HR Google Drive Archive/);
 assert.match(worker,/const capability=type==="EMPLOYEE"\?"employee-records-admin":"board-records-admin";/);
 assert.match(worker,/if\(!authority\|\|!authorityHasCapability\(authority\.authorityRole,capability\)\)/);
 assert.match(worker,/profileOwnerSharing:false/);
 assert.match(worker,/purpose\s*===\s*"IRPA Personnel Archive"/);
 assert.match(worker,/Profile owners cannot administer their own administrative profile or archive/);
});

test("Firestore rules deny profile owners and enforce separate HR and Board Secretary authority",async()=>{
 for(const path of ["../firestore.rules","../firestore.staging.rules"]){
  const rules=await read(path);
  assert.match(rules,/function administrativeProfileOwnerBlocked/);
  assert.match(rules,/Director of Finance and Administration","Director Finance and Administration","DFA/);
  assert.match(rules,/Board Secretary","Secretary to the Board/);
  assert.match(rules,/match \/administrativeProfiles\//);
  assert.match(rules,/match \/administrativeProfileDocuments\//);
  assert.match(rules,/allow update,delete:if false/);
 }
});

test("employee and Board Member archive custodians come from separate verified authority capabilities",async()=>{
 const worker=await read("../drive-gateway/src/index.js");
 assert.equal(authorityHasCapability("Director Finance & Administration","employee-records-admin"),true);
 assert.equal(authorityHasCapability("Board Secretary","board-records-admin"),true);
 assert.match(worker,/return\{allowed:true,uid,adminToken,target,authorityRole:authority\.authorityRole\}/);
 assert.match(worker,/const custodian=authz\.authorityRole;/);
});


test("administrative profiles and personnel archives require the registered Firebase UID, never a Firestore document ID",async()=>{
 const page=await read("../src/pages/AdministrativeProfiles.jsx");
 const worker=await read("../drive-gateway/src/index.js");
 assert.match(page,/const subjectUid=clean\(record\.uid\)/);
 assert.doesNotMatch(page,/clean\(record\.uid\|\|record\.id\)/);
 assert.match(page,/no verified Firebase Authentication UID/);
 assert.match(page,/Registered Firebase UID:/);
 assert.match(worker,/const targetUid=String\(target\.uid\|\|""\)\.trim\(\)/);
 assert.match(worker,/register does not yet contain a verified Firebase Authentication UID/);
 assert.match(worker,/register document IDs are not identity UIDs/);
});

test("employee payroll and payment trace preserve the employee register UID",async()=>{
 const payments=await read("../src/pages/EmployeePayments.jsx");
 const finance=await read("../src/pages/FinancePortfolio.jsx");
 assert.match(payments,/employeeUid:registeredUid/);
 assert.match(payments,/registeredUid!==authenticatedUid/);
 assert.match(finance,/employeeUid:r\.employeeUid\|\|null/);
 assert.match(finance,/employeeEmail:r\.employeeEmail\|\|null/);
 assert.match(finance,/Payroll and staff payments cannot be posted until the originating employee register UID is verified/);
});


test("legacy administrative profile UID reconciliation is exact and refuses a conflicting UID",async()=>{
 const page=await read("../src/pages/AdministrativeProfiles.jsx");
 assert.match(page,/storedUid!==subjectUid&&storedUid!==clean\(record\.id\)/);
 assert.match(page,/uidReconciliationSource:type===\"BOARD_MEMBER\"\?\"members\":\"employees\"/);
 assert.match(page,/Automatic correction is blocked pending identity-conflict review/);
});



test("invitation activation binds the same authenticated UID to the authoritative Member and Employee registers",async()=>{
 const workflow=await read("../src/firebase/invitationWorkflow.js");
 assert.match(workflow,/updateRecord\(COLLECTIONS\.members, member\.id, \{uid/);
 assert.match(workflow,/updateRecord\(COLLECTIONS\.employees, employee\.id, \{\s*uid/);
});


test("administrator register workspace automatically reconciles existing UIDs for Members and Employees",async()=>{
 const employees=await read("../src/pages/Employees.jsx");
 assert.match(employees,/if\(await isCurrentAdministrator\(\)\)await syncUids\(\)/);
 assert.match(employees,/Automatic registered UID reconciliation failed/);
});
