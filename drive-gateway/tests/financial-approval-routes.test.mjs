import test from "node:test";
import assert from "node:assert/strict";
import {createFinancialApprovalRouter} from "../src/financialApprovalRoutes.mjs";
const today="2026-01-01",future="2027-12-31";
const employee=(uid,position)=>({uid,status:"Active",fullName:uid,currentAppointment:{title:position,effectiveFrom:today,effectiveTo:future}});
function harness({actor="approver",employees=[],grants=[],record={},path="financeTransactions"}={}){
 const writes=[],audits=[];
 const deps={
  authenticateFirebaseRequest:async()=>({user_id:actor,email:actor+"@irpa.or.tz"}),
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>{const source=collection==="employees"?employees:collection==="approverDelegations"?grants:["financeTransactions","procurementRequests"].includes(collection)?[record]:[];return source.filter(x=>x[field]===value).map(data=>({data}));},
  firestoreDocumentToPlain:x=>x?.data||x,
  getFirestoreDocument:async(_env,p)=>p===path+"/record"?{data:record,updateTime:"record-update"}:p==="procurementRequests/record"?{data:record,updateTime:"record-update"}:null,
  updateFirestoreDocument:async(_env,p,_token,fields)=>{writes.push({path:p,fields});return{}},
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers}),
  corsHeaders:()=>({}),
  fetchFn:async(url,options={})=>{audits.push({url,body:options.body});if(String(url).includes(":beginTransaction"))return{ok:true,json:async()=>({transaction:"mock-tx"})};if(String(url).includes(":batchGet"))return{ok:true,json:async()=>[{found:{fields:{poNumber:{integerValue:"7"}},updateTime:"counter-update"}}]};return{ok:true,json:async()=>({})}}
 };
 return {route:createFinancialApprovalRouter(deps),writes,audits};
}
const req=(path,body,method="POST")=>new Request("https://worker.test"+path,{method,headers:{"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
const approverGrant={id:"grant-a",employeeUid:"approver",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future};
test("Finance approval is performed by the Worker resolver and records grant and rule version",async()=>{
 const h=harness({employees:[employee("ed","Executive Director"),employee("approver","Director Finance & Administration")],grants:[approverGrant],record:{status:"Pending Approval",createdByUid:"requester"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.grantId,"grant-a");assert.equal(result.approverUid,"approver");assert.ok(h.writes.some(x=>x.fields.lastApproverRuleVersion?.stringValue));
});
test("Finance initiator cannot approve their own record",async()=>{
 const h=harness({actor:"initiator",employees:[employee("ed","Executive Director"),employee("initiator","Director Finance & Administration")],grants:[{...approverGrant,employeeUid:"initiator"}],record:{status:"Pending Approval",createdByUid:"initiator"}});
 const response=await h.route(req("/api/finance/approval",{collection:"financeTransactions",recordId:"record",docType:"PAYMENT_VOUCHER",decision:"approve"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval");
 assert.equal(response.status,403);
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
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.approvers[0].uid,"approver");assert.ok(result.approvers.some(item=>item.uid==="ed"),"Executive Director remains available to other requesters");
});

test("Finance and Procurement task inboxes exclude an otherwise eligible requester",async()=>{
 const procurementEmployees=[employee("ed","Executive Director"),employee("initiator","Director Internal Oversight")];
 const procurementGrant={...approverGrant,employeeUid:"initiator",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"]};
 const procurement=harness({actor:"initiator",employees:procurementEmployees,grants:[procurementGrant],record:{status:"Pending Authorization",requestedByUid:"initiator"}});
 const procurementResponse=await procurement.route(req("/api/procurement/po/tasks",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/tasks");
 const procurementResult=await procurementResponse.json();
 assert.equal(procurementResponse.status,200);assert.deepEqual(procurementResult.tasks,[]);
 const financeEmployees=[employee("ed","Executive Director"),employee("initiator","Director Finance & Administration")];
 const financeGrant={...approverGrant,employeeUid:"initiator"};
 const finance=harness({actor:"initiator",employees:financeEmployees,grants:[financeGrant],record:{status:"Pending Approval",createdByUid:"initiator",documentType:"PAYMENT_VOUCHER"}});
 const financeResponse=await finance.route(req("/api/finance/approval/tasks",null,"GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/approval/tasks");
 const financeResult=await financeResponse.json();
 assert.equal(financeResponse.status,200);assert.deepEqual(financeResult.tasks,[]);
});

test("Procurement PO requester cannot self-authorise even with an active approver grant",async()=>{
 const grant={...approverGrant,employeeUid:"initiator",portal:"PROCUREMENT",docTypes:["PURCHASE_ORDER"]};
 const h=harness({actor:"initiator",employees:[employee("ed","Executive Director"),employee("initiator","Director Internal Oversight")],grants:[grant],record:{status:"Pending Authorization",requestedByUid:"initiator"}});
 const response=await h.route(req("/api/procurement/po/approval",{requestId:"record"}),{FIREBASE_PROJECT_ID:"mock"},"/api/procurement/po/approval");
 assert.equal(response.status,403);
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
