import test from "node:test";
import assert from "node:assert/strict";
import {resolveApprovers,assertApproverEligible,APPROVER_RULE_VERSION} from "../src/employeeRegisterApproverResolver.mjs";
const NOW=new Date("2026-12-17T10:00:00Z");
const row=(uid,role,extra={})=>({uid,name:uid,status:"Active",position:role,appointmentStartDate:"2025-01-01",...extra});
function fixture(rows){
 const deps={
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocumentsByField:async(_env,_collection,field,value)=>rows.filter(r=>r[field]===value).map(data=>({data})),
  firestoreDocumentToPlain:doc=>doc.data
 };
 return deps;
}
async function resolve(rows,opts={}){
 const edUid=rows.find(r=>String(r.position||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector")?.uid;
 const defaultDelegations=edUid?rows.filter(r=>String(r.position||"").toLowerCase().includes("director")&&String(r.position||"").toLowerCase()!=="executive director").map(r=>({employeeUid:r.uid,edUid,status:"ACTIVE",portal:"BOTH",docTypes:["*"],appointmentTitle:r.position,effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:true})):[];
 return resolveApprovers({portal:opts.portal||"DOCUMENTS",docType:opts.docType||"PAYMENT_VOUCHER",requesterId:opts.requesterId||"requester",deps:fixture(rows),now:NOW,context:opts.context||{},delegations:opts.delegations??defaultDelegations});
}
test("active director and Executive Director are eligible from Employee Register",async()=>{
 const result=await resolve([row("dir","Director Internal Oversight"),row("ed","Executive Director")]);
 assert.deepEqual(result.map(x=>x.uid),["dir","ed"]);
 assert.ok(result.every(x=>x.ruleVersion===APPROVER_RULE_VERSION));
});
test("inactive employee and Board Secretary-only person are excluded",async()=>{
 const result=await resolve([row("inactive","Director Livestock",{status:"Inactive"}),row("bs","Board Secretary")]);
 assert.deepEqual(result,[]);
});
test("Executive Director who also holds Board Secretary is accepted only on ED appointment",async()=>{
 const result=await resolve([row("ed-bs","Executive Director",{roles:["Executive Director","Board Secretary"]})]);
 assert.equal(result.length,1);assert.equal(result[0].authorityRole,"Executive Director");
});
test("requester cannot self-approve",async()=>{
 const result=await resolve([row("requester","Executive Director")]);
 assert.deepEqual(result,[]);
 await assert.rejects(()=>assertApproverEligible({portal:"DOCUMENTS",docType:"PAYMENT_VOUCHER",requesterId:"requester",approverId:"requester",deps:fixture([row("requester","Executive Director")]),now:NOW}),{code:"APPROVER_NOT_ELIGIBLE"});
});
test("expired delegation is excluded",async()=>{
 const delegation={id:"expired",employeeUid:"delegate",edUid:"ed",status:"APPROVED",portal:"FINANCE",docTypes:["INVOICE"],appointmentTitle:"Acting Finance Director",effectiveFrom:"2026-01-01",effectiveTo:"2026-12-01"};
 const candidates=await resolve([row("ed","Executive Director"),row("delegate","Director Finance & Administration")],{portal:"FINANCE",docType:"INVOICE",delegations:[delegation]});assert.equal(candidates.some(item=>item.uid==="delegate"),false);assert.equal(candidates.some(item=>item.uid==="ed"),true);
});
test("role changes take effect immediately from Employee Register",async()=>{
 const old=await resolve([row("ed","Executive Director"),row("staff","Programme Officer")]);
 const changed=await resolve([row("ed","Executive Director"),row("staff","Director Livestock")]);
 assert.equal(old.some(item=>item.uid==="staff"),false);assert.equal(old.some(item=>item.uid==="ed"),true);assert.equal(changed.some(item=>item.uid==="staff"),true);
});
test("delegation scope restricts Purchase Order approver eligibility",async()=>{
 const delegation={id:"invoice-only",employeeUid:"delegate",edUid:"ed",status:"APPROVED",portal:"PROCUREMENT",docTypes:["INVOICE"],appointmentTitle:"Delegated Officer",effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:false};
 assert.deepEqual(await resolve([row("ed","Executive Director"),row("delegate","Director Human Resources")],{portal:"PROCUREMENT",docType:"PURCHASE_ORDER",delegations:[delegation]}),[]);
 const invoice=await resolve([row("ed","Executive Director"),row("delegate","Director Human Resources")],{portal:"PROCUREMENT",docType:"INVOICE",delegations:[delegation]});
 assert.equal(invoice[0].uid,"delegate");
});
test("SoD blocks procurement initiator from approving payment and same PO approver twice",async()=>{
 const person=row("proc","Director Finance & Administration");
 const finance=await resolve([row("ed","Executive Director"),person],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",context:{procurementInitiatorUid:"proc"}});assert.equal(finance.some(item=>item.uid==="proc"),false);
 const procurement=await resolve([row("ed","Executive Director"),person],{portal:"PROCUREMENT",docType:"PURCHASE_ORDER",context:{poStageApproverUids:["proc"]}});assert.equal(procurement.some(item=>item.uid==="proc"),false);
});
test("Finance also rejects an officer who approved the PO stage",async()=>{
 const finance=await resolve([row("ed","Executive Director"),row("po-approver","Director Internal Oversight")],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",context:{poStageApproverUids:["po-approver"]}});assert.equal(finance.some(item=>item.uid==="po-approver"),false);
});
