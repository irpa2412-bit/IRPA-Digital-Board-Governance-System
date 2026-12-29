import test from "node:test";
import assert from "node:assert/strict";
import {createFinancialApprovalRouter} from "../src/financialApprovalRoutes.mjs";

const now=Date.parse("2026-12-29T12:00:00.000Z");
function harness({uid="finance-1",records={},authenticate=async()=>({user_id:uid,email:uid+"@irpa.or.tz"})}={}){
 const deps={
  authenticateFirebaseRequest:authenticate,
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocument:async(_env,path)=>records[path]?{data:records[path],name:"projects/mock/databases/(default)/documents/"+path}:null,
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>Object.entries(records).filter(([path,row])=>path.startsWith(collection+"/")&&row?.[field]===value).map(([path,data])=>({data,name:"projects/mock/databases/(default)/documents/"+path})),
  firestoreDocumentToPlain:raw=>raw?.data||raw,
  updateFirestoreDocument:async()=>({}),
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers}),
  corsHeaders:()=>({}),
  now:()=>now
 };
 return {route:createFinancialApprovalRouter(deps)};
}
const request=()=>new Request("https://worker.test/api/finance/portfolio/access",{method:"GET"});
const run=async h=>{const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");return {response,body:await response.json()};};

test("Gateway grants full Finance access to an active Employee Register Finance Officer with a current appointment",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",employmentStatus:"Active",currentAppointment:{title:"Finance Officer",effectiveFrom:"2026-01-01",effectiveTo:"2027-12-31"}}}});
 const {response,body}=await run(h);
 assert.equal(response.status,200);assert.equal(body.allowed,true);assert.equal(body.financeStaff,true);assert.equal(body.readOnly,false);
 assert.deepEqual(body.roles,["Finance Officer"]);assert.deepEqual(body.registerSources,["employees"]);
});

test("Gateway grants full Finance access to an active Member Register Finance role",async()=>{
 const h=harness({records:{"members/finance-1":{uid:"finance-1",status:"Active",registrationStatus:"Activated",roles:["Finance Manager"]}}});
 const {response,body}=await run(h);
 assert.equal(response.status,200);assert.equal(body.financeStaff,true);assert.deepEqual(body.registerSources,["members"]);
});

test("Gateway refuses a Finance role on an inactive register record",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Inactive",employmentStatus:"Terminated",role:"Accountant"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,403);assert.equal(body.code,"FINANCE_REGISTER_ROLE_REQUIRED");
});

test("Gateway refuses an active employee with no Finance register role",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Programme Officer"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,403);assert.equal(body.allowed,false);
});

test("Gateway preserves supervisory read-only access for the Executive Director",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Executive Director"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,200);assert.equal(body.allowed,true);assert.equal(body.financeStaff,false);assert.equal(body.readOnly,true);
});

test("Gateway preserves supervisory read-only access for the Director of Internal Oversight",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Director Internal Oversight"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,200);assert.equal(body.allowed,true);assert.equal(body.financeStaff,false);assert.equal(body.readOnly,true);
 assert.deepEqual(body.roles,["Director Internal Oversight"]);
});

test("Gateway refuses a stale Finance title when the current appointment has expired",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Finance Officer",currentAppointment:{title:"Programme Officer",effectiveFrom:"2024-01-01",effectiveTo:"2025-12-31"}}}});
 const {response,body}=await run(h);
 assert.equal(response.status,403);assert.equal(body.code,"FINANCE_REGISTER_ROLE_REQUIRED");
});

test("Gateway does not grant supervisory read-only access to a generic Internal Oversight Officer title",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Internal Oversight Officer"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,403);assert.equal(body.allowed,false);
});

test("Gateway refuses records without an active register status",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",role:"Finance Officer"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,403);assert.equal(body.allowed,false);
});

test("Gateway refuses a register record whose UID does not match the authenticated UID",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"another-person",status:"Active",role:"Finance Officer"}}});
 const {response,body}=await run(h);
 assert.equal(response.status,403);assert.equal(body.allowed,false);
});

test("Gateway requires authentication for Finance Portfolio access",async()=>{
 const h=harness({authenticate:async()=>{throw new Error("invalid token")}});
 const {response,body}=await run(h);
 assert.equal(response.status,401);assert.equal(body.error,"Authentication is required.");
});

test("Gateway rejects unsupported methods on the Finance Portfolio access route",async()=>{
 const h=harness();
 const response=await h.route(new Request("https://worker.test/api/finance/portfolio/access",{method:"POST"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 assert.equal(response.status,405);
});
