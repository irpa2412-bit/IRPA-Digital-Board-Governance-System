import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createApproverAuthorisationRouter} from "../src/approverAuthorisationRoutes.mjs";
import {resolveApprovers,canInitiate,assertInitiatorEligible,assertApproverEligible,APPROVER_RULE_VERSION} from "../src/employeeRegisterApproverResolver.mjs";
const today=new Date().toISOString().slice(0,10);
const future=new Date(Date.now()+86400000*30).toISOString().slice(0,10);
const past="2025-01-01";
const employee=(uid,position,extra={})=>({uid,fullName:uid,status:"Active",currentAppointment:{title:position,effectiveFrom:today,effectiveTo:future},...extra});
const ed=employee("ed-1","Executive Director",{roles:["Executive Director","Board Secretary"]});
const director=employee("dir-1","Director Finance & Administration");
const inactive=employee("inactive","Director Livestock",{status:"Inactive"});
const bs=employee("bs-only","Board Secretary");
const ordinary=employee("ordinary","Programme Officer");
function makeHarness({actor=ed,sessionRole="Executive Director",staff=[ed,director,inactive,bs,ordinary]}={}){
 const employees=structuredClone(staff),records=new Map(),audits=new Map(),writes=[];
 const doc=(collection,id,data)=>({name:"projects/mock/databases/(default)/documents/"+collection+"/"+id,data:{...data,id}});
 const query=async(_env,collection,field,value)=>[...(collection==="employees"?employees:collection==="approverDelegations"?records.values():audits.values())].filter(x=>x[field]===value).map(x=>doc(collection,x.id||x.uid,x));
 const deps={
  authenticateFirebaseRequest:async()=>({user_id:actor.uid}),
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocumentsByField:query,
  firestoreDocumentToPlain:x=>x.data,
  readAccessAuthoritySession:async()=>({uid:actor.uid,authorityRole:sessionRole}),
  json:(body,status=200)=>new Response(JSON.stringify(body),{status}),
  corsHeaders:()=>({}),
  fetchFn:async(url,options)=>{
   writes.push({url,method:options.method,body:JSON.parse(options.body)});
   const match=url.match(/documents\/(approverDelegations|approverDelegationAudit)(?:\?documentId=([^&]+)|\/([^/?]+))/);
   if(match){const collection=match[1],id=decodeURIComponent(match[2]||match[3]||"");const fields=options.body?decodeFields(JSON.parse(options.body).fields):{};const target=collection==="approverDelegations"?records:audits;target.set(id,{...fields,id});}
   return {ok:true};
  }
 };
 return {route:createApproverAuthorisationRouter(deps),records,audits,writes,staff:employees};
}
function decodeFields(fields){const out={};for(const[k,v]of Object.entries(fields||{})){if(v.stringValue!==undefined)out[k]=v.stringValue;else if(v.booleanValue!==undefined)out[k]=v.booleanValue;else if(v.integerValue!==undefined)out[k]=Number(v.integerValue);else if(v.arrayValue)out[k]=(v.arrayValue.values||[]).map(x=>x.stringValue);else if(v.mapValue)out[k]=decodeFields(v.mapValue.fields);}return out;}
const request=(method,body=null)=>new Request("https://worker.test/api/admin-profile/approver-authorisations",{method,headers:{"content-type":"application/json","x-irpa-access-session":"session"},...(body?{body:JSON.stringify(body)}:{})});
async function json(response){return response.json();}
test("ED sees the section data and picker is Worker-provided; non-ED read/write are refused",async()=>{
 const h=makeHarness();const result=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.equal(result.ok,true);assert.deepEqual(result.employees.map(x=>x.uid),["dir-1"]);assert.ok(result.ruleVersion===APPROVER_RULE_VERSION);
 const denied=makeHarness({actor:director,sessionRole:"Director Finance & Administration"});
 assert.equal((await denied.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations")).status,403);
 assert.equal((await denied.route(request("POST",{employeeUid:"dir-1",portal:"FINANCE",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations")).status,403);
 const secretarySpoof=makeHarness({actor:bs,sessionRole:"Executive Director"});
 assert.equal((await secretarySpoof.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations")).status,403);
});
test("Board Secretary-only and inactive employees never appear in the roller",async()=>{
 const h=makeHarness();const data=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.deepEqual(data.employees.map(x=>x.uid),["dir-1"]);
});
test("grant writes dated scoped delegation and immutable audit with ED and approver IDs",async()=>{
 const h=makeHarness();const result=await json(await h.route(request("POST",{employeeUid:"dir-1",portal:"DOCUMENTS",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.equal(result.ok,true);assert.equal(result.record.employeeUid,"dir-1");assert.equal(h.audits.size,1);
 const audit=[...h.audits.values()][0];assert.equal(audit.edUid,"ed-1");assert.equal(audit.approverUid,"dir-1");assert.equal(audit.ruleVersion,APPROVER_RULE_VERSION);
});
test("expired delegation is ignored by shared resolver",async()=>{
 const rows=[ed,director];const delegation={id:"expired",employeeUid:"dir-1",edUid:"ed-1",status:"ACTIVE",portal:"FINANCE",docTypes:["INVOICE"],appointmentTitle:"Delegated Director",effectiveFrom:"2025-01-01",effectiveTo:"2025-02-01"};
 const deps={getFirestoreAdminAccessToken:async()=>"mock",getFirestoreDocumentsByField:async(_e,c,f,v)=>c==="employees"&&f==="status"?rows.filter(x=>x.status===v).map(data=>({data})):c==="approverDelegations"?[delegation].filter(x=>x.status===v).map(data=>({data})):[],firestoreDocumentToPlain:x=>x.data};
 const resolved=await resolveApprovers({portal:"FINANCE",docType:"INVOICE",requesterId:"requester",deps,now:new Date("2026-12-17T00:00:00Z")});
 assert.equal(resolved.some(item=>item.uid==="dir-1"),false);assert.equal(resolved.some(item=>item.uid==="ed-1"),true);
});
test("revoke takes effect immediately in persisted config and resolver",async()=>{
 const h=makeHarness();const env={FIREBASE_PROJECT_ID:"mock"};
 const grant=await json(await h.route(request("POST",{employeeUid:"dir-1",portal:"FINANCE",docTypes:["INVOICE"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations"));
 const id=grant.record.id;await h.route(request("POST",{action:"revoke",recordId:id}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(h.records.get(id).status,"REVOKED");
 const deps={getFirestoreAdminAccessToken:async()=>"mock",getFirestoreDocumentsByField:async(_e,c,f,v)=>c==="employees"?[ed,director].filter(x=>x[f]===v).map(data=>({data})):c==="approverDelegations"?[...h.records.values()].filter(x=>x[f]===v).map(data=>({data})):[],firestoreDocumentToPlain:x=>x.data};
 const afterRevoke=await resolveApprovers({portal:"FINANCE",docType:"INVOICE",requesterId:"requester",deps});assert.equal(afterRevoke.some(item=>item.uid==="dir-1"),false);assert.equal(afterRevoke.some(item=>item.uid==="ed-1"),true);
});
test("SoD conflict rejects overlapping Purchase Order and payment delegations",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const first=await h.route(request("POST",{employeeUid:"dir-1",portal:"DOCUMENTS",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(first.status,201);
 const second=await h.route(request("POST",{employeeUid:"dir-1",portal:"FINANCE",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 const result=await json(second);assert.equal(second.status,422);assert.equal(result.code,"SOD_PO_PAYMENT_CONFLICT");
});
test("a single scope cannot combine Purchase Order and payment authority",async()=>{
 const h=makeHarness(),response=await h.route(request("POST",{employeeUid:"dir-1",portal:"DOCUMENTS",docTypes:["PURCHASE_ORDER","PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,422);assert.equal((await json(response)).code,"SOD_PO_PAYMENT_CONFLICT");
});
test("Executive Director dual-held with Board Secretary is identified only through ED appointment",async()=>{
 const h=makeHarness();const data=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.equal(data.ok,true);assert.equal(h.writes.length,0);
});
test("non-ED write attempts are rejected by Worker even if they submit a valid delegate",async()=>{
 const h=makeHarness({actor:director,sessionRole:"Director Finance & Administration"});
 const response=await h.route(request("POST",{employeeUid:"dir-1",portal:"FINANCE",docTypes:["INVOICE"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,403);
});

test("a current-position change invalidates an existing delegation immediately",async()=>{
 const changed={...director,role:"Programme Officer",currentAppointment:{...director.currentAppointment,title:"Programme Officer",position:"Programme Officer"}};
 const delegation={id:"delegated",employeeUid:"dir-1",edUid:"ed-1",status:"ACTIVE",portal:"FINANCE",docTypes:["INVOICE"],appointmentTitle:"Director Finance & Administration",effectiveFrom:today,effectiveTo:future};
 const deps={getFirestoreAdminAccessToken:async()=>"mock",getFirestoreDocumentsByField:async(_e,c,f,v)=>c==="employees"?[ed,changed].filter(x=>x[f]===v).map(data=>({data})):c==="approverDelegations"?[delegation].filter(x=>x[f]===v).map(data=>({data})):[],firestoreDocumentToPlain:x=>x.data};
 const resolved=await resolveApprovers({portal:"FINANCE",docType:"INVOICE",requesterId:"requester",deps});assert.equal(resolved.some(item=>item.uid==="dir-1"),false);
});
test("Administrative Profiles renders the section only in the verified ED view",async()=>{
 const source=await readFile(new URL("../../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 assert.match(source,/{isExecutive&&stampSessionVerified&&approverAuthorisationVerified&&<section className="panel" aria-labelledby="approver-authorisation-heading"/);
 assert.match(source,/setApproverEmployees\(result\.employees\|\|\[\]\)/);assert.match(source,/setApproverAuthorisationVerified\(true\)/);
 assert.doesNotMatch(source,/approverEmployees=.*employees\.map/);
});
test("the Executive Director cannot grant approval authority to themself",async()=>{
 const h=makeHarness(),response=await h.route(request("POST",{employeeUid:"ed-1",portal:"FINANCE",docTypes:["INVOICE"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,422);assert.equal((await json(response)).code,"SELF_DELEGATION_FORBIDDEN");
});


test("ED can grant Initiator authority to an ordinary active employee and the record is audited",async()=>{
 const h=makeHarness(),response=await h.route(request("POST",{employeeUid:"ordinary",grantType:"INITIATOR",portal:"FINANCE",docTypes:["CASH_RECEIPT","PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations");
 const result=await json(response);assert.equal(response.status,201);assert.equal(result.record.grantType,"INITIATOR");assert.equal(result.record.employeeUid,"ordinary");
 const audit=[...h.audits.values()][0];assert.equal(audit.grantType,"INITIATOR");assert.equal(audit.initiatorUid,"ordinary");
});
test("Board Secretary-only and inactive employees cannot receive initiator grants",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const deniedSecretary=await h.route(request("POST",{employeeUid:"bs-only",grantType:"INITIATOR",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 const deniedInactive=await h.route(request("POST",{employeeUid:"inactive",grantType:"INITIATOR",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(deniedSecretary.status,422);assert.equal(deniedInactive.status,422);
});
test("overlapping Initiator and Approver grants for the same document type are rejected",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const first=await h.route(request("POST",{employeeUid:"ordinary",grantType:"INITIATOR",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(first.status,201);
 const second=await h.route(request("POST",{employeeUid:"ordinary",grantType:"APPROVER",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(second.status,422);assert.equal((await json(second)).code,"SOD_INITIATOR_APPROVER_OVERLAP");
});

test("Worker-issued All Documents scope is accepted and cannot overlap another delegation",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const first=await h.route(request("POST",{employeeUid:"ordinary",grantType:"INITIATOR",portal:"BOTH",docTypes:["*"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 const result=await json(first);assert.equal(first.status,201);assert.equal(result.record.allowPurchaseOrder,true);
 const second=await h.route(request("POST",{employeeUid:"ordinary",grantType:"APPROVER",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(second.status,422);
});

 
test("owner-granted initiation remains valid when employee is not approval-eligible",async()=>{
 const grantedEmployee=employee("init-only","Programme Officer",{documentApprovalAvailable:false,approvalEligible:false});
 const delegation={id:"init-grant",employeeUid:"init-only",edUid:"ed-1",grantType:"INITIATOR",status:"ACTIVE",portal:"FINANCE",docTypes:["INVOICE"],effectiveFrom:today,effectiveTo:future};
 const deps={
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>collection==="employees"?[grantedEmployee].filter(row=>row[field]===value).map(data=>({data})):[],
  firestoreDocumentToPlain:row=>row.data
 };
 const result=await canInitiate({portal:"FINANCE",docType:"INVOICE",employeeId:"init-only",deps,delegations:[delegation]});
 assert.equal(result.allowed,true);
 assert.equal(result.grantId,"init-grant");
});

test("ED may grant initiation to an active employee whose approval eligibility is disabled",async()=>{
 const initOnly=employee("init-only","Programme Officer",{documentApprovalAvailable:false,approvalEligible:false});
 const h=makeHarness({staff:[ed,director,inactive,bs,initOnly]});
 const data=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.ok(data.initiatorEmployees.some(x=>x.uid==="init-only"));
 const response=await h.route(request("POST",{employeeUid:"init-only",grantType:"INITIATOR",portal:"FINANCE",docTypes:["INVOICE"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,201);
});

test("active employee INITIATOR delegation is not marked ineligible by approval-only rules",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{employeeUid:"ordinary",grantType:"INITIATOR",portal:"BOTH",docTypes:["*"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,201);
 const data=await json(await h.route(request("GET"),env,"/api/admin-profile/approver-authorisations"));
 const delegation=data.delegations.find(item=>item.employeeUid==="ordinary");
 assert.ok(delegation,"the active initiator delegation must remain visible");
 assert.equal(delegation.grantType,"INITIATOR");
 assert.equal(delegation.eligible,true,"initiator eligibility must not depend on director/approver eligibility");
});
test("inactive employee INITIATOR delegation is still flagged for reassignment",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{employeeUid:"ordinary",grantType:"INITIATOR",portal:"BOTH",docTypes:["*"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,201);
 h.staff.find(row=>row.uid==="ordinary").status="Inactive";
 const data=await json(await h.route(request("GET"),env,"/api/admin-profile/approver-authorisations"));
 const delegation=data.delegations.find(item=>item.employeeUid==="ordinary");
 assert.equal(delegation.eligible,false,"inactive initiators must still require reassignment");
});

test("active All Documents INITIATOR grant exposes every document portal, not just Procurement Request",async()=>{
 const h=makeHarness({actor:ordinary,sessionRole:"Programme Officer",staff:[ed,director,ordinary]});
 h.records.set("all-portals",{id:"all-portals",employeeUid:"ordinary",edUid:"ed-1",grantType:"INITIATOR",portal:"BOTH",docTypes:["*"],status:"ACTIVE",effectiveFrom:today,effectiveTo:future});
 const response=await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/my/initiator-portals");
 const data=await json(response);
 assert.equal(response.status,200);
 assert.deepEqual(new Set(data.portals),new Set(["DOCUMENTS","PROCUREMENT","FINANCE"]));
 assert.ok(data.documentTypes.includes("PROCUREMENT_REQUEST"));
 assert.ok(data.documentTypes.includes("PURCHASE_ORDER"));
 assert.ok(data.documentTypes.includes("CASH_RECEIPT"));
 assert.ok(!data.documentTypes.includes("DOCUMENT_REGISTER"));
});
test("portal-specific INITIATOR grant exposes only its granted portal",async()=>{
 const h=makeHarness({actor:ordinary,sessionRole:"Programme Officer",staff:[ed,director,ordinary]});
 h.records.set("documents-only",{id:"documents-only",employeeUid:"ordinary",edUid:"ed-1",grantType:"INITIATOR",portal:"DOCUMENTS",docTypes:["*"],status:"ACTIVE",effectiveFrom:today,effectiveTo:future});
 const data=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/my/initiator-portals"));
 assert.deepEqual(data.portals,["DOCUMENTS"]);
});
test("expired and revoked INITIATOR grants do not open any portal",async()=>{
 const h=makeHarness({actor:ordinary,sessionRole:"Programme Officer",staff:[ed,director,ordinary]});
 h.records.set("expired",{id:"expired",employeeUid:"ordinary",grantType:"INITIATOR",portal:"BOTH",docTypes:["*"],status:"ACTIVE",effectiveFrom:past,effectiveTo:past});
 h.records.set("revoked",{id:"revoked",employeeUid:"ordinary",grantType:"INITIATOR",portal:"BOTH",docTypes:["*"],status:"REVOKED",effectiveFrom:today,effectiveTo:future});
 const data=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/my/initiator-portals"));
 assert.deepEqual(data.portals,[]);
 assert.deepEqual(data.documentTypes,[]);
});

function resolverDeps(staff){
 return {
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>collection==="employees"?staff.filter(row=>row[field]===value).map(data=>({data})):[],
  firestoreDocumentToPlain:raw=>raw.data
 };
}
test("server refuses initiation when the employee appointment is inactive",async()=>{
 const inactiveAppointment=employee("inactive-appointment","Programme Officer",{currentAppointment:{title:"Programme Officer",effectiveFrom:today,effectiveTo:future,current:false}});
 const grant={id:"active-grant",employeeUid:"inactive-appointment",grantType:"INITIATOR",portal:"FINANCE",docTypes:["INVOICE"],status:"ACTIVE",effectiveFrom:today,effectiveTo:future};
 await assert.rejects(()=>assertInitiatorEligible({portal:"FINANCE",docType:"INVOICE",employeeId:"inactive-appointment",deps:resolverDeps([inactiveAppointment]),delegations:[grant]}),error=>error.status===403&&error.code==="CURRENT_APPOINTMENT_REQUIRED");
});
test("server refuses expired and revoked INITIATOR grants",async()=>{
 const expired={id:"expired",employeeUid:"ordinary",grantType:"INITIATOR",portal:"FINANCE",docTypes:["INVOICE"],status:"ACTIVE",effectiveFrom:past,effectiveTo:past};
 const revoked={id:"revoked",employeeUid:"ordinary",grantType:"INITIATOR",portal:"FINANCE",docTypes:["INVOICE"],status:"REVOKED",effectiveFrom:today,effectiveTo:future};
 for(const grant of [expired,revoked]){
  await assert.rejects(()=>assertInitiatorEligible({portal:"FINANCE",docType:"INVOICE",employeeId:"ordinary",deps:resolverDeps([ordinary]),delegations:[grant]}),error=>error.status===403&&error.code==="ACTIVE_INITIATOR_GRANT_REQUIRED");
 }
});
test("server refuses an ungranted document type",async()=>{
 const grant={id:"invoice-only",employeeUid:"ordinary",grantType:"INITIATOR",portal:"FINANCE",docTypes:["INVOICE"],status:"ACTIVE",effectiveFrom:today,effectiveTo:future};
 await assert.rejects(()=>assertInitiatorEligible({portal:"FINANCE",docType:"CASH_RECEIPT",employeeId:"ordinary",deps:resolverDeps([ordinary]),delegations:[grant]}),error=>error.status===403&&error.code==="ACTIVE_INITIATOR_GRANT_REQUIRED");
});
test("server refuses self-approval",async()=>{
 const deps=resolverDeps([ed]);
 await assert.rejects(()=>assertApproverEligible({portal:"FINANCE",docType:"INVOICE",requesterId:"ed-1",approverId:"ed-1",deps}),error=>error.status===403&&error.code==="APPROVER_NOT_ELIGIBLE");
});

test("Finance & Administration department receives ALL_DOCUMENTS initiation across issuance portals",async()=>{
 const staff=employee("finance-staff","Finance Officer",{department:"Finance & Administration"});
 for(const portal of ["DOCUMENTS","FINANCE","PROCUREMENT"]){
  for(const docType of ["PROCUREMENT_REQUEST","RFQ","PURCHASE_ORDER","INVOICE","CASH_RECEIPT","PAYMENT_VOUCHER","EXPENSE_CLAIM"]){
   const result=await canInitiate({portal,docType,employeeId:"finance-staff",deps:resolverDeps([staff]),now:new Date("2026-12-19T00:00:00Z"),delegations:[]});
   assert.equal(result.allowed,true,portal+" "+docType);
   assert.equal(result.documentScope,"ALL_DOCUMENTS");
   assert.equal(result.departmentScope,"FINANCE_ADMINISTRATION");
  }
 }
});
test("Internal Oversight department receives ALL_DOCUMENTS initiation across issuance portals",async()=>{
 const staff=employee("oversight-staff","Oversight Officer",{department:"Internal Oversight Department"});
 for(const portal of ["DOCUMENTS","FINANCE","PROCUREMENT"]){
  for(const docType of ["PROCUREMENT_REQUEST","RFQ","PURCHASE_ORDER","INVOICE","CASH_RECEIPT","PAYMENT_VOUCHER","EXPENSE_CLAIM"]){
   const result=await canInitiate({portal,docType,employeeId:"oversight-staff",deps:resolverDeps([staff]),now:new Date("2026-12-19T00:00:00Z"),delegations:[]});
   assert.equal(result.allowed,true,portal+" "+docType);
   assert.equal(result.documentScope,"ALL_DOCUMENTS");
   assert.equal(result.departmentScope,"INTERNAL_OVERSIGHT");
  }
 }
});
test("department-wide initiation does not grant authority to inactive or Board Secretary-only staff",async()=>{
 const inactiveFinance=employee("inactive-finance","Finance Officer",{department:"Finance & Administration",status:"Inactive"});
 const secretary=employee("secretary","Board Secretary",{department:"Internal Oversight Department"});
 for(const staff of [inactiveFinance,secretary]){
  const result=await canInitiate({portal:"DOCUMENTS",docType:"INVOICE",employeeId:staff.uid,deps:resolverDeps([staff]),now:new Date("2026-12-19T00:00:00Z"),delegations:[]});
  assert.equal(result.allowed,false);
 }
});
