import test from "node:test";
import assert from "node:assert/strict";
import { FINANCE_REGISTER_ROLES, hasFinanceRegisterRole } from "../src/financeRegisterAccess.mjs";

test("every registered Finance role grants Finance register authority",()=>{
 for(const role of FINANCE_REGISTER_ROLES){
  assert.equal(hasFinanceRegisterRole({status:"Active",role}),true,role);
 }
});
test("Finance register authority reads current appointment and structured role-assignment records",()=>{
 assert.equal(hasFinanceRegisterRole({currentAppointment:{title:"Finance Officer",status:"Active"}}),true);
 assert.equal(hasFinanceRegisterRole({roleAssignments:[{role:"Accounts Officer",status:"Active"}]}),true);
 assert.equal(hasFinanceRegisterRole({appointments:[{designation:"Finance Assistant",current:true,status:"Active"}]}),true);
 assert.equal(hasFinanceRegisterRole({roleAssignments:[{role:"Finance Manager",status:"Inactive"}]}),false);
 assert.equal(hasFinanceRegisterRole({appointments:[{title:"Finance Officer",status:"Expired"}]}),false);
 assert.equal(hasFinanceRegisterRole({roles:["Finance Personnel"]}),true);
});
test("non-Finance roles do not receive Finance register authority",()=>{
 for(const role of ["IT Specialist","Programme Officer","Board Member","Internal Oversight Officer"]){
  assert.equal(hasFinanceRegisterRole({status:"Active",role}),false,role);
 }
 assert.equal(hasFinanceRegisterRole({}),false);
});
