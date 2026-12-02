import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=path=>readFile(new URL(path,import.meta.url),"utf8");

test("administrative personnel workspace is additive and separate from existing workspaces",async()=>{
 const app=await read("../src/App.jsx");
 const page=await read("../src/pages/AdministrativeProfiles.jsx");
 assert.match(app,/AdministrativeProfiles from".\/pages\/AdministrativeProfiles"/);
 assert.match(app,/active==="Administrative Profiles & Archives"&&<AdministrativeProfiles/);
 assert.match(page,/doc\(db,"administrativeProfiles",id\)/);
 assert.match(page,/readError\?\.code!=="permission-denied"/);
 assert.match(page,/collection\(db,"administrativeProfileDocuments"\)/);
 assert.doesNotMatch(page,/updateDoc\(doc\(db,"employees"/);
 assert.doesNotMatch(page,/updateDoc\(doc\(db,"members"/);
 assert.match(page,/Profile owners cannot access their own administrative profile or archive/);
 assert.match(page,/institutional register must contain a verified UID or email/);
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
 assert.match(worker,/recordType==="EMPLOYEE"\?"HR Google Drive Archive":"Board Members Archive"/);
 assert.match(worker,/verifyPersonnelArchiveFolder/);
 assert.match(worker,/AUTHORIZED_DRIVE_EMAIL/);
 assert.match(worker,/archiveRootName,"root"/);
 assert.match(worker,/custodian:recordType==="EMPLOYEE"\?"HR Records Custodian":"Board Secretary"/);
 assert.match(worker,/profileOwnerSharing:false/);
 assert.match(worker,/purpose\s*===\s*"IRPA Personnel Archive"/);
 assert.match(worker,/Profile owners cannot administer their own administrative profile or archive/);
});

test("Firestore rules deny profile owners and enforce separate HR and Board Secretary authority",async()=>{
 for(const path of ["../firestore.rules","../firestore.staging.rules"]){
  const rules=await read(path);
  assert.match(rules,/function administrativeProfileOwnerBlocked/);
  assert.match(rules,/Director Human Resources","HR Manager","HR Officer/);
  assert.match(rules,/Board Secretary","Secretary to the Board/);
  assert.match(rules,/match \/administrativeProfiles\//);
  assert.match(rules,/match \/administrativeProfileDocuments\//);
  assert.match(rules,/allow update,delete:if false/);
 }
});
