import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createApproverAuthorisationRouter} from "../src/approverAuthorisationRoutes.mjs";
import {resolveApprovers,APPROVER_RULE_VERSION} from "../src/employeeRegisterApproverResolver.mjs";
const today=new Date().toISOString().slice(0,10);
const ED_POSITION={id:"jd-executive-director",positionId:"executive-director",positionUid:"IRPA-PCU-POS-ED-TEST",positionIdentityKey:"PCU_POSITION_UID",uidLifecycle:"PERMANENT",identityPurpose:"ORGANISATION_SYSTEM_OWNER",ownerIdentityDesignation:"EXECUTIVE_DIRECTOR"};
const future=new Date(Date.now()+86400000*30).toISOString().slice(0,10);
const past="2025-01-01";
const employee=(uid,position,extra={})=>({uid,fullName:uid,status:"Active",currentAppointment:{title:position,effectiveFrom:today,effectiveTo:future,...(position==="Executive Director"?{positionUid:ED_POSITION.positionUid}:{})},...(position==="Executive Director"?{authUid:uid}:{}),...extra});
const ed=employee("ed-1","Executive Director",{roles:["Executive Director","Board Secretary"]});
const director=employee("dir-1","Director Finance & Administration");
const financeOfficer=employee("fin-1","Finance Officer");
const inactive=employee("inactive","Director Livestock",{status:"Inactive"});
const bs=employee("bs-only","Board Secretary");
function makeHarness({actor=ed,sessionRole="Executive Director",staff=[ed,director,financeOfficer,inactive,bs]}={}){
 const records=new Map(),audits=new Map(),writes=[];
 const doc=(collection,id,data)=>({name:"projects/mock/databases/(default)/documents/"+collection+"/"+id,data:{...data,id}});
 const query=async(_env,collection,field,value)=>[...(collection==="employees"?staff:collection==="approverDelegations"?records.values():audits.values())].filter(x=>x[field]===value).map(x=>doc(collection,x.id||x.uid,x));
 const deps={
  authenticateFirebaseRequest:async()=>({user_id:actor.uid}),
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocument:async(_env,path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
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
 return {route:createApproverAuthorisationRouter(deps),records,audits,writes,staff};
}
function decodeFields(fields){const out={};for(const[k,v]of Object.entries(fields||{})){if(v.stringValue!==undefined)out[k]=v.stringValue;else if(v.booleanValue!==undefined)out[k]=v.booleanValue;else if(v.integerValue!==undefined)out[k]=Number(v.integerValue);else if(v.arrayValue)out[k]=(v.arrayValue.values||[]).map(x=>x.stringValue);else if(v.mapValue)out[k]=decodeFields(v.mapValue.fields);}return out;}
const request=(method,body=null)=>new Request("https://worker.test/api/admin-profile/approver-authorisations",{method,headers:{"content-type":"application/json","x-irpa-access-session":"session"},...(body?{body:JSON.stringify(body)}:{})});
async function json(response){return response.json();}
test("ED sees the section data and picker is Worker-provided; non-ED read/write are refused",async()=>{
 const h=makeHarness();const result=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.equal(result.ok,true);assert.deepEqual(result.employees.map(x=>x.uid),["dir-1","fin-1"]);assert.ok(result.ruleVersion===APPROVER_RULE_VERSION);
 const denied=makeHarness({actor:director,sessionRole:"Director Finance & Administration"});
 assert.equal((await denied.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations")).status,403);
 assert.equal((await denied.route(request("POST",{employeeUid:"dir-1",portal:"FINANCE",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations")).status,403);
 const secretarySpoof=makeHarness({actor:bs,sessionRole:"Executive Director"});
 assert.equal((await secretarySpoof.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations")).status,403);
});
test("Board Secretary-only and inactive employees never appear in the roller",async()=>{
 const h=makeHarness();const data=await json(await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.deepEqual(data.employees.map(x=>x.uid),["dir-1","fin-1"]);
});
test("grant writes dated scoped delegation and immutable audit with ED and approver IDs",async()=>{
 const h=makeHarness();const result=await json(await h.route(request("POST",{employeeUid:"dir-1",portal:"DOCUMENTS",docTypes:["PURCHASE_ORDER"],effectiveFrom:today,effectiveTo:future}),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/approver-authorisations"));
 assert.equal(result.ok,true);assert.equal(result.record.employeeUid,"dir-1");assert.equal(h.audits.size,1);
 const audit=[...h.audits.values()][0];assert.equal(audit.edUid,"ed-1");assert.equal(audit.approverUid,"dir-1");assert.equal(audit.ruleVersion,APPROVER_RULE_VERSION);
});
test("expired delegation is ignored by shared resolver",async()=>{
 const rows=[{...ed,currentAppointment:{...ed.currentAppointment,effectiveFrom:"2025-01-01"}},director];const delegation={id:"expired",employeeUid:"dir-1",edUid:"ed-1",status:"ACTIVE",portal:"FINANCE",docTypes:["INVOICE"],appointmentTitle:"Delegated Director",effectiveFrom:"2025-01-01",effectiveTo:"2025-02-01"};
 const deps={getFirestoreAdminAccessToken:async()=>"mock",getFirestoreDocument:async(_env,path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,getFirestoreDocumentsByField:async(_e,c,f,v)=>c==="employees"&&f==="status"?rows.filter(x=>x.status===v).map(data=>({data})):c==="approverDelegations"?[delegation].filter(x=>x.status===v).map(data=>({data})):[],firestoreDocumentToPlain:x=>x.data};
 const resolved=await resolveApprovers({portal:"FINANCE",docType:"INVOICE",requesterId:"requester",deps,now:new Date("2026-12-17T00:00:00Z")});
 assert.equal(resolved.some(item=>item.uid==="dir-1"),false);assert.equal(resolved.some(item=>item.uid==="ed-1"),true);
});
test("revoke takes effect immediately in persisted config and resolver",async()=>{
 const h=makeHarness();const env={FIREBASE_PROJECT_ID:"mock"};
 const grant=await json(await h.route(request("POST",{employeeUid:"dir-1",portal:"FINANCE",docTypes:["INVOICE"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations"));
 const id=grant.record.id;await h.route(request("POST",{action:"revoke",recordId:id}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(h.records.get(id).status,"REVOKED");
 const deps={getFirestoreAdminAccessToken:async()=>"mock",getFirestoreDocument:async(_env,path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,getFirestoreDocumentsByField:async(_e,c,f,v)=>c==="employees"?[ed,director].filter(x=>x[f]===v).map(data=>({data})):c==="approverDelegations"?[...h.records.values()].filter(x=>x[f]===v).map(data=>({data})):[],firestoreDocumentToPlain:x=>x.data};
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
 const deps={getFirestoreAdminAccessToken:async()=>"mock",getFirestoreDocument:async(_env,path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,getFirestoreDocumentsByField:async(_e,c,f,v)=>c==="employees"?[ed,changed].filter(x=>x[f]===v).map(data=>({data})):c==="approverDelegations"?[delegation].filter(x=>x[f]===v).map(data=>({data})):[],firestoreDocumentToPlain:x=>x.data};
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


test("All Documents is accepted as a dedicated wildcard scope and is recorded in the audit",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{employeeUid:"dir-1",portal:"BOTH",docTypes:["*"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 const result=await json(response);assert.equal(response.status,201);assert.deepEqual(result.record.docTypes,["*"]);assert.equal(result.record.allowPurchaseOrder,true);
 const audit=[...h.audits.values()][0];assert.deepEqual(audit.docTypes,["*"]);assert.equal(audit.action,"GRANT");
});
test("All Documents cannot overlap another active delegation for the same employee",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const first=await h.route(request("POST",{employeeUid:"dir-1",portal:"DOCUMENTS",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");assert.equal(first.status,201);
 const second=await h.route(request("POST",{employeeUid:"dir-1",portal:"BOTH",docTypes:["*"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(second.status,422);assert.equal((await json(second)).code,"SOD_PO_PAYMENT_CONFLICT");
});
test("Administrative Profiles offers All Documents and derives individual choices from the document registry",async()=>{
 const source=await readFile(new URL("../../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 assert.ok(source.includes('approverDocumentTypes.filter(item=>!(approverForm.grantType==="INITIATOR"&&item.value==="PAYMENT_SHEET")&&(item.value==="*"||'));
 assert.ok(source.includes('item.label'));
 assert.ok(source.includes('setApproverDocumentTypes(result.documentTypes||[])'));
});

test("ED may delegate every Finance approval scope to an active Finance Officer",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const data=await json(await h.route(request("GET"),env,"/api/admin-profile/approver-authorisations"));
 const required=["FINANCE_JOURNAL","PAYMENT_VOUCHER","EXPENSE_CLAIM","DONOR_FUNDER_CHANGE","REPORTING_DEADLINE_EXCEPTION","FINANCE_BUDGET","FUND_RELEASE","ACCOUNTING_CONTROL_CHANGE","CASH_RECEIPT"];
 for(const type of required)assert.ok(data.documentTypes.some(x=>x.value===type&&x.portal==="FINANCE"),type+" must be available in the ED delegation picker");
 const grant=await h.route(request("POST",{employeeUid:"fin-1",portal:"FINANCE",docTypes:required,effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 const result=await json(grant);assert.equal(grant.status,201);assert.equal(result.record.employeeUid,"fin-1");assert.deepEqual(result.record.docTypes,required);
});
test("Payment Sheet-only ED grants accept a current non-Board-Secretary employee without a post-title allowlist",async()=>{
 const programmeOfficer=employee("programme-1","Programme Officer");
 const h=makeHarness({staff:[ed,director,financeOfficer,programmeOfficer,bs]});
 const env={FIREBASE_PROJECT_ID:"mock"};
 const list=await json(await h.route(request("GET"),env,"/api/admin-profile/approver-authorisations"));
 assert.ok(list.documentTypes.some(item=>item.value==="PAYMENT_SHEET"&&item.portal==="FINANCE"));
 assert.ok(list.paymentSheetEmployees.some(item=>item.uid==="programme-1"));
 assert.ok(!list.employees.some(item=>item.uid==="programme-1"),"the ordinary Finance approver picker remains unchanged");
 assert.ok(!list.paymentSheetEmployees.some(item=>item.uid==="bs-only"),"Board Secretary-only appointments remain excluded");
 const grant=await h.route(request("POST",{
  employeeUid:"programme-1",grantType:"APPROVER",portal:"FINANCE",
  docTypes:["PAYMENT_SHEET"],effectiveFrom:today,effectiveTo:future
 }),env,"/api/admin-profile/approver-authorisations");
 const result=await json(grant);
 assert.equal(grant.status,201);
 assert.equal(result.record.employeeUid,"programme-1");
 assert.equal(result.record.docTypes[0],"PAYMENT_SHEET");
 assert.equal(result.record.appointmentTitle,"Programme Officer");
});

test("Payment Sheet ED delegation is rejected outside Finance or Both scope",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{
  employeeUid:"dir-1",grantType:"APPROVER",portal:"DOCUMENTS",
  docTypes:["PAYMENT_SHEET"],effectiveFrom:today,effectiveTo:future
 }),env,"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,422);
 assert.equal((await json(response)).code,"PAYMENT_SHEET_FINANCE_SCOPE_REQUIRED");
});

test("Payment Sheet delegation scope cannot be issued as an INITIATOR grant",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{
  employeeUid:"dir-1",grantType:"INITIATOR",portal:"FINANCE",
  docTypes:["PAYMENT_SHEET"],effectiveFrom:today,effectiveTo:future
 }),env,"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,422);
 assert.equal((await json(response)).code,"PAYMENT_SHEET_APPROVER_ONLY");
});

test("a Payment Sheet-only employee grant does not weaken other Finance approval scopes",async()=>{
 const programmeOfficer=employee("programme-1","Programme Officer");
 const h=makeHarness({staff:[ed,director,financeOfficer,programmeOfficer,bs]});
 const env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{
  employeeUid:"programme-1",grantType:"APPROVER",portal:"FINANCE",
  docTypes:["PAYMENT_VOUCHER"],effectiveFrom:today,effectiveTo:future
 }),env,"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,422);
 assert.equal((await json(response)).code,"DELEGATE_NOT_ELIGIBLE");
});

test("Board Secretary cannot receive Finance approval eligibility from office alone",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const response=await h.route(request("POST",{employeeUid:"bs-only",portal:"FINANCE",docTypes:["CASH_RECEIPT"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 assert.equal(response.status,422);assert.equal((await json(response)).code,"DELEGATE_NOT_ELIGIBLE");
});


test("ED can delegate the dedicated form-template authorisation scope to a current eligible director",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const data=await json(await h.route(request("GET"),env,"/api/admin-profile/approver-authorisations"));
 assert.ok(data.documentTypes.some(item=>item.value==="FORM_TEMPLATE_AUTHORISATION"&&item.portal==="DOCUMENTS"));
 const response=await h.route(request("POST",{employeeUid:"dir-1",portal:"DOCUMENTS",docTypes:["FORM_TEMPLATE_AUTHORISATION"],effectiveFrom:today,effectiveTo:future}),env,"/api/admin-profile/approver-authorisations");
 const result=await json(response);assert.equal(response.status,201);assert.deepEqual(result.record.docTypes,["FORM_TEMPLATE_AUTHORISATION"]);
});
