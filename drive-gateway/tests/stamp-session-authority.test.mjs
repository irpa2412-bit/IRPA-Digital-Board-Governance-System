import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {authorizeStampUser} from "../src/stampAudit.mjs";
import {requireSessionCapability} from "../src/accessAuthoritySession.mjs";
import {EsignRecordDurableObject,readAccessAuthoritySession,writeAccessAuthoritySession} from "../src/esignContext.mjs";

const uid="dual-duty-test-account";
const sessionId="session-1234567890";
const dualDuty={uid,role:"Board Secretary",roles:["Executive Director","Board Secretary"],emailVerified:true,accessAuthoritySessionId:sessionId};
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
const env={ESIGN_DO:new MemoryDurableObjectNamespace()};
const context={
 env,
 verifyStampCapability:async user=>{
  const session=await requireSessionCapability({
   env,user,sessionId:user.accessAuthoritySessionId,capability:"institutional-stamp",
   verifyAuthority:async role=>({verified:["Executive Director","Board Secretary"].includes(role),authorityRole:role})
  });
  return {authorityRole:session.authorityRole,capabilities:session.capabilities,emailVerified:true,disabled:false};
 },
 meta:{create:async()=>{}}
};
async function setAuthority(authorityRole){
 return writeAccessAuthoritySession(env,uid,sessionId,{uid,sessionId,authorityRole,pending:false,selectedAt:new Date().toISOString(),expiresAtMs:Date.now()+60_000});
}

test("strongly consistent ESIGN_DO session storage versions every authority switch",async()=>{
 const first=await setAuthority("Executive Director");assert.equal(first.version,1);
 const second=await setAuthority("Board Secretary");assert.equal(second.version,2);
 const third=await setAuthority("Executive Director");assert.equal(third.version,3);
 const current=await readAccessAuthoritySession(env,uid,sessionId);
 assert.equal(current.authorityRole,"Executive Director");assert.equal(current.version,3);
});

test("stamp capability follows the selected authority, not all account duties",async()=>{
 await setAuthority("Executive Director");
 const authorized=await authorizeStampUser(dualDuty,context);
 assert.equal(authorized.role,"Executive Director");
 assert.deepEqual(authorized.roles,["Executive Director"]);
 await setAuthority("Board Secretary");
 await assert.rejects(()=>authorizeStampUser(dualDuty,context),error=>error.status===403&&error.code==="ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
 await setAuthority("Executive Director");
 assert.equal((await authorizeStampUser(dualDuty,context)).role,"Executive Director");
});

test("a removed authority makes a previously selected session stale",async()=>{
 await setAuthority("Executive Director");
 const held=false;
 await assert.rejects(()=>requireSessionCapability({
  env,user:dualDuty,sessionId,capability:"institutional-stamp",
  verifyAuthority:async role=>({verified:held&&role==="Executive Director",authorityRole:role})
 }),error=>error.code==="ACCESS_AUTHORITY_STALE");
});

test("stamp authorization reads the current strongly consistent session and registry capability",async()=>{
 const gateway=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
 const module=await readFile(new URL("../src/accessAuthoritySession.mjs",import.meta.url),"utf8");
 assert.match(gateway,/requireSessionCapability\(\{\s*env,user/);
 assert.match(gateway,/verifyStampCapability/);
 assert.match(module,/readStrongSession\(env,uid,id\)/);
 assert.match(module,/authorityHasCapability\(session\.authorityRole,capability\)/);
 assert.doesNotMatch(module,/DRIVE_KV/);
});
