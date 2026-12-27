import test from "node:test";
import assert from "node:assert/strict";
import {createFinancialApprovalRouter} from "../src/financialApprovalRoutes.mjs";
const today="2026-01-01",future="2027-12-31";
const employee=(uid,position)=>({uid,status:"Active",fullName:uid,currentAppointment:{title:position,effectiveFrom:today,effectiveTo:future}});
function harness({actor="approver",employees=[],grants=[],record={},path="financeTransactions",collections={}}={}){
 const writes=[],audits=[],queryCalls=[];let adminTokenCalls=0;
 const deps={
  authenticateFirebaseRequest:async()=>({user_id:actor,email:actor+"@irpa.or.tz"}),
  getFirestoreAdminAccessToken:async()=>{adminTokenCalls+=1;return "mock-token";},
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>{queryCalls.push({kind:"equal",collection,field,value});return collection==="employees"?employees.filter(x=>x[field]===value).map(data=>({data})):collection==="approverDelegations"?grants.filter(x=>x[field]===value).map(data=>({data})):((collections[collection]||[]).filter(x=>x[field]===value).map(data=>({data,name:"projects/mock/databases/(default)/documents/"+collection+"/"+data.id})));},
  getFirestoreDocumentsByFieldIn:async(_env,collection,field,values)=>{queryCalls.push({kind:"in",collection,field,values});return (collections[collection]||[]).filter(item=>values.includes(item[field])).map(data=>({data,name:"projects/mock/databases/(default)/documents/"+collection+"/"+data.id}));},
  firestoreDocumentToPlain:x=>x?.data||x,
  getFirestoreDocument:async(_env,p)=>p===path+"/record"?{data:record,updateTime:"record-update"}:p==="procurementRequests/record"?{data:record,updateTime:"record-update"}:null,
  updateFirestoreDocument:async(_env,p,_token,fields)=>{writes.push({path:p,fields});return{}},
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers}),
  corsHeaders:()=>({}),
  fetchFn:async(url,options={})=>{audits.push({url,body:options.body});if(String(url).includes(":beginTransaction"))return{ok:true,json:async()=>({transaction:"mock-tx"})};if(String(url).includes(":batchGet"))return{ok:true,json:async()=>[{found:{fields:{poNumber:{integerValue:"7"}},updateTime:"counter-update"}}]};return{ok:true,json:async()=>({})}}
 };
 return {route:createFinancialApprovalRouter(deps),writes,audits,queryCalls,get adminTokenCalls(){return adminTokenCalls;}};
}
const req=(path,body,method="POST")=>new Request("https://worker.test"+path,{method,headers:{"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
const approverGrant={id:"grant-a",employeeUid:"approver",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future};
test("Finance approval is performed by the Worker resolver and records grant and rule version",async()=>{
 const h=harness({employees:[employee("ed","Executive Director"),employee("approver","Director Finance & Administration")],grants:[approverGrant],record:{status:"Pending Approval",createdByUid:"requester"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.grantId,"grant-a");assert.equal(result.approverUid,"approver");assert.ok(h.writes.some(x=>x.fields.lastApproverRuleVersion?.stringValue));
});
test("Executive Director decisions record the acting ED UID in the Finance audit",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director"),employee("approver","Director Finance & Administration")],grants:[approverGrant],record:{status:"Pending Approval",createdByUid:"requester",initiatorUid:"requester",assignedApproverUid:"approver"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.approverUid,"ed");
 const write=h.writes.find(x=>x.path==="financeTransactions/record");
 assert.equal(write.fields.lastApproverEdUid.stringValue,"ed");
 const audit=JSON.parse(h.audits.find(x=>String(x.url).includes("/documents/audit")).body).fields;
 assert.equal(audit.actorUid.stringValue,"ed");
 assert.equal(audit.approverUid.stringValue,"ed");
 assert.equal(audit.authorityRole.stringValue,"Executive Director");
 assert.equal(audit.delegated.booleanValue,false);
 assert.equal(audit.edUid.stringValue,"ed");
});
test("Finance initiator cannot approve their own record",async()=>{
 const h=harness({actor:"initiator",employees:[employee("ed","Executive Director"),employee("initiator","Director Finance & Administration")],grants:[{...approverGrant,employeeUid:"initiator"}],record:{status:"Pending Approval",createdByUid:"initiator"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 assert.equal(response.status,403);
});
test("Executive Director decides Procurement PO management item despite recorded Finance approver conflict",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director"),employee("approver","Director Internal Oversight")],record:{status:"Pending Authorization",requestedByUid:"requester",financeApproverUid:"ed"}});
 const response=await h.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.approverUid,"ed");assert.equal(result.status,"PO Generation");
});
test("Board Secretary is rejected by Finance management approval resolver",async()=>{
 const h=harness({actor:"board",employees:[employee("board","Board Secretary"),employee("ed","Executive Director")],record:{status:"Pending Approval",createdByUid:"requester"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 assert.equal(response.status,403);
});
test("non-ED Finance approver remains restricted to the assigned officer",async()=>{
 const h=harness({actor:"approver",employees:[employee("ed","Executive Director"),employee("approver","Director Finance & Administration")],grants:[approverGrant],record:{status:"Pending Approval",createdByUid:"requester",assignedApproverUid:"another-officer"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,403);assert.equal(result.code,"ASSIGNED_APPROVER_REQUIRED");
});
test("Procurement PO approver cannot be a recorded Finance approver for the same PO",async()=>{
 const grant={...approverGrant,employeeUid:"approver",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"]};
 const h=harness({employees:[employee("ed","Executive Director"),employee("approver","Director Internal Oversight")],grants:[grant],record:{status:"Pending Authorization",requestedByUid:"requester",financeApproverUid:"approver"}});
 const response=await h.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 assert.equal(response.status,403);
});
test("Procurement PO initiation requires an active ED Initiator grant and uses atomic sequence writes",async()=>{
 const grant={id:"grant-i",employeeUid:"initiator",edUid:"ed",grantType:"INITIATOR",status:"ACTIVE",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:future};
 const h=harness({actor:"initiator",employees:[employee("ed","Executive Director"),employee("initiator","Programme Officer")],grants:[grant],record:{status:"PO Generation",requestedByUid:"requester"}});
 const response=await h.route(req("/api/procurement/po/initiate",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/initiate");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.grantId,"grant-i");assert.match(result.poNumber,/^IRPA-PO-\d{4}-00008$/);assert.ok(h.audits.some(x=>String(x.url).includes(":commit")));
});
test("Worker-provided Procurement approver list is sourced from shared resolver",async()=>{
 const grant={...approverGrant,portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"]};
 const h=harness({employees:[employee("ed","Executive Director"),employee("approver","Director Internal Oversight")],grants:[grant]});
 const response=await h.route(req("/api/procurement/po/approvers",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approvers");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.approvers[0].uid,"approver");
});

test("Procurement PO initiator cannot approve the linked Finance payment",async()=>{
 const h=harness({actor:"approver",employees:[employee("ed","Executive Director"),employee("approver","Director Finance & Administration")],grants:[approverGrant],record:{status:"Pending Approval",sourceModule:"Procurement",poInitiatorUid:"approver",createdByUid:"requester"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 assert.equal(response.status,403);
});
test("legacy Finance and Procurement client approval attempts fail closed at Worker boundary without grants",async()=>{
 const rows=[employee("staff","Programme Officer")];
 const finance=harness({actor:"staff",employees:rows,record:{status:"Pending Approval",createdByUid:"requester"}});
 const financeResponse=await finance.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const procurement=harness({actor:"staff",employees:rows,record:{status:"Pending Authorization",requestedByUid:"requester"}});
 const procurementResponse=await procurement.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 assert.equal(financeResponse.status,403);assert.equal(procurementResponse.status,403);
});


test("Executive Director can decide Finance management items without a delegation",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Pending Approval",createdByUid:"requester"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"INVOICE",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.approverUid,"ed");
});

test("Executive Director can decide Procurement management items despite delegated-stage conflicts",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Pending Authorization",requestedByUid:"requester",financeApproverUid:"ed"}});
 const response=await h.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.approverUid,"ed");
});

test("Finance submit records the initiator and blocks when no ED or active delegate is eligible",async()=>{
 const noApprover=harness({actor:"initiator",employees:[employee("initiator","Finance Officer")],record:{status:"Draft",createdByUid:"initiator",initiatorUid:"initiator"},path:"financeJournalBatches"});
 const blocked=await noApprover.route(req("/api/finance/approval",{collection:"financeJournalBatches",recordId:"record",docType:"FINANCE_JOURNAL",decision:"submit"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const blockedBody=await blocked.json();assert.equal(blocked.status,409);assert.equal(blockedBody.code,"NO_ELIGIBLE_ED_APPROVER");
 const withEd=harness({actor:"initiator",employees:[employee("initiator","Finance Officer"),employee("ed","Executive Director")],record:{status:"Draft",createdByUid:"initiator",initiatorUid:"initiator",reference:"JRN-001"},path:"financeJournalBatches"});
 const submitted=await withEd.route(req("/api/finance/approval",{collection:"financeJournalBatches",recordId:"record",docType:"FINANCE_JOURNAL",decision:"submit"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const body=await submitted.json();assert.equal(submitted.status,200);assert.equal(body.initiatorUid,"initiator");
 assert.ok(withEd.writes.some(x=>x.fields.submittedByUid?.stringValue==="initiator"));
});
test("Finance approval audit captures initiator, approver, ED/delegate status and delegation record",async()=>{
 const h=harness({actor:"approver",employees:[employee("ed","Executive Director"),employee("approver","Finance Officer")],grants:[{...approverGrant,employeeUid:"approver",docTypes:["FINANCE_JOURNAL"]}],record:{status:"Pending Approval",createdByUid:"initiator",initiatorUid:"initiator"},path:"financeJournalBatches"});
 const response=await h.route(req("/api/finance/approval",{collection:"financeJournalBatches",recordId:"record",docType:"FINANCE_JOURNAL",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.initiatorUid,"initiator");
 const audit=JSON.parse(h.audits.find(x=>String(x.url).includes("/documents/audit")).body);
 const fields=audit.fields;assert.equal(fields.initiatorUid.stringValue,"initiator");assert.equal(fields.actorUid.stringValue,"approver");assert.equal(fields.approverUid.stringValue,"approver");assert.equal(fields.authorityRole.stringValue,"ED Delegate");assert.equal(fields.delegated.booleanValue,true);assert.equal(fields.edUid.stringValue,"ed");assert.equal(fields.delegationId.stringValue,"grant-a");
 assert.equal(h.writes.find(x=>x.path==="financeJournalBatches/record").fields.lastApproverEdUid.stringValue,"ed");
});

test("all Finance operation collections use the ED approval submission gate",async()=>{
 const cases=[
  ["financeJournalBatches","FINANCE_JOURNAL"],
  ["financeTransactions","PAYMENT_VOUCHER"],
  ["financeTransactions","EXPENSE_CLAIM"],
  ["donorFunders","DONOR_FUNDER_CHANGE"],
  ["grantReportingObligations","REPORTING_DEADLINE_EXCEPTION"],
  ["financeBudgets","FINANCE_BUDGET"],
  ["financeFunding","FUND_RELEASE"],
  ["financeCommitments","FINANCE_COMMITMENT"],
  ["financeGrants","DONOR_FUNDER_CHANGE"],
  ["financePeriods","ACCOUNTING_CONTROL_CHANGE"],
  ["financeApprovals","PAYMENT_VOUCHER"],
  ["financeReports","DONOR_FINANCIAL_REPORT"],
  ["financeLedgerJournals","ACCOUNTING_CONTROL_CHANGE"],
  ["financeLedgerEntries","ACCOUNTING_CONTROL_CHANGE"],
  ["financeChartOfAccounts","ACCOUNTING_CONTROL_CHANGE"]
 ];
 for(const [collection,docType] of cases){
  const h=harness({actor:"dfa",employees:[employee("ed","Executive Director"),employee("dfa","Director Finance & Administration")],record:{status:"Draft",createdByUid:"dfa",initiatorUid:"dfa",...(collection==="documents"?{documentType:"CASH_RECEIPT"}:{})},path:collection});
  const response=await h.route(req("/api/finance/approval",{collection,recordId:"record",docType,decision:"submit"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
  const body=await response.json();assert.equal(response.status,200,collection+" / "+docType+": "+body.error);
  assert.equal(body.status,"Pending Approval");
  assert.ok(h.writes.some(x=>x.path===collection+"/record"&&x.fields.submittedByUid?.stringValue==="dfa"));
 }
});

test("DFA cannot submit a Finance item whose recorded initiator is a different employee", async () => {
 const h=harness({
  actor:"dfa",
  employees:[employee("ed","Executive Director"),employee("dfa","Director Finance & Administration")],
  record:{status:"Draft",createdByUid:"original-initiator",initiatorUid:"original-initiator"},
  path:"financeJournalBatches"
 });
 const response=await h.route(req("/api/finance/approval",{
  collection:"financeJournalBatches",recordId:"record",docType:"FINANCE_JOURNAL",decision:"submit"
 }),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();
 assert.equal(response.status,403);
 assert.equal(result.code,"FINANCE_INITIATOR_REQUIRED");
 assert.equal(h.writes.some(x=>x.path==="financeJournalBatches/record"&&x.fields.submittedByUid),false);
});
test("Finance approval route rejects Cash Receipt records so they remain on the Document Governance path",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Pending Approval",createdByUid:"initiator",initiatorUid:"initiator",documentType:"CASH_RECEIPT"},path:"documents"});
 const response=await h.route(req("/api/finance/approval",{collection:"documents",recordId:"record",docType:"CASH_RECEIPT",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();
 assert.equal(response.status,400);assert.equal(result.error,"Unsupported Finance approval operation.");assert.equal(h.writes.length,0);
});

test("legacy journal with only submittedByUid retains initiator attribution",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Pending Approval",submittedByUid:"initiator"},path:"financeJournalBatches"});
 const response=await h.route(req("/api/finance/approval",{collection:"financeJournalBatches",recordId:"record",docType:"FINANCE_JOURNAL",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.initiatorUid,"initiator");
});
test("expense claim tasks are classified separately from payment vouchers for delegate scope",async()=>{
 const grant={id:"expense-delegate",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["EXPENSE_CLAIM"],effectiveFrom:today,effectiveTo:future};
 const expense={id:"expense-1",status:"Pending Approval",transactionType:"Expense Claim",createdByUid:"initiator",amount:250};
 const h=harness({actor:"delegate",employees:[employee("ed","Executive Director"),employee("delegate","Finance Officer")],grants:[grant],collections:{financeTransactions:[expense]}});
 const response=await h.route(req("/api/finance/approval/tasks",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval/tasks");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.tasks.length,1);assert.equal(result.tasks[0].docType,"EXPENSE_CLAIM");
});

test("DFA, ED, active delegate, expired/revoked delegate, Board Secretary and unauthorised actors are checked on every Finance approval step",async()=>{
 const cases=[
  ["financeJournalBatches","FINANCE_JOURNAL"],
  ["financeTransactions","PAYMENT_VOUCHER"],
  ["financeTransactions","EXPENSE_CLAIM"],
  ["donorFunders","DONOR_FUNDER_CHANGE"],
  ["grantReportingObligations","REPORTING_DEADLINE_EXCEPTION"],
  ["financeBudgets","FINANCE_BUDGET"],
  ["financeFunding","FUND_RELEASE"],
  ["financeCommitments","FINANCE_COMMITMENT"],
  ["financeGrants","DONOR_FUNDER_CHANGE"],
  ["financePeriods","ACCOUNTING_CONTROL_CHANGE"],
  ["financeApprovals","PAYMENT_VOUCHER"],
  ["financeReports","DONOR_FINANCIAL_REPORT"],
  ["financeLedgerJournals","ACCOUNTING_CONTROL_CHANGE"],
  ["financeLedgerEntries","ACCOUNTING_CONTROL_CHANGE"],
  ["financeChartOfAccounts","ACCOUNTING_CONTROL_CHANGE"],
  ["documents","CASH_RECEIPT"]
 ];
 const employees=[
  employee("ed","Executive Director"),
  employee("initiator","Finance Officer"),
  employee("dfa","Director Finance & Administration"),
  employee("delegate","Finance Officer"),
  employee("expired","Finance Officer"),
  employee("revoked","Finance Officer"),
  employee("board","Board Secretary"),
  employee("unauthorised","Programme Officer")
 ];
 const grants=[
  {id:"active",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:today,effectiveTo:future},
  {id:"expired",employeeUid:"expired",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:today,effectiveTo:"2026-12-01"},
  {id:"revoked",employeeUid:"revoked",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:today,effectiveTo:future,revoked:true}
 ];
 for(const [collection,docType] of cases){
  const record={status:"Pending Approval",createdByUid:"initiator",initiatorUid:"initiator",...(collection==="documents"?{documentType:"CASH_RECEIPT"}:{})};
  if(collection==="documents"){
   for(const actor of ["ed","delegate"]){
    const h=harness({actor,employees,grants,record,path:collection});
    const response=await h.route(req("/api/finance/approval",{collection,recordId:"record",docType,decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
    const result=await response.json();
    assert.equal(response.status,400,"Cash Receipt must be rejected by the Finance route for "+actor);
    assert.equal(result.error,"Unsupported Finance approval operation.");
    assert.equal(h.writes.length,0);
   }
   continue;
  }
  for(const actor of ["ed","delegate"]){
   const h=harness({actor,employees,grants,record,path:collection});
   const response=await h.route(req("/api/finance/approval",{collection,recordId:"record",docType,decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
   assert.equal(response.status,200,collection+"/"+docType+" should allow "+actor);
  }
  for(const actor of ["dfa","expired","revoked","board","unauthorised"]){
   const h=harness({actor,employees,grants,record,path:collection});
   const response=await h.route(req("/api/finance/approval",{collection,recordId:"record",docType,decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
   assert.notEqual(response.status,200,collection+"/"+docType+" must refuse "+actor);
  }
  const selfRecord={...record,initiatorUid:"delegate",createdByUid:"delegate"};
  const self=harness({actor:"delegate",employees,grants,record:selfRecord,path:collection});
  const selfResponse=await self.route(req("/api/finance/approval",{collection,recordId:"record",docType,decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
  assert.notEqual(selfResponse.status,200,collection+"/"+docType+" must block initiator self-approval");
 }
});

test("legacy Finance journal without any trustworthy initiator attribution fails closed",async()=>{
 const h=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Draft",reference:"LEGACY-UNKNOWN"},path:"financeJournalBatches"});
 const response=await h.route(req("/api/finance/approval",{collection:"financeJournalBatches",recordId:"record",docType:"FINANCE_JOURNAL",decision:"submit"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,409);assert.equal(result.code,"FINANCE_INITIATOR_MISSING");
});

test("Purchase Order approval accepts ED or a valid ED delegate and audits the exact authority",async()=>{
 const grant={id:"po-delegation",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:future};
 const edHarness=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Pending Authorization",requestedByUid:"initiator"}});
 const edResponse=await edHarness.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 const edResult=await edResponse.json();assert.equal(edResponse.status,200);assert.equal(edResult.approverUid,"ed");
 const delegateHarness=harness({actor:"delegate",employees:[employee("ed","Executive Director"),employee("delegate","Finance Officer")],grants:[grant],record:{status:"Pending Authorization",requestedByUid:"initiator"}});
 const delegateResponse=await delegateHarness.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 const delegateResult=await delegateResponse.json();assert.equal(delegateResponse.status,200);assert.equal(delegateResult.grantId,"po-delegation");
 const update=delegateHarness.writes.find(x=>x.path==="procurementRequests/record");
 assert.equal(update.fields.poApproverGrantId.stringValue,"po-delegation");
 assert.equal(update.fields.poApproverDelegated.booleanValue,true);
 assert.equal(update.fields.poApproverEdUid.stringValue,"ed");
 const audit=delegateHarness.audits.find(x=>String(x.url).includes("/documents/audit"));
 const fields=JSON.parse(audit.body).fields;
 assert.equal(fields.actorUid.stringValue,"delegate");assert.equal(fields.initiatorUid.stringValue,"initiator");
 assert.equal(fields.approverUid.stringValue,"delegate");assert.equal(fields.authorityRole.stringValue,"ED Delegate");
 assert.equal(fields.delegated.booleanValue,true);assert.equal(fields.edUid.stringValue,"ed");assert.equal(fields.delegationId.stringValue,"po-delegation");
});
test("Purchase Order self-approval, expired/revoked delegates and Board Secretary office-only authority are refused",async()=>{
 const expired={id:"po-expired",employeeUid:"expired",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:"2026-12-01"};
 const revoked={id:"po-revoked",employeeUid:"revoked",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:future,revoked:true};
 const employees=[employee("ed","Executive Director"),employee("expired","Finance Officer"),employee("revoked","Finance Officer"),employee("board","Board Secretary")];
 const self=harness({actor:"ed",employees:[employee("ed","Executive Director")],record:{status:"Pending Authorization",requestedByUid:"ed"}});
 const selfResponse=await self.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 assert.equal(selfResponse.status,403);
 for(const [actor,grant] of [["expired",expired],["revoked",revoked],["board",null]]){
  const h=harness({actor,employees,grants:grant?[grant]:[],record:{status:"Pending Authorization",requestedByUid:"initiator"}});
  const response=await h.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
  assert.equal(response.status,403,"Purchase Order approval must refuse "+actor);
 }
});

test("Finance approval inbox batches status reads and reuses Employee Register snapshots within one Worker invocation",async()=>{
 const pendingOne={id:"finance-task-1",status:"Pending Approval",initiatorUid:"requester-one",createdByUid:"requester-one",amount:100};
 const pendingTwo={id:"finance-task-2",status:"Under Review",initiatorUid:"requester-two",createdByUid:"requester-two",amount:200};
 const h=harness({
  actor:"approver",
  employees:[employee("ed","Executive Director"),employee("approver","Finance Officer")],
  grants:[approverGrant],
  collections:{financeTransactions:[pendingOne,pendingTwo]}
 });
 const response=await h.route(req("/api/finance/approval/tasks",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval/tasks");
 const result=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(result.tasks.map(item=>item.id).sort(),["finance-task-1","finance-task-2"]);
 const registerReads=h.queryCalls.filter(call=>call.kind==="in");
 assert.equal(registerReads.length,16,"one status-IN query per Finance register");
 assert.equal(new Set(registerReads.map(call=>call.collection)).size,16,"each Finance register is queried once");
 assert.ok(registerReads.every(call=>call.field==="status"&&call.values.length===4),"the one query includes all four awaiting statuses");
 const authorityReads=h.queryCalls.filter(call=>call.kind==="equal");
 assert.equal(authorityReads.length,6,"the authenticated authority identity, Employee Register and delegation snapshots are read once per Worker invocation");
 assert.equal(authorityReads.filter(call=>call.collection==="employees").length,4);
 assert.equal(authorityReads.filter(call=>call.collection==="approverDelegations").length,2);
 assert.ok(h.queryCalls.length<=22,"inbox read stays within the Worker subrequest budget");
 assert.equal(h.adminTokenCalls,1,"one Firestore admin token is acquired and reused across all record resolutions");
});


test("ED-originated Finance tasks resolve to DIO even when createdByUid differs from requestedByUid",async()=>{
 const ed=employee("ed","Executive Director");
 const dio=employee("dio","Director of Internal Oversight");
 const record={id:"ed-expense",status:"Pending Approval",transactionType:"Expense Claim",requestedByUid:"ed",createdByUid:"finance-clerk",amount:250};
 const h=harness({actor:"dio",employees:[ed,dio,employee("finance-clerk","Finance Officer")],collections:{financeTransactions:[record]}});
 const response=await h.route(req("/api/finance/approval/tasks",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval/tasks");
 const result=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(result.tasks.map(item=>item.id),["ed-expense"]);
 assert.equal(result.tasks[0].reconciliationRequired,false);
});

test("Finance approval inbox exposes legacy and expired-initiator records to ED and DIO as read-only reconciliation items",async()=>{
 const ed=employee("ed","Executive Director");
 const dio=employee("dio","Director Internal Oversight");
 const missing={id:"missing-initiator",status:"Pending Approval",transactionType:"Expense Claim",amount:100};
 const expired={id:"expired-initiator",status:"Under Review",initiatorUid:"former",reassignmentRequired:true,initiatorEligibilityStatus:"REASSIGNMENT_REQUIRED",transactionType:"Expense Claim",amount:200};
 const h=harness({actor:"dio",employees:[ed,dio],collections:{financeTransactions:[missing,expired]}});
 const response=await h.route(req("/api/finance/approval/tasks",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval/tasks");
 const result=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(result.tasks.map(item=>item.id).sort(),["expired-initiator","missing-initiator"]);
 assert.ok(result.tasks.every(item=>item.reconciliationRequired===true));
 assert.ok(result.tasks.every(item=>String(item.reconciliationReason).length>0));
 assert.equal(h.writes.length,0,"GET must not mutate unsettled request records");
});
