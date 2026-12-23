import test from "node:test";
import assert from "node:assert/strict";
import {IRPA_DOCUMENT_GOVERNANCE_TIERS,IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES,documentGovernanceTier} from "../../src/documents/irpaDocumentTypes.mjs";
import {assertCashReceiptIssueAllowed,canAccessOfficialDocumentStamp,createDocumentRequest,employeeCanRequest,selectDocumentAuthoriser,assignDocumentRequest,decideDocumentRequest,recordDocumentReminder,recordDocumentEmergencyAppeal,withdrawAndReassignDocumentRequest,assertDocumentIssueAllowed,markDocumentRequestIssued,documentGovernanceRequiredForIssue,documentAuthoriserRoleAllowed,WITHDRAWAL_DELAY_MS} from "../src/documentGovernance.mjs";
const T=Date.parse("2026-12-01T00:00:00Z");const clock=()=>T;
const requester={uid:"employee-1",role:"Employee"},ed={uid:"ed-1",authorityRole:"Executive Director",active:true,authorised:true,seniorityRank:1},director={uid:"director-2",authorityRole:"Director Livestock",active:true,authorised:true,seniorityRank:2},board={uid:"board-1",authorityRole:"Board Secretary",active:true,authorised:true};
const profile={active:true,documentRequestRights:{PAYMENT_VOUCHER:true,GOODS_SERVICES_RECEIVED_NOTE:true,INVOICE:true,CASH_RECEIPT:true}};
function requested(type="PAYMENT_VOUCHER"){return createDocumentRequest({id:"req-1",type,requester,profile,clock});}
test("single shared tier map classifies every requested type and register",()=>{assert.deepEqual(IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1,["PAYMENT_VOUCHER","PURCHASE_ORDER","EXPENSE_CLAIM_TRAVEL_AUTHORISATION","PETTY_CASH_IMPREST_VOUCHER","PROCUREMENT_REQUEST","PROFILE_STORAGE_DELETION_AUTHORIZATION"]);assert.equal(documentGovernanceTier("CASH_RECEIPT"),"tier2");assert.deepEqual(IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES,["CASH_RECEIPT"]);assert.equal(documentGovernanceTier("DOCUMENT_REGISTER"),"readOnly");assert.equal(documentGovernanceTier("GOODS_SERVICES_RECEIVED_NOTE"),"tier3");});
test("delegated initiators require approved Tier 1 and Tier 2 requests while global enforcement stays OFF",()=>{
 const off={DOCUMENT_GOVERNANCE_ENFORCED:"false"};
 for(const type of ["PAYMENT_VOUCHER","INVOICE"])assert.equal(documentGovernanceRequiredForIssue(off,type,{allowed:true}),true,type+" initiator must require approval");
 assert.equal(documentGovernanceRequiredForIssue(off,"CASH_RECEIPT",{allowed:true}),false,"Cash Receipt never enters the request/approval workflow");
 assert.equal(documentGovernanceRequiredForIssue({DOCUMENT_GOVERNANCE_ENFORCED:"true"},"CASH_RECEIPT",{allowed:false}),false,"Cash Receipt remains direct issue when global governance is ON");
 assert.equal(documentGovernanceRequiredForIssue(off,"GOODS_SERVICES_RECEIVED_NOTE",{allowed:true}),false);
 assert.equal(documentGovernanceRequiredForIssue(off,"INVOICE",{allowed:false}),false);
 assert.equal(documentGovernanceRequiredForIssue({DOCUMENT_GOVERNANCE_ENFORCED:"true"},"INVOICE",{allowed:false}),true);
});
test("per-employee profile rights control request creation; positions do not grant rights",()=>{assert.equal(employeeCanRequest(profile,"PAYMENT_VOUCHER"),true);assert.equal(employeeCanRequest({active:true},"PAYMENT_VOUCHER"),false);assert.throws(()=>createDocumentRequest({id:"x",type:"PAYMENT_VOUCHER",requester,profile:{active:true},clock}),{code:"DOCUMENT_REQUEST_FORBIDDEN"});});
test("Board Secretary cannot request, assign, approve or appeal",()=>{assert.throws(()=>createDocumentRequest({id:"x",type:"PAYMENT_VOUCHER",requester:board,profile:{active:true,documentRequestRights:{PAYMENT_VOUCHER:true}},clock}),{status:403});});
test("ED requester is routed to the most senior available director other than the requester",()=>{const director1={uid:"director-1",authorityRole:"Director Internal Oversight",active:true,authorised:true,seniorityRank:1};const director3={uid:"director-3",authorityRole:"Director Finance",active:true,authorised:true,seniorityRank:3};assert.equal(selectDocumentAuthoriser({requester:{uid:"ed-1",authorityRole:"Executive Director"},candidates:[ed,director3,director1,director]}).uid,"director-1");});
test("unranked available directors remain eligible and deterministic",()=>{const first={uid:"z-director",authorityRole:"Director Internal Oversight",active:true,authorised:true};const second={uid:"a-director",authorityRole:"Director Finance & Administration",active:true,authorised:true};assert.equal(selectDocumentAuthoriser({requester:{uid:"ed-1",authorityRole:"Executive Director"},candidates:[first,second]}).uid,"a-director");});
test("self-approval is blocked and rejection requires a reason",()=>{let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});assert.throws(()=>decideDocumentRequest(r,{actor:requester,decision:"APPROVED",clock}),{code:"DOCUMENT_TASK_FORBIDDEN"});assert.throws(()=>decideDocumentRequest(r,{actor:ed,decision:"REJECTED",clock}),/reason is required/);assert.equal(decideDocumentRequest(r,{actor:ed,decision:"REJECTED",reason:"Insufficient evidence",clock}).status,"REJECTED");});
test("reminder and emergency appeal are separately audited and preserve original assignee",()=>{let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});r=recordDocumentReminder(r,{actor:requester,clock});r=recordDocumentEmergencyAppeal(r,{actor:requester,authority:director,reason:"Urgent statutory deadline",clock});assert.deepEqual(r.audit.slice(-2).map(x=>x.action),["REMINDER_SENT","EMERGENCY_APPEAL"]);assert.equal(r.assigneeUid,"ed-1");assert.equal(r.appeals[0].originalAssigneeUid,"ed-1");});
test("withdrawal is blocked before 14 days and preserves withdrawn assignment on expiry",()=>{let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});assert.throws(()=>withdrawAndReassignDocumentRequest(r,{actor:requester,nextAssignee:director,clock:()=>T+WITHDRAWAL_DELAY_MS-1}),{code:"WITHDRAWAL_TOO_EARLY"});r=withdrawAndReassignDocumentRequest(r,{actor:requester,nextAssignee:director,clock:()=>T+WITHDRAWAL_DELAY_MS});assert.equal(r.assignments[0].status,"WITHDRAWN_NO_RESPONSE");assert.equal(r.assignments[1].assigneeUid,"director-2");});
test("Tier 1/2 require approved request; Tier 3 direct issue; register is forbidden",()=>{assert.throws(()=>assertDocumentIssueAllowed("PAYMENT_VOUCHER",null),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});assert.equal(assertDocumentIssueAllowed("GOODS_SERVICES_RECEIVED_NOTE",null),true);assert.throws(()=>assertDocumentIssueAllowed("DOCUMENT_REGISTER",null),{code:"DOCUMENT_REGISTER_NOT_ISSUABLE"});let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});assert.equal(assertDocumentIssueAllowed("PAYMENT_VOUCHER",r),true);r=markDocumentRequestIssued(r,{actor:ed,documentId:"doc-1",reference:"IRPA-PV-2026-000001",clock});assert.equal(r.status,"ISSUED");});

test("INVOICE is requestable and requires an approved Tier 2 request before issue",()=>{
 assert.equal(employeeCanRequest(profile,"INVOICE"),true);
 assert.throws(()=>assertDocumentIssueAllowed("INVOICE",null),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
 let r=assignDocumentRequest(requested("INVOICE"),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 assert.equal(assertDocumentIssueAllowed("INVOICE",r),true);
});
test("Cash Receipt is direct issue only for the three authorised directors and never requestable",()=>{
  assert.equal(employeeCanRequest(profile,"CASH_RECEIPT"),false);
  assert.throws(()=>createDocumentRequest({id:"cash-1",type:"CASH_RECEIPT",requester,profile,clock}),{code:"DOCUMENT_REQUEST_FORBIDDEN"});
  assert.equal(assertDocumentIssueAllowed("CASH_RECEIPT",null),true);
  const roles=["Executive Director","Director of Internal Oversight","Director Finance & Administration"];
  for(const [index,authorityRole] of roles.entries()){
   const actor={uid:"cash-issuer-"+index,authorityRole,active:true};
   assert.throws(()=>assertCashReceiptIssueAllowed({actor}),{code:"CASH_RECEIPT_DIRECTOR_SIGNATURE_REQUIRED"},authorityRole+" requires its own verified signature");
   assert.equal(assertCashReceiptIssueAllowed({actor,signature:{verified:true,signerUid:actor.uid}}),true,authorityRole+" may issue");
  }
  for(const authorityRole of ["Finance Officer","Board Secretary","Director Livestock"]){
   assert.throws(()=>assertCashReceiptIssueAllowed({actor:{uid:"non-issuer",authorityRole,active:true},signature:{verified:true,signerUid:"non-issuer"}}),{code:"CASH_RECEIPT_DIRECTORATE_REQUIRED"});
  }
});
test("official stamp access is limited to Executive Director and Administrative Secretary, not Board Secretary",()=>{
 assert.equal(canAccessOfficialDocumentStamp({uid:"ed-1",authorityRole:"Executive Director"}),true);
 assert.equal(canAccessOfficialDocumentStamp({uid:"as-1",authorityRole:"Administrative Secretary"}),true);
 assert.equal(canAccessOfficialDocumentStamp(board),false);
 assert.equal(canAccessOfficialDocumentStamp({uid:"dio-1",authorityRole:"Director of Internal Oversight"}),false);
});

test("an authoriser cannot assign a request to themselves",()=>{const record=requested();assert.throws(()=>assignDocumentRequest(record,{actor:{...director,canAssign:true},assignee:director,clock}),{code:"INVALID_DOCUMENT_ASSIGNEE"});});

test("assigned officer retains existing role guard while ED may decide any assigned management request",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 assert.throws(()=>decideDocumentRequest(r,{actor:{uid:"ed-1",authorityRole:"Finance Officer"},decision:"APPROVED",clock}),{code:"DOCUMENT_ASSIGNEE_ROLE_MISMATCH"});
 assert.equal(decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock}).status,"APPROVED");
 const assignedToDirector=assignDocumentRequest(requested(),{actor:requester,assignee:director,clock});
 assert.equal(decideDocumentRequest(assignedToDirector,{actor:ed,decision:"APPROVED",clock}).status,"APPROVED");
 assert.throws(()=>decideDocumentRequest(assignedToDirector,{actor:{uid:"director-3",authorityRole:"Director Livestock"},decision:"APPROVED",clock}),{code:"DOCUMENT_TASK_FORBIDDEN"});
});

test("approval by a user other than the persisted assignee cannot authorise issue",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 assert.equal(assertDocumentIssueAllowed("PAYMENT_VOUCHER",r),true);
 assert.throws(()=>assertDocumentIssueAllowed("PAYMENT_VOUCHER",{...r,assigneeUid:"another-officer"}),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
});

test("Purchase Order issue approval accepts only Procurement Officer, Finance Officer or Director Internal Oversight",()=>{
 const invalid={type:"PURCHASE_ORDER",status:"APPROVED",requesterUid:"employee-1",assigneeUid:"director-2",assigneeRole:"Director Finance & Administration",decisionByUid:"director-2"};
 assert.throws(()=>assertDocumentIssueAllowed("PURCHASE_ORDER",invalid),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
 const valid={...invalid,assigneeUid:"finance-1",assigneeRole:"Finance Officer",decisionByUid:"finance-1"};
 assert.equal(assertDocumentIssueAllowed("PURCHASE_ORDER",valid),true);
});

test("profile storage deletion requests are Tier 1, available to active profile owners and ED-only",()=>{
 const type="PROFILE_STORAGE_DELETION_AUTHORIZATION";
 assert.equal(documentGovernanceTier(type),"tier1");
 assert.equal(employeeCanRequest({active:true},type),true);
 assert.equal(employeeCanRequest({active:false},type),false);
 assert.equal(documentAuthoriserRoleAllowed(type,"Executive Director"),true);
 assert.equal(documentAuthoriserRoleAllowed(type,"Director of Internal Oversight"),false);
 assert.equal(documentAuthoriserRoleAllowed(type,"Director Finance & Administration"),false);
});
