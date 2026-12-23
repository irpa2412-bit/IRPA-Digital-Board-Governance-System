import test from "node:test";
import assert from "node:assert/strict";
import {canInitiate,assertInitiatorEligible,INITIATOR_RULE_VERSION} from "../src/employeeRegisterApproverResolver.mjs";
const now=new Date("2026-12-17T10:00:00Z");
const employee=(uid,title,extra={})=>({uid,status:"Active",currentAppointment:{title,effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"},assignedRoleEntries:title==="Executive Director"||title==="Board Secretary"?[]:[{assignmentId:"assignment-"+uid,assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE",roleId:title.toLowerCase().replace(/[^a-z0-9]+/g,"-"),roleTitle:title,status:"ACTIVE",effectiveFrom:"2025-01-01",reviewBy:"2027-01-01"}],...extra});
function deps(rows,grants=[]){return{
 getFirestoreAdminAccessToken:async()=>"mock",
 getFirestoreDocumentsByField:async(_env,collection,field,value)=>collection==="employees"?rows.filter(x=>x[field]===value).map(data=>({data})):collection==="approverDelegations"?grants.filter(x=>x[field]===value).map(data=>({data})):[],
 firestoreDocumentToPlain:x=>x.data
};}
test("non-ED initiator grant requires a matching active Secretariat role assignment",async()=>{
  const staff=employee("staff","Programme Officer",{assignedRoleEntries:[]});
  const grant={id:"g1",employeeUid:"staff",grantType:"INITIATOR",status:"ACTIVE",portal:"DOCUMENTS",docTypes:["GENERAL"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"};
  const result=await canInitiate({portal:"DOCUMENTS",docType:"GENERAL",employeeId:"staff",deps:deps([staff],[grant]),now});
  assert.equal(result.allowed,false);
  assert.equal(result.reason,"CURRENT_ROLE_ASSIGNMENT_REQUIRED");
 });
test("ordinary active employee with current appointment can initiate with active ED grant",async()=>{
 const rows=[employee("ordinary","Programme Officer")],grants=[{id:"g1",employeeUid:"ordinary",grantType:"INITIATOR",status:"ACTIVE",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"}];
 const result=await canInitiate({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"ordinary",deps:deps(rows,grants),now});
 assert.equal(result.allowed,true);assert.equal(result.grantId,"g1");assert.equal(result.ruleVersion,INITIATOR_RULE_VERSION);
});
test("ED may initiate through the current Executive Director appointment without a grant",async()=>{
 const result=await canInitiate({portal:"DOCUMENTS",docType:"PAYMENT_VOUCHER",employeeId:"ed",deps:deps([employee("ed","Executive Director")]),now});
 assert.equal(result.allowed,true);assert.equal(result.grantId,null);
});
test("Board Secretary-only and inactive employees are denied initiation",async()=>{
 const bs=await canInitiate({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"bs",deps:deps([employee("bs","Board Secretary")]),now});
 const inactive=await canInitiate({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"inactive",deps:deps([employee("inactive","Programme Officer",{status:"Inactive"})]),now});
 assert.equal(bs.allowed,false);assert.equal(inactive.allowed,false);
});
test("expired and revoked initiator grants are ignored",async()=>{
 for(const grant of [
  {id:"expired",employeeUid:"staff",grantType:"INITIATOR",status:"ACTIVE",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:"2025-01-01",effectiveTo:"2025-02-01"},
  {id:"revoked",employeeUid:"staff",grantType:"INITIATOR",status:"REVOKED",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"}
 ]){
  const result=await canInitiate({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"staff",deps:deps([employee("staff","Programme Officer")],[grant]),now});
  assert.equal(result.allowed,false);
 }
});
test("role change invalidates initiation immediately",async()=>{
 const grant={id:"g",employeeUid:"staff",grantType:"INITIATOR",status:"ACTIVE",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"};
 const before=await canInitiate({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"staff",deps:deps([employee("staff","Programme Officer")],[grant]),now});
 const after=await canInitiate({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"staff",deps:deps([employee("staff","Board Secretary")],[grant]),now});
 assert.equal(before.allowed,true);assert.equal(after.allowed,false);
});
test("assertInitiatorEligible refuses missing or invalid grants",async()=>{
 await assert.rejects(()=>assertInitiatorEligible({portal:"FINANCE",docType:"PAYMENT_VOUCHER",employeeId:"staff",deps:deps([employee("staff","Programme Officer")]),now}),{code:"ACTIVE_INITIATOR_GRANT_REQUIRED"});
});
