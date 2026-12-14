import test from "node:test";
import assert from "node:assert/strict";
import {createAccessAuthoritySessionRoute,readAccessAuthoritySession,requireSessionAuthority} from "../src/accessAuthoritySession.mjs";
const fixed=()=>new Date("2026-12-14T04:00:00.000Z");
function harness(roles=["Executive Director","Board Secretary"]){
 const values=new Map(),kv={async get(k,t){const v=values.get(k);return v?(t==="json"?JSON.parse(v):v):null},async put(k,v){values.set(k,v)}};
 const route=createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest:async()=>({user_id:"same-user"}),
  verifyAuthority:async(_env,_claims,role)=>({verified:roles.includes(role),authorityRole:role}),
  json:(data,status=200,headers={})=>Response.json(data,{status,headers}),corsHeaders:()=>({}),now:fixed
 });return{kv,route};
}
test("same account receives distinct ED and BS session authority records",async()=>{
 const h=harness();let r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Executive Director"})}),{DRIVE_KV:h.kv});
 const ed=await r.json();r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json","x-irpa-access-session":ed.sessionId},body:JSON.stringify({authorityRole:"Board Secretary"})}),{DRIVE_KV:h.kv});
 const bs=await r.json();assert.equal(bs.session.authorityRole,"Board Secretary");assert.notEqual(bs.session.revision,ed.session.revision);
 assert.equal((await readAccessAuthoritySession(h.kv,"same-user",ed.sessionId,fixed().getTime())).authorityRole,"Board Secretary");
});
test("account cannot select an authority it does not hold",async()=>{
 const h=harness(["Executive Director"]);const r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Board Secretary"})}),{DRIVE_KV:h.kv});
 const b=await r.json();assert.equal(r.status,403);assert.equal(b.reasonCode,"AUTHORITY_NOT_HELD");
});
test("stamp authority requires a live ED session, not merely account ED membership",async()=>{
 const h=harness();const r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityRole:"Board Secretary"})}),{DRIVE_KV:h.kv});const b=await r.json();
 await assert.rejects(()=>requireSessionAuthority({kv:h.kv,user:{uid:"same-user"},expectedRole:"Executive Director",sessionId:b.sessionId,fixed:fixed().getTime()}),e=>e.code==="ACCESS_AUTHORITY_MISMATCH");
});
test("missing session returns the required selection error",async()=>{
 const h=harness();const r=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"GET"}),{DRIVE_KV:h.kv});const b=await r.json();assert.equal(r.status,409);assert.equal(b.reasonCode,"ACCESS_AUTHORITY_REQUIRED");assert.equal(b.error,"Select your access authority first");
});
