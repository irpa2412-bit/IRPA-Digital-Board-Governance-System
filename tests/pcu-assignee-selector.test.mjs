import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {matchStaffByRegistrationNumber,resolveStaffUidByRegistrationNumber,staffRegistrationDisplay} from "../src/governance/pcuStaffIdentity.mjs";

const source=readFileSync("src/pages/PortalsControlUnit.jsx","utf8");
const governance=readFileSync("src/pages/PcuGovernanceConsole.jsx","utf8");
const capture=readFileSync("src/pages/PcuStaffUidCapture.jsx","utf8");

test("PCU organisation-node assignees are selected by label, not manually entered IDs",()=>{
  assert.match(source,/assigneeType==="ORG_NODE"\?<label>Organisation node <select/);
  assert.match(source,/\(org\.nodes\|\|\[\]\)\.filter\(n=>n\.active!==false&&n\.status!=="REMOVED"\)\.map/);
  assert.doesNotMatch(source,/Assignee UID or node ID <input/);
});

test("PCU named assignees are limited to active records with a linked UID",()=>{
  assert.match(source,/typeof x\.uid==="string"&&x\.uid\.trim\(\)/);
  assert.match(source,/isActiveIdentity\(x\)/);
  assert.match(source,/where\("status","==","Active"\)/);
  assert.match(source,/where\("employmentStatus","==","Active"\)/);
  assert.doesNotMatch(source,/getDocs\(collection\(db,"members"\)\)/);
  assert.doesNotMatch(source,/getDocs\(collection\(db,"employees"\)\)/);
  assert.match(source,/x\.firebaseAuthDisabled!==true/);
  assert.match(source,/<PcuStaffUidCapture label="Duty assignee"/);
  assert.match(source,/assigneeRegistrationNumber/);
  assert.match(capture,/resolveStaffUidByRegistrationNumber/);
  assert.match(capture,/UID captured:/);
});

test("PCU assignment validates the selected node or identity against loaded records",()=>{
  assert.match(source,/!org\.nodes\.some\(x=>x\.id===assigneeId&&x\.active!==false&&x\.status!=="REMOVED"\)/);
  assert.match(source,/!staff\.some\(x=>x\.uid===assigneeId\)/);
  assert.match(source,/permissionsActivated:false/);
});

test("all PCU UID assignment fields resolve from staff admission or registration numbers",()=>{
  assert.equal((governance.match(/<PcuStaffUidCapture /g)||[]).length,6);
  for(const label of ["Delegator","Delegate","Level 1 escalation actor","Level 2 escalation actor","Review actor","Final approver"])
    assert.ok(governance.includes('label="'+label+'"'),"missing registration-number capture for "+label);
  assert.doesNotMatch(governance,/Delegator UID<input|Delegate UID<input|actor UID<input|approver UID<input/);
  assert.match(source,/staff=\{staff\}/);
});

test("staff number lookup captures the unique active UID-linked register identity",()=>{
  const people=[
    {uid:"uid-employee-1",name:"Asha Mollel",employeeNumber:"IRPA-EMP-00011",status:"Active"},
    {uid:"uid-member-1",name:"Kileo Mollel",memberNumber:"IRPA-MEM-00012",registrationStatus:"Activated"},
    {uid:"uid-inactive",name:"Inactive",employeeNumber:"IRPA-EMP-00013",status:"Inactive"}
  ];
  assert.equal(resolveStaffUidByRegistrationNumber(people,"irpa-emp-00011").uid,"uid-employee-1");
  assert.equal(resolveStaffUidByRegistrationNumber(people," IRPA-MEM-00012 ").uid,"uid-member-1");
  assert.equal(resolveStaffUidByRegistrationNumber(people,"IRPA-EMP-00013"),null);
  assert.equal(matchStaffByRegistrationNumber(people,"IRPA-EMP-00013").length,0);
  assert.equal(staffRegistrationDisplay(people[0]),"IRPA-EMP-00011");
  const duplicate=[...people,{uid:"uid-another",name:"Another employee",employeeNumber:"IRPA-EMP-00011",status:"Active"}];
  assert.equal(resolveStaffUidByRegistrationNumber(duplicate,"IRPA-EMP-00011"),null);
  assert.equal(matchStaffByRegistrationNumber(duplicate,"IRPA-EMP-00011").length,2);
});

test("PCU staff identity merge retains both employee and member numbers for a shared UID",()=>{
  assert.match(source,/employeeNumber:person\.employeeNumber\|\|person\.staffNumber/);
  assert.match(source,/memberNumber:person\.memberNumber\|\|person\.membershipNumber/);
  assert.match(source,/recordKind:existing\.recordKind&&existing\.recordKind!==person\.recordKind\?"Employee \/ Member"/);
});
