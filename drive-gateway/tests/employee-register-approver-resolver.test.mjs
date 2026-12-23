import test from "node:test";
import assert from "node:assert/strict";
import {resolveApprovers,assertApproverEligible,APPROVER_RULE_VERSION} from "../src/employeeRegisterApproverResolver.mjs";
const NOW=new Date("2026-12-17T10:00:00Z");
const row=(uid,role,extra={})=>({uid,name:uid,status:"Active",position:role,appointmentStartDate:"2025-01-01",assignedRoleEntries:role==="Executive Director"||role==="Board Secretary"?[]:[{assignmentId:"assignment-"+uid,assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE",roleId:role.toLowerCase().replace(/[^a-z0-9]+/g,"-"),roleTitle:role,status:"ACTIVE",effectiveFrom:"2025-01-01",reviewBy:"2027-01-01"}],...extra});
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
test("institutional approver eligibility requires a current matching Secretariat role assignment",async()=>{
  const ed=row("ed","Executive Director");
  const unassigned=row("unassigned","Director Internal Oversight",{assignedRoleEntries:[]});
  const expired=row("expired-assignment","Director Finance & Administration",{assignedRoleEntries:[{assignmentId:"expired",assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE",roleTitle:"Director Finance & Administration",status:"ACTIVE",effectiveFrom:"2025-01-01",reviewBy:"2026-01-01"}]});
  const result=await resolve([ed,unassigned,expired],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",delegations:[]});
  assert.equal(result.some(x=>x.uid==="unassigned"),false);
  assert.equal(result.some(x=>x.uid==="expired-assignment"),false);
  assert.equal(result.some(x=>x.uid==="ed"),true);
 });
 test("a valid ED-issued approval delegation remains independent of Secretariat role assignment",async()=>{
  const ed=row("ed","Executive Director");
  const unassigned=row("unassigned","Finance Officer",{assignedRoleEntries:[]});
  const delegation={id:"grant-1",employeeUid:"unassigned",edUid:"ed",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"};
  const result=await resolve([ed,unassigned],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",delegations:[delegation]});
  const match=result.find(x=>x.uid==="unassigned");
  assert.ok(match,"an active ED-issued scoped delegation remains an independent approval route");
  assert.equal(match.authorityRole,"ED Delegate");
  assert.equal(match.delegationId,"grant-1");
 });
 test("an unassigned DIO appointment blocks delegation fallback for an ED-originated Finance request",async()=>{
  const ed=row("ed","Executive Director");
  const dio=row("dio","Director Internal Oversight",{assignedRoleEntries:[]});
  const delegate=row("delegate","Finance Officer",{assignedRoleEntries:[]});
  const grant={id:"fallback-grant",employeeUid:"delegate",edUid:"ed",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"};
  const result=await resolve([ed,dio,delegate],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",requesterId:"ed",delegations:[grant]});
  assert.deepEqual(result,[]);
 });
 test("ED-originated Finance request requires the Director of Internal Oversight role assignment",async()=>{
  const ed=row("ed","Executive Director");
  const dio=row("dio","Director Internal Oversight",{assignedRoleEntries:[]});
  const result=await resolve([ed,dio],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",requesterId:"ed",delegations:[]});
  assert.deepEqual(result,[]);
 });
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
test("Executive Director remains eligible for every management portal despite approval flags and delegation conflicts",async()=>{
 const ed=row("ed","Executive Director",{documentApprovalAvailable:false,approvalEligible:false});
 const delegate=row("delegate","Director Finance & Administration");
 const delegation={id:"active-delegation",employeeUid:"delegate",edUid:"ed",status:"ACTIVE",portal:"BOTH",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:false};
 for(const [portal,docType,context] of [["DOCUMENTS","PURCHASE_ORDER",{}],["FINANCE","PAYMENT_VOUCHER",{poStageApproverUids:["ed"]}],["PROCUREMENT","PURCHASE_ORDER",{financeApproverUids:["ed"]}]]){
  const result=await resolve([ed,delegate],{portal,docType,context,delegations:[delegation]});
  assert.ok(result.some(item=>item.uid==="ed"),portal+" / "+docType+" must retain ED authority");
 }
});
test("ED self-approval remains prohibited even when ED precedence applies",async()=>{
 const result=await resolve([row("ed","Executive Director",{documentApprovalAvailable:false,approvalEligible:false})],{requesterId:"ed",portal:"FINANCE",docType:"INVOICE"});
 assert.equal(result.some(item=>item.uid==="ed"),false);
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
 assert.deepEqual((await resolve([row("ed","Executive Director"),row("delegate","Director Human Resources")],{portal:"PROCUREMENT",docType:"PURCHASE_ORDER",delegations:[delegation]})).map(item=>item.uid),["ed"]);

 const purchaseOrder=await resolve([row("ed","Executive Director"),row("delegate","Director Human Resources")],{portal:"PROCUREMENT",docType:"PURCHASE_ORDER",delegations:[delegation]});assert.deepEqual(purchaseOrder.map(item=>item.uid),["ed"]);
 const invoice=await resolve([row("ed","Executive Director"),row("delegate","Director Human Resources")],{portal:"PROCUREMENT",docType:"INVOICE",delegations:[delegation]});
 assert.equal(invoice[0].uid,"delegate");
});
test("Finance journal, payment, expense, donor/funder and budget delegates require exact document-type scope", async () => {
  const rows = [row("ed", "Executive Director"), row("delegate", "Director Human Resources")];
  const scopedTypes = ["FINANCE_JOURNAL", "PAYMENT_VOUCHER", "EXPENSE_CLAIM", "DONOR_FUNDER_CHANGE", "FINANCE_BUDGET"];
  for (const docType of scopedTypes) {
    const grant = {
      id: "scope-" + docType.toLowerCase(), employeeUid: "delegate", edUid: "ed",
      grantType: "APPROVER", status: "ACTIVE", portal: "FINANCE", docTypes: [docType],
      appointmentTitle: "Director Human Resources", effectiveFrom: "2025-01-01", effectiveTo: "2027-01-01"
    };
    const exact = await resolve(rows, { portal: "FINANCE", docType, delegations: [grant] });
    assert.ok(exact.some(item => item.uid === "delegate"), docType + " must allow its in-scope ED delegate");
    const wrongScope = await resolve(rows, {
      portal: "FINANCE", docType,
      delegations: [{ ...grant, docTypes: [scopedTypes.find(other => other !== docType)] }]
    });
    assert.equal(wrongScope.some(item => item.uid === "delegate"), false, docType + " must reject an out-of-scope grant");
  }
});

test("Purchase Order eligibility requires a scoped appointment or a valid explicit PO delegation", async () => {
  const rows = [row("ed", "Executive Director"), row("hr", "Director Human Resources"), row("oversight", "Director Internal Oversight")];
  const appointmentScoped = await resolve(rows, { portal: "PROCUREMENT", docType: "PURCHASE_ORDER", delegations: [] });
  assert.equal(appointmentScoped.some(item => item.uid === "hr"), false, "generic director status must not bypass PO appointment scope");
  assert.equal(appointmentScoped.some(item => item.uid === "oversight"), true, "scoped Internal Oversight appointment remains eligible");
  const validGrant = {
    id: "po-hr-delegate", employeeUid: "hr", edUid: "ed", grantType: "APPROVER",
    status: "ACTIVE", portal: "PROCUREMENT", docTypes: ["PURCHASE_ORDER"],
    appointmentTitle: "Director Human Resources", effectiveFrom: "2025-01-01",
    effectiveTo: "2027-01-01", allowPurchaseOrder: true
  };
  const delegated = await resolve(rows, { portal: "PROCUREMENT", docType: "PURCHASE_ORDER", delegations: [validGrant] });
  assert.equal(delegated.some(item => item.uid === "hr" && item.delegated && item.delegationId === "po-hr-delegate"), true);
  const outOfScope = await resolve(rows, {
    portal: "PROCUREMENT", docType: "PURCHASE_ORDER",
    delegations: [{ ...validGrant, docTypes: ["INVOICE"] }]
  });
  assert.equal(outOfScope.some(item => item.uid === "hr"), false, "an invoice-only grant must not authorise a Purchase Order");
});
test("SoD blocks procurement initiator from approving payment and same PO approver twice",async()=>{
 const person=row("proc","Director Finance & Administration");
 const finance=await resolve([row("ed","Executive Director"),person],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",context:{procurementInitiatorUid:"proc"}});assert.equal(finance.some(item=>item.uid==="proc"),false);
 const procurement=await resolve([row("ed","Executive Director"),person],{portal:"PROCUREMENT",docType:"PURCHASE_ORDER",context:{poStageApproverUids:["proc"]}});assert.equal(procurement.some(item=>item.uid==="proc"),false);
});
test("Finance also rejects an officer who approved the PO stage",async()=>{
 const finance=await resolve([row("ed","Executive Director"),row("po-approver","Director Internal Oversight")],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",context:{poStageApproverUids:["po-approver"]}});assert.equal(finance.some(item=>item.uid==="po-approver"),false);
});


test("All Documents wildcard delegation covers every document type across authorised portals",async()=>{
 const rows=[row("ed","Executive Director"),row("delegate","Director Internal Oversight")];
 const delegation={id:"all-documents",employeeUid:"delegate",edUid:"ed",status:"ACTIVE",portal:"BOTH",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01",allowPurchaseOrder:true};
 for(const [portal,docType] of [["DOCUMENTS","PROCUREMENT_REQUEST"],["DOCUMENTS","PURCHASE_ORDER"],["FINANCE","PAYMENT_VOUCHER"],["FINANCE","INVOICE"],["FINANCE","CASH_RECEIPT"],["PROCUREMENT","REQUEST_FOR_QUOTATION"]]){
  const result=await resolve(rows,{portal,docType,delegations:[delegation]});assert.ok(result.some(item=>item.uid==="delegate"),portal+" / "+docType+" should be covered by All Documents");
 }
 const separated=await resolve(rows,{portal:"FINANCE",docType:"PAYMENT_VOUCHER",context:{poStageApproverUids:["delegate"]},delegations:[delegation]});
 assert.equal(separated.some(item=>item.uid==="delegate"),false,"All Documents must not bypass purchase-order/payment separation of duties");
});


test("Executive Director retains additive precedence across management portals and document types",async()=>{
 const ed=row("ed","Executive Director",{documentApprovalAvailable:false,approvalEligible:false});
 for(const [portal,docType] of [["DOCUMENTS","GENERAL"],["DOCUMENTS","PURCHASE_ORDER"],["FINANCE","PAYMENT_VOUCHER"],["FINANCE","INVOICE"],["FINANCE","CASH_RECEIPT"],["PROCUREMENT","PURCHASE_ORDER"]]){
  const result=await resolve([ed],{portal,docType,context:{poStageApproverUids:["ed"],financeApproverUids:["ed"],procurementInitiatorUid:"ed"}});
  assert.ok(result.some(item=>item.uid==="ed"),portal+" / "+docType+" must preserve ED authority despite delegated-stage conflicts and legacy eligibility flags");
 }
});

test("Executive Director self-approval remains prohibited across management portals",async()=>{
 for(const [portal,docType] of [["DOCUMENTS","PURCHASE_ORDER"],["FINANCE","INVOICE"],["PROCUREMENT","PURCHASE_ORDER"]]){
  const result=await resolve([row("ed","Executive Director",{documentApprovalAvailable:false,approvalEligible:false})],{portal,docType,requesterId:"ed"});
  assert.equal(result.some(item=>item.uid==="ed"),false,portal+" / "+docType+" must reject ED self-approval");
 }
});

test("revoked, ended and expired ED delegations are excluded while ED remains eligible",async()=>{
 const rows=[row("ed","Executive Director"),row("delegate","Finance Officer")];
 const base={employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"};
 const revoked={...base,id:"revoked",status:"ACTIVE",revoked:true};
 const ended={...base,id:"ended",status:"ACTIVE",endedAt:"2026-12-01T00:00:00Z"};
 const expired={...base,id:"expired",status:"ACTIVE",effectiveTo:"2026-12-01"};
 const result=await resolve(rows,{portal:"FINANCE",docType:"EXPENSE_CLAIM",delegations:[revoked,ended,expired]});
 assert.equal(result.some(x=>x.uid==="delegate"),false);
 assert.equal(result.some(x=>x.uid==="ed"),true);
});
test("active ED delegate can act for every Finance operation in the wildcard scope but never for self",async()=>{
 const rows=[row("ed","Executive Director"),row("delegate","Finance Officer")];
 const delegation={id:"ed-finance-all",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"};
 for(const docType of ["FINANCE_JOURNAL","PAYMENT_VOUCHER","EXPENSE_CLAIM","DONOR_FUNDER_CHANGE","REPORTING_DEADLINE_EXCEPTION","FINANCE_BUDGET","FUND_RELEASE","ACCOUNTING_CONTROL_CHANGE","CASH_RECEIPT"]){
  const result=await resolve(rows,{portal:"FINANCE",docType,delegations:[delegation]});
  assert.ok(result.some(x=>x.uid==="delegate"),docType+" must resolve the active delegate");
  const self=await resolve(rows,{portal:"FINANCE",docType,requesterId:"delegate",delegations:[delegation]});
  assert.equal(self.some(x=>x.uid==="delegate"),false,docType+" must reject self-approval");
 }
});

test("seven-actor authority matrix applies to every Finance approval document type",async()=>{
 const docTypes=["FINANCE_JOURNAL","PAYMENT_VOUCHER","EXPENSE_CLAIM","DONOR_FUNDER_CHANGE","REPORTING_DEADLINE_EXCEPTION","FINANCE_BUDGET","FUND_RELEASE","ACCOUNTING_CONTROL_CHANGE","CASH_RECEIPT"];
 const rows=[row("ed","Executive Director"),row("dfa","Director Finance & Administration"),row("delegate","Finance Officer"),row("expired","Programme Officer"),row("revoked","Programme Officer"),row("board","Board Secretary"),row("unauthorised","Programme Officer")];
 const grants=[
  {id:"active",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"},
  {id:"expired",employeeUid:"expired",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2026-12-01"},
  {id:"revoked",employeeUid:"revoked",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01",revoked:true}
 ];
 for(const docType of docTypes){
  const candidates=await resolve(rows,{portal:"FINANCE",docType,delegations:grants});
  assert.ok(candidates.some(x=>x.uid==="ed"),docType+": ED must be eligible");
  assert.ok(candidates.some(x=>x.uid==="delegate"&&x.delegated&&x.delegationId==="active"),docType+": active ED delegate must be eligible");
  for(const uid of ["dfa","expired","revoked","board","unauthorised"])
   assert.equal(candidates.some(x=>x.uid===uid),false,docType+": "+uid+" must not approve from office alone or invalid grant");
  const noSelf=await resolve(rows,{portal:"FINANCE",docType,requesterId:"delegate",delegations:grants});
  assert.equal(noSelf.some(x=>x.uid==="delegate"),false,docType+": initiator cannot self-approve");
 }
});

test("ED-originated Finance claims and requests route exclusively to the active Director of Internal Oversight",async()=>{
 const rows=[row("ed","Executive Director"),row("dio","Director Internal Oversight"),row("dfa","Director Finance & Administration"),row("delegate","Finance Officer")];
 const grants=[{id:"dfa-grant",employeeUid:"dfa",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"},{id:"delegate-grant",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"}];
 for(const docType of ["EXPENSE_CLAIM","PAYMENT_VOUCHER","INVOICE","FINANCE_JOURNAL"]){
  const result=await resolve(rows,{portal:"FINANCE",docType,requesterId:"ed",delegations:grants});
  assert.deepEqual(result.map(x=>x.uid),["dio"],docType+" must route ED requests to DIO only while DIO is active");
 }
});
test("ED-originated Finance requests use an active ED-delegated authorizer only when no active DIO appointment exists",async()=>{
 const rows=[row("ed","Executive Director"),row("delegate","Finance Officer"),row("dfa","Director Finance & Administration")];
 const grant={id:"ed-fallback",employeeUid:"delegate",edUid:"ed",grantType:"APPROVER",status:"ACTIVE",portal:"FINANCE",docTypes:["*"],effectiveFrom:"2025-01-01",effectiveTo:"2027-01-01"};
 const result=await resolve(rows,{portal:"FINANCE",docType:"EXPENSE_CLAIM",requesterId:"ed",delegations:[grant]});
 assert.deepEqual(result.map(x=>x.uid),["delegate"]);
});
test("ED-originated Finance requests fail closed when DIO is absent and no valid ED delegate exists",async()=>{
 const result=await resolve([row("ed","Executive Director"),row("dfa","Director Finance & Administration")],{portal:"FINANCE",docType:"PAYMENT_VOUCHER",requesterId:"ed",delegations:[]});
 assert.deepEqual(result,[]);
});
