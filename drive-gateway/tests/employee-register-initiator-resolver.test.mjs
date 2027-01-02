import test from "node:test";
import assert from "node:assert/strict";
import {canInitiate,assertInitiatorEligible,INITIATOR_RULE_VERSION} from "../src/employeeRegisterApproverResolver.mjs";
const now=new Date("2026-12-17T10:00:00Z");
const ED_POSITION={id:"jd-executive-director",positionId:"executive-director",positionUid:"IRPA-PCU-POS-ED-TEST",positionIdentityKey:"PCU_POSITION_UID",uidLifecycle:"PERMANENT",identityPurpose:"ORGANISATION_SYSTEM_OWNER",ownerIdentityDesignation:"EXECUTIVE_DIRECTOR"};
const employee=(uid,title,extra={})=>({uid,status:"Active",currentAppointment:{title,effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",...(title==="Executive Director"?{positionUid:ED_POSITION.positionUid}:{})},...extra});
function deps(rows,grants=[],{edPosition=true}={}){return{
 getFirestoreAdminAccessToken:async()=>"mock",
 getFirestoreDocument:async(_env,path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"&&edPosition?{data:ED_POSITION}:null,
 getFirestoreDocumentsByField:async(_env,collection,field,value)=>collection==="employees"?rows.filter(x=>x[field]===value).map(data=>({data})):collection==="approverDelegations"?grants.filter(x=>x[field]===value).map(data=>({data})):collection==="pcuTenants/irpa/jobDescriptions"&&edPosition?[{data:ED_POSITION}]:[],
 firestoreDocumentToPlain:x=>x.data
};}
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


test("ED initiation requires the permanent PCU system-owner Position UID",async()=>{
 const missing=await canInitiate({portal:"DOCUMENTS",docType:"PAYMENT_VOUCHER",employeeId:"ed",deps:deps([employee("ed","Executive Director")],[],{edPosition:false}),now});
 const mismatched=await canInitiate({portal:"DOCUMENTS",docType:"PAYMENT_VOUCHER",employeeId:"ed",deps:deps([employee("ed","Executive Director",{currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2025-01-01",positionUid:"PCU-WRONG"}})]),now});
 const matched=await canInitiate({portal:"DOCUMENTS",docType:"PAYMENT_VOUCHER",employeeId:"ed",deps:deps([employee("ed","Executive Director")]),now});
 assert.equal(missing.allowed,false);
 assert.equal(mismatched.allowed,false);
 assert.equal(matched.allowed,true);
});


test("ED system-owner initiation resolves through the authoritative Firebase UID link on the PCU Employee Register record",async()=>{
 const ed=employee("PCU-IRPA-ED-0001","Executive Director",{authUid:"firebase-ed"});
 const result=await canInitiate({portal:"DOCUMENTS",docType:"PAYMENT_VOUCHER",employeeId:"firebase-ed",deps:deps([ed]),now});
 assert.equal(result.allowed,true);
 assert.equal(result.employeeUid,"PCU-IRPA-ED-0001");
 assert.equal(result.grantId,null);
});
