import test from "node:test";
import assert from "node:assert/strict";
import {
  createDocumentRequest, assignDocumentRequest, decideDocumentRequest,
  returnDocumentRequest, resubmitReturnedDocumentRequest, selectDocumentAuthoriser
} from "../src/documentGovernance.mjs";

const clock=()=>Date.parse("2026-12-16T08:00:00.000Z");
const requester={uid:"employee-1",authorityRole:"Finance Officer"};
const ed={uid:"ed-1",authorityRole:"Executive Director",active:true,canAssign:true,authorised:true};
function requested(type="PAYMENT_VOUCHER"){
  return createDocumentRequest({id:"request-1",type,requester,profile:{active:true,documentRequestRights:{[type]:true}},details:{amount:250000,currency:"TZS"},clock});
}

test("Tier 1 request is created with an append-only REQUESTED audit event",()=>{
 const record=requested();
 assert.equal(record.tier,"tier1");
 assert.equal(record.status,"REQUESTED");
 assert.equal(record.audit.length,1);
 assert.equal(record.audit[0].action,"REQUESTED");
});

test("Executive Director can take a request and approve it, but requester cannot self-assign",()=>{
 const record=requested();
 assert.throws(()=>assignDocumentRequest(record,{actor:requester,assignee:requester,clock}),/requester or an unauthorised user/);
 const assigned=assignDocumentRequest(record,{actor:ed,assignee:ed,clock});
 assert.equal(assigned.status,"ASSIGNED");
 assert.equal(assigned.assigneeUid,"ed-1");
 const approved=decideDocumentRequest(assigned,{actor:ed,decision:"APPROVED",clock});
 assert.equal(approved.status,"APPROVED");
 assert.equal(approved.decisionByUid,"ed-1");
 assert.equal(approved.audit.at(-1).action,"APPROVED");
});

test("self-approval is rejected even if an assignment is present",()=>{
 const record=requested();
 const forged={...record,status:"ASSIGNED",assigneeUid:requester.uid,assignments:[{assigneeUid:requester.uid}]};
 assert.throws(()=>decideDocumentRequest(forged,{actor:requester,decision:"APPROVED",clock}),error=>error.code==="DOCUMENT_SELF_AUTHORISATION");
});

test("rejection requires a reason and records the reason in the audit trail",()=>{
 const assigned=assignDocumentRequest(requested(),{actor:ed,assignee:ed,clock});
 assert.throws(()=>decideDocumentRequest(assigned,{actor:ed,decision:"REJECTED",clock}),error=>error.code==="DOCUMENT_DECISION_REASON_REQUIRED");
 const rejected=decideDocumentRequest(assigned,{actor:ed,decision:"REJECTED",reason:"Insufficient supporting information",clock});
 assert.equal(rejected.status,"REJECTED");
 assert.equal(rejected.decisionReason,"Insufficient supporting information");
 assert.equal(rejected.audit.at(-1).action,"REJECTED");
});

test("return requires a reason and permits requester resubmission with a new audit event",()=>{
 const assigned=assignDocumentRequest(requested(),{actor:ed,assignee:ed,clock});
 assert.throws(()=>returnDocumentRequest(assigned,{actor:ed,reason:" ",clock}),error=>error.code==="DOCUMENT_RETURN_REASON_REQUIRED");
 const returned=returnDocumentRequest(assigned,{actor:ed,reason:"Attach the supplier quotation",clock});
 assert.equal(returned.status,"RETURNED");
 assert.equal(returned.assigneeUid,null);
 const resubmitted=resubmitReturnedDocumentRequest(returned,{actor:requester,details:{amount:250000,currency:"TZS",quotation:"attached"},clock});
 assert.equal(resubmitted.status,"REQUESTED");
 assert.equal(resubmitted.details.quotation,"attached");
 assert.equal(resubmitted.audit.at(-1).action,"RESUBMITTED");
});

test("ED requests select the most senior active available director other than the requester",()=>{
 const selected=selectDocumentAuthoriser({requester:{uid:"ed-1",authorityRole:"Executive Director"},candidates:[
  {uid:"director-2",authorityRole:"Director Human Resources",active:true,authorised:true,seniorityRank:2},
  {uid:"dio-1",authorityRole:"Director Internal Oversight",active:true,authorised:true,seniorityRank:1},
  {uid:"ed-1",authorityRole:"Executive Director",active:true,authorised:true,seniorityRank:0}
 ]});
 assert.equal(selected.uid,"dio-1");
});
test("ED request routing excludes inactive, unavailable and unranked directors",()=>{
 const selected=selectDocumentAuthoriser({requester:{uid:"ed-1",authorityRole:"Executive Director"},candidates:[
  {uid:"inactive",authorityRole:"Director Livestock",active:false,authorised:true,seniorityRank:1},
  {uid:"unavailable",authorityRole:"Director HR",active:true,availableForDocumentApproval:false,authorised:true,seniorityRank:2},
  {uid:"unranked",authorityRole:"Director Finance & Administration",active:true,authorised:true},
  {uid:"board",authorityRole:"Board Secretary",active:true,authorised:true,seniorityRank:1}
 ]});
 assert.equal(selected,null);
});
