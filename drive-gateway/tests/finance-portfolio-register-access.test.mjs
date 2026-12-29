import test from "node:test";
import assert from "node:assert/strict";
import {createFinancialApprovalRouter} from "../src/financialApprovalRoutes.mjs";

function harness({uid="finance-1",records={}}={}){
 const calls=[];
 const deps={
  authenticateFirebaseRequest:async()=>({user_id:uid,email:uid+"@irpa.or.tz"}),
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocument:async(_env,path)=>records[path]?{data:records[path],name:"projects/mock/databases/(default)/documents/"+path}:null,
  getFirestoreDocumentsByField:async(_env,collection,field,value)=>Object.entries(records).filter(([path,row])=>path.startsWith(collection+"/")&&row?.[field]===value).map(([path,data])=>({data,name:"projects/mock/databases/(default)/documents/"+path})),
  firestoreDocumentToPlain:raw=>raw?.data||raw,
  updateFirestoreDocument:async()=>({}),
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers}),
  corsHeaders:()=>({})
 };
 return {route:createFinancialApprovalRouter(deps),calls};
}
const request=()=>new Request("https://worker.test/api/finance/portfolio/access",{method:"GET"});

test("Gateway grants full Finance Portfolio access to an active Employee Register Finance Officer",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",employmentStatus:"Active",currentAppointment:{title:"Finance Officer",effectiveFrom:"2026-01-01",effectiveTo:"2027-12-31"}}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,200);assert.equal(body.allowed,true);assert.equal(body.financeStaff,true);assert.equal(body.readOnly,false);
 assert.deepEqual(body.roles,["Finance Officer"]);assert.deepEqual(body.registerSources,["employees"]);
});

test("Gateway grants full Finance Portfolio access to an active Member Register Finance role",async()=>{
 const h=harness({records:{"members/finance-1":{uid:"finance-1",status:"Active",registrationStatus:"Activated",roles:["Finance Manager"]}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,200);assert.equal(body.financeStaff,true);assert.deepEqual(body.registerSources,["members"]);
});

test("Gateway refuses a Finance role on an inactive register record",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Inactive",employmentStatus:"Terminated",role:"Accountant"}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,403);assert.equal(body.code,"FINANCE_REGISTER_ROLE_REQUIRED");
});

test("Gateway refuses an active employee with no Finance register role",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Programme Officer"}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,403);assert.equal(body.allowed,false);
});

test("Gateway preserves read-only Finance access for the Executive Director",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Executive Director"}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,200);assert.equal(body.allowed,true);assert.equal(body.financeStaff,false);assert.equal(body.readOnly,true);
});


test("Gateway refuses a stale Finance title when the current appointment has expired",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Finance Officer",currentAppointment:{title:"Programme Officer",effectiveFrom:"2024-01-01",effectiveTo:"2025-12-31"}}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,403);assert.equal(body.code,"FINANCE_REGISTER_ROLE_REQUIRED");
});

test("Gateway rejects unsupported methods on the Finance Portfolio access route",async()=>{
 const h=harness();
 const response=await h.route(new Request("https://worker.test/api/finance/portfolio/access",{method:"POST"}),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 assert.equal(response.status,405);
});

test("Gateway preserves read-only Finance access for the Director of Internal Oversight",async()=>{
 const h=harness({records:{"employees/finance-1":{uid:"finance-1",status:"Active",role:"Director Internal Oversight"}}});
 const response=await h.route(request(),{FIREBASE_PROJECT_ID:"mock"},"/api/finance/portfolio/access");
 const body=await response.json();
 assert.equal(response.status,200);assert.equal(body.allowed,true);assert.equal(body.financeStaff,false);assert.equal(body.readOnly,true);
 assert.deepEqual(body.roles,["Director Internal Oversight"]);
});
