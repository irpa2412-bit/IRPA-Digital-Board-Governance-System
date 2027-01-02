import test from "node:test";
import assert from "node:assert/strict";
import {createAccessAuthoritySessionRoute,readAccessAuthoritySession,requireSessionAuthority} from "../src/accessAuthoritySession.mjs";
import {EsignRecordDurableObject} from "../src/esignContext.mjs";
import {readFile} from "node:fs/promises";
// The Durable Object validates expiry against the real runtime clock; keep test time current.
const fixed=()=>new Date(Date.now()+60_000);
class MemoryDurableObjectNamespace{
 constructor(){this.instances=new Map();}
 idFromName(name){return name;}
 get(id){
  if(!this.instances.has(id)){
   const records=new Map();
   const state={storage:{get:async key=>records.get(key),put:async(key,value)=>records.set(key,structuredClone(value)),delete:async key=>records.delete(key)},blockConcurrencyWhile:callback=>callback()};
   this.instances.set(id,new EsignRecordDurableObject(state,{}));
  }
  const instance=this.instances.get(id);
  return {fetch:(url,init)=>instance.fetch(new Request(url,init))};
 }
}
function harness(roles=["Executive Director","Board Secretary"],authenticateFirebaseRequest=async()=>({user_id:"same-user"})){
 const env={ESIGN_DO:new MemoryDurableObjectNamespace()};
 const route=createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest,
  verifyAuthority:async(_env,_claims,role)=>({verified:roles.includes(role),authorityRole:role,...(role==="Executive Director"?{authoritySystemOwner:true,authorityPositionUid:"IRPA-PCU-POS-ED-TEST"}:{})}),
  recordAudit:async()=>{},
  json:(data,status=200,headers={})=>Response.json(data,{status,headers}),
  corsHeaders:()=>({}),now:fixed
 });
 return{env,route};
}
test("same account receives distinct ED and BS authority revisions in strongly consistent ESIGN_DO storage",async()=>{
 const h=harness();let r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const ed=await r.json();assert.equal(r.status,200);assert.equal(ed.session.authoritySystemOwner,true);assert.equal(ed.session.authorityPositionUid,"IRPA-PCU-POS-ED-TEST");
 r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json","x-irpa-access-session":ed.sessionId},body:JSON.stringify({authorityRole:"Board Secretary"})}),h.env);
 const bs=await r.json();assert.equal(bs.session.authorityRole,"Board Secretary");assert.notEqual(bs.session.revision,ed.session.revision);
 const current=await readAccessAuthoritySession(h.env,"same-user",ed.sessionId,fixed().getTime());
 assert.equal(current.authorityRole,"Board Secretary");assert.equal(current.authoritySystemOwner,false);
});
test("account cannot select an authority it does not hold and pending session remains fail-closed",async()=>{
 const h=harness(["Executive Director"]);const r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Board Secretary"})}),h.env);
 const b=await r.json();assert.equal(r.status,403);assert.equal(b.reasonCode,"AUTHORITY_NOT_HELD");
});
test("stamp authority requires a live ED session, not merely account ED membership",async()=>{
 const h=harness();const r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Board Secretary"})}),h.env);const b=await r.json();
 await assert.rejects(()=>requireSessionAuthority({env:h.env,user:{uid:"same-user"},expectedRole:"Executive Director",sessionId:b.sessionId,now:fixed().getTime()}),e=>e.code==="ACCESS_AUTHORITY_MISMATCH");
});
test("missing session returns the required selection error",async()=>{
 const h=harness();const r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"GET"}),h.env);const b=await r.json();
 assert.equal(r.status,409);assert.equal(b.reasonCode,"ACCESS_AUTHORITY_REQUIRED");assert.equal(b.error,"Select your access authority first");
});

test("Gateway CORS allowlist includes the authority-session request header",async()=>{
 const source=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
 const match=source.match(/"Access-Control-Allow-Headers":\s*"([^"]+)"/);
 assert.ok(match,"Gateway CORS allow-header declaration must exist");
 const allowed=match[1].split(",").map(value=>value.trim().toLowerCase());
 assert.ok(allowed.includes("x-irpa-access-session"),"CORS must allow the session header sent by the browser");
});


test("inactive IRPA profile is reported as activation-required, not missing authentication",async()=>{
 const inactive=Object.assign(new Error("IRPA_INVITATION_FAILURE:PORTAL_ACTIVATION_REQUIRED"),{status:403,code:"NOT_ACTIVATED"});
 const h=harness(undefined,async()=>{throw inactive;});
 const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const body=await response.json();
 assert.equal(response.status,403);
 assert.equal(body.reasonCode,"PORTAL_ACTIVATION_REQUIRED");
 assert.match(body.error,/active IRPA identity profile/i);
 assert.notEqual(body.reasonCode,"AUTHENTICATION_REQUIRED");
});

test("activated-profile lookup outage preserves service-unavailable status instead of masking it as 401",async()=>{
 const unavailable=Object.assign(new Error("Portal activation profile lookup failed."),{status:503,code:"PROFILE_LOOKUP_FAILED"});
 const h=harness(undefined,async()=>{throw unavailable;});
 const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const body=await response.json();
 assert.equal(response.status,503);
 assert.equal(body.reasonCode,"PROFILE_LOOKUP_FAILED");
 assert.match(body.error,/could not complete IRPA identity verification/i);
 assert.doesNotMatch(body.error,/Firestore|service account|private key/i);
});

test("invalid Firebase ID token remains a distinct 401 authentication failure",async()=>{
 const invalid=Object.assign(new Error("Firebase ID token is invalid."),{status:401,code:"TOKEN_INVALID"});
 const h=harness(undefined,async()=>{throw invalid;});
 const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const body=await response.json();
 assert.equal(response.status,401);
 assert.equal(body.reasonCode,"AUTHENTICATION_REQUIRED");
 assert.match(body.error,/Refresh your IRPA sign-in session/);
});

test("Firestore capacity failure is shown as temporary service capacity, not a missing identity profile",async()=>{
 const unavailable=Object.assign(new Error("Firestore returned RESOURCE_EXHAUSTED: Quota exceeded."),{status:503,code:"PROFILE_LOOKUP_CAPACITY"});
 const h=harness(undefined,async()=>{throw unavailable;});
 const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const body=await response.json();
 assert.equal(response.status,503);
 assert.equal(body.reasonCode,"SERVICE_TEMPORARILY_AT_CAPACITY");
 assert.match(body.error,/temporarily at capacity/i);
 assert.doesNotMatch(body.error,/profile.*not found/i);
});

test("GET returns the verified system-owner capability from the selected ED session",async()=>{
 const h=harness();
 const created=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const body=await created.json();
 const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{headers:{"x-irpa-access-session":body.sessionId}}),h.env);
 const result=await response.json();
 assert.equal(result.ok,true);
 assert.equal(result.session.authorityRole,"Executive Director");
 assert.equal(result.session.authoritySystemOwner,true);
 assert.equal(result.session.authorityPositionUid,"IRPA-PCU-POS-ED-TEST");
});


test("ED system-owner identity reconciliation reason is returned explicitly and audited",async()=>{
 const env={ESIGN_DO:new MemoryDurableObjectNamespace()},audits=[];
 const failure=Object.assign(new Error("The permanent Executive Director PCU system-owner identity is missing. Reconcile the canonical ED position configuration; no substitute authority will be selected."),{status:503,code:"ED_SYSTEM_OWNER_CONFIGURATION_REQUIRED"});
 const route=createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest:async()=>({user_id:"ed-account"}),
  verifyAuthority:async()=>{throw failure;},
  recordAudit:async(_env,_claims,details)=>audits.push(details),
  json:(data,status=200,headers={})=>Response.json(data,{status,headers}),corsHeaders:()=>({}),now:fixed
 });
 const response=await route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),env);
 const body=await response.json();
 assert.equal(response.status,503);
 assert.equal(body.reasonCode,"ED_SYSTEM_OWNER_CONFIGURATION_REQUIRED");
 assert.match(body.error,/Reconcile the canonical ED position configuration/);
 assert.equal(audits[0].reasonCode,"ED_SYSTEM_OWNER_CONFIGURATION_REQUIRED");
});
