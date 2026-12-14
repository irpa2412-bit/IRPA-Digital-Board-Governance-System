import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {
 createAccessAuthoritySessionRoute,
 readAccessAuthoritySession,
 requireSessionAuthority,
 requireSessionCapability,
 assertOwnerSigningSessionCurrent
} from "../src/accessAuthoritySession.mjs";
import {
 authorityRegistry,
 authorityGateMode,
 authorityHasCapability,
 resolveAuthorityRegistryEntry,
 validateAuthorityRegistry
} from "../src/authorityRegistry.mjs";
import {EsignRecordDurableObject} from "../src/esignContext.mjs";

const fixed=()=>new Date("2026-12-14T04:00:00.000Z");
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
function harness(roles=[]){
 const held=[...roles];
 let verificationFailure=false;
 const env={ESIGN_DO:new MemoryDurableObjectNamespace()};
 const route=createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest:async()=>({user_id:"table-driven-test-account"}),
  listAuthorities:async()=>held.map(title=>({title})),
  verifyAuthority:async(_env,_claims,role)=>{if(verificationFailure)throw Object.assign(new Error("verification unavailable"),{status:503});return {verified:held.includes(role),authorityRole:role};},
  recordAudit:async()=>{},
  json:(data,status=200,headers={})=>Response.json(data,{status,headers}),
  corsHeaders:()=>({}),
  now:fixed
 });
 return{env,route,held,setVerificationFailure(value){verificationFailure=value;}};
}
const request=(method,authorityRole,sessionId="")=>new Request("https://gateway/api/auth/access-authority-session",{
 method,
 headers:{"content-type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},
 ...(method==="POST"?{body:JSON.stringify({authorityRole})}:{})
});

const accountCases=[
 {name:"Executive Director + Board Secretary",roles:["Executive Director","Board Secretary"]},
 {name:"Board Member + Employee",roles:["Board Member","Employee"]},
 {name:"Board Member + Board Secretary",roles:["Board Member","Board Secretary"]},
 {name:"Employee + second approved capacity",roles:["Employee","Programme Officer"]},
 {name:"single-authority user",roles:["Employee"]},
 {name:"no-authority account",roles:[]}
];

test("table-driven accounts receive exactly their current Gateway-verified authorities",async()=>{
 for(const account of accountCases){
  const h=harness(account.roles);
  const response=await h.route(request("GET"),h.env);
  const body=await response.json();
  assert.equal(response.status,200,account.name);
  assert.deepEqual(body.authorities.map(entry=>entry.title).sort(),[...account.roles].sort(),account.name);
  for(const entry of body.authorities){
   const registry=resolveAuthorityRegistryEntry(entry.title);
   assert.ok(registry,account.name+" returned an unregistered authority");
   assert.equal(entry.id,registry.id);
   assert.equal(entry.description,registry.description);
   assert.deepEqual(entry.capabilities,[...registry.capabilities]);
   assert.ok(account.roles.includes(entry.title),account.name+" returned an authority it does not hold");
  }
  assert.equal(authorityGateMode(body.authorities),account.roles.length===0?"REFUSED":account.roles.length===1?"AUTO":"SELECT");
 }
});

test("selection, switching, stale-session rejection and stamp capability behave identically for every account combination",async()=>{
 for(const account of accountCases){
  const h=harness(account.roles);
  const listing=await h.route(request("GET"),h.env);
  const listBody=await listing.json();
  if(!account.roles.length){
   const denied=await h.route(request("POST","Employee"),h.env);
   const deniedBody=await denied.json();
   assert.equal(denied.status,403,account.name);
   assert.equal(deniedBody.reasonCode,"AUTHORITY_NOT_HELD",account.name);
   continue;
  }
  let sessionId="";
  let previous=null;
  for(const role of account.roles){
   const selected=await h.route(request("POST",role,sessionId),h.env);
   const body=await selected.json();
   assert.equal(selected.status,200,account.name+" selecting "+role);
   assert.equal(body.session.authorityRole,role);
   assert.deepEqual(body.session.capabilities,[...resolveAuthorityRegistryEntry(role).capabilities]);
   sessionId=body.sessionId;
   const current=await readAccessAuthoritySession(h.env,"table-driven-test-account",sessionId,fixed().getTime());
   assert.equal(current.authorityRole,role);
   assert.deepEqual(current.capabilities,[...resolveAuthorityRegistryEntry(role).capabilities]);
   if(previous){
    assert.notEqual(current.revision,previous.revision,account.name+" did not version its switch");
    assert.throws(()=>assertOwnerSigningSessionCurrent(previous,current),error=>error.code==="ACCESS_AUTHORITY_CHANGED");
    await assert.rejects(()=>requireSessionAuthority({env:h.env,user:{uid:"table-driven-test-account"},expectedRole:previous.authorityRole,sessionId,now:fixed().getTime()}),error=>error.code==="ACCESS_AUTHORITY_MISMATCH");
   }
   const verifyAuthority=async selectedRole=>({verified:h.held.includes(selectedRole),authorityRole:selectedRole});
   if(authorityHasCapability(role,"institutional-stamp")){
    const capabilitySession=await requireSessionCapability({env:h.env,user:{uid:"table-driven-test-account"},sessionId,capability:"institutional-stamp",verifyAuthority,now:fixed().getTime()});
    assert.equal(capabilitySession.authorityRole,role);
   }else{
    await assert.rejects(()=>requireSessionCapability({env:h.env,user:{uid:"table-driven-test-account"},sessionId,capability:"institutional-stamp",verifyAuthority,now:fixed().getTime()}),error=>error.code==="ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
   }
   previous=current;
  }
  if(account.roles.length===1){
   assert.equal(authorityGateMode(listBody.authorities),"AUTO",account.name+" must not require a gate");
  }
 }
});

test("a removed authority makes its old session stale and unusable",async()=>{
 const h=harness(["Executive Director","Board Secretary"]);
 const first=await h.route(request("POST","Executive Director"),h.env);
 const sessionId=(await first.json()).sessionId;
 h.held.splice(0,h.held.length,"Board Secretary");
 await assert.rejects(()=>requireSessionCapability({
  env:h.env,user:{uid:"table-driven-test-account"},sessionId,capability:"institutional-stamp",
  verifyAuthority:async role=>({verified:h.held.includes(role),authorityRole:role}),now:fixed().getTime()
 }),error=>error.code==="ACCESS_AUTHORITY_STALE");
});

test("authority registry contains every approved organisational role and rejects any missing description",async()=>{
 const config=JSON.parse(await readFile(new URL("../../config/org-structure-authority.json",import.meta.url),"utf8"));
 for(const role of config.roles){
  const entry=resolveAuthorityRegistryEntry(role.title);
  assert.ok(entry,"Missing authority registry entry for "+role.title);
  assert.ok(entry.description.trim(),"Missing description for "+role.title);
  assert.ok(Array.isArray(entry.capabilities),"Missing capabilities for "+role.title);
 }
 assert.equal(resolveAuthorityRegistryEntry("Unregistered New Authority"),null);
});

test("authority source files contain no hard-coded account email, UID or personal-name exception",async()=>{
 const app=await readFile(new URL("../../src/App.jsx",import.meta.url),"utf8");
 const data=await readFile(new URL("../../src/firebase/data.js",import.meta.url),"utf8");
 const gateway=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
 const session=await readFile(new URL("../src/accessAuthoritySession.mjs",import.meta.url),"utf8");
 const registry=await readFile(new URL("../src/authorityRegistry.mjs",import.meta.url),"utf8");
 const appAuthority=app.slice(app.indexOf("function AuthorityCapacityGate"),app.indexOf("class ResearchPortalRuntimeBoundary"));
 const shellAuthority=app.slice(app.indexOf("function Shell("),app.indexOf("const NAV_ICONS"));
 const dataAuthority=data.slice(data.indexOf("export async function selectAccessAuthoritySession"),data.indexOf("export async function linkAdministratorToEmployee"));
 const gatewayAuthority=gateway.slice(gateway.indexOf("async function resolveGatewayAuthorities"),gateway.indexOf("async function verifyGatewaySigningAuthority")+3000);
 const source=[appAuthority,shellAuthority,dataAuthority,gatewayAuthority,session,registry].join("\n");
 assert.doesNotMatch(source,/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
 assert.doesNotMatch(source,/\b(?:uid|userId|accountId)\s*[:=]\s*["'`][A-Za-z0-9_-]{12,}["'`]/i);
 assert.doesNotMatch(source,/molleld/i);
});

test("no authority can be added to the registry without a non-empty description",()=>{
 const missing={id:"new-authority",title:"New Authority",description:"",capabilities:[]};
 assert.throws(()=>validateAuthorityRegistry([...authorityRegistry,missing]),/AUTHORITY_DESCRIPTION_MISSING/);
});

test("a failed authority switch leaves the previous server session intact",async()=>{
 const h=harness(["Executive Director","Board Secretary"]);
 const first=await h.route(request("POST","Executive Director"),h.env);
 const original=await first.json();
 h.setVerificationFailure(true);
 const failed=await h.route(request("POST","Board Secretary",original.sessionId),h.env);
 const body=await failed.json();
 assert.equal(failed.status,503);
 assert.equal(body.reasonCode,"AUTHORITY_NOT_HELD");
 const current=await readAccessAuthoritySession(h.env,"table-driven-test-account",original.sessionId,fixed().getTime());
 assert.equal(current.authorityRole,"Executive Director");
 assert.equal(current.revision,original.session.revision);
});
