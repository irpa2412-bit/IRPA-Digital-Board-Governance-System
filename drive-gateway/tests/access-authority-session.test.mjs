import test from "node:test";
import assert from "node:assert/strict";
import {createAccessAuthoritySessionRoute,readAccessAuthoritySession,requireSessionAuthority} from "../src/accessAuthoritySession.mjs";
import {EsignRecordDurableObject} from "../src/esignContext.mjs";
import handler from "../src/index.js";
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
function harness(roles=["Executive Director","Board Secretary"]){
 const env={ESIGN_DO:new MemoryDurableObjectNamespace()};
 const route=createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest:async()=>({user_id:"same-user"}),
  verifyAuthority:async(_env,_claims,role)=>({verified:roles.includes(role),authorityRole:role}),
  recordAudit:async()=>{},
  json:(data,status=200,headers={})=>Response.json(data,{status,headers}),
  corsHeaders:()=>({}),now:fixed
 });
 return{env,route};
}
test("same account receives distinct ED and BS authority revisions in strongly consistent ESIGN_DO storage",async()=>{
 const h=harness();let r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),h.env);
 const ed=await r.json();assert.equal(r.status,200);
 r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json","x-irpa-access-session":ed.sessionId},body:JSON.stringify({authorityRole:"Board Secretary"})}),h.env);
 const bs=await r.json();assert.equal(bs.session.authorityRole,"Board Secretary");assert.notEqual(bs.session.revision,ed.session.revision);
 const current=await readAccessAuthoritySession(h.env,"same-user",ed.sessionId,fixed().getTime());
 assert.equal(current.authorityRole,"Board Secretary");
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

test("Gateway authority-session preflight permits x-irpa-access-session from the production app origin",async()=>{
 const response=await handler.fetch(new Request("https://gateway.test/api/auth/access-authority-session",{
  method:"OPTIONS",
  headers:{
   "Origin":"https://irpa-digital-board-governance.web.app",
   "Access-Control-Request-Method":"POST",
   "Access-Control-Request-Headers":"authorization,content-type,x-irpa-access-session"
  }
 }),{});
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://irpa-digital-board-governance.web.app");
 const allowed=String(response.headers.get("access-control-allow-headers")||"").split(",").map(value=>value.trim().toLowerCase());
 assert.ok(allowed.includes("x-irpa-access-session"),"preflight must allow the session header sent by the browser");
 assert.match(response.headers.get("access-control-allow-methods")||"",/OPTIONS/);
});
