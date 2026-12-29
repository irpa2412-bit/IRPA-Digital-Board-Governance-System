import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {authorizeStampUser} from "../src/stampAudit.mjs";
import {requireSessionAuthority} from "../src/accessAuthoritySession.mjs";
import {EsignRecordDurableObject,readAccessAuthoritySession,writeAccessAuthoritySession} from "../src/esignContext.mjs";

const uid="dual-role-ed";
const sessionId="session-1234567890";
const ed={uid,role:"Executive Director",roles:["Executive Director","Board Secretary"],emailVerified:true,accessAuthoritySessionId:sessionId};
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
 verifyExecutiveDirector:async user=>{
  const session=await requireSessionAuthority({env,user,expectedRole:"Executive Director",sessionId:user.accessAuthoritySessionId});
  return {authorityRole:session.authorityRole,emailVerified:true,disabled:false};
 },
 meta:{create:async()=>{}}
};
async function setAuthority(authorityRole){
 return writeAccessAuthoritySession(env,uid,sessionId,{uid,sessionId,authorityRole,pending:false,selectedAt:new Date().toISOString(),expiresAtMs:Date.now()+60_000});
}

test("strongly consistent ESIGN_DO session storage versions every authority switch",async()=>{
 const first=await setAuthority("Executive Director");
 assert.equal(first.version,1);
 const second=await setAuthority("Board Secretary");
 assert.equal(second.version,2);
 const third=await setAuthority("Executive Director");
 assert.equal(third.version,3);
 const current=await readAccessAuthoritySession(env,uid,sessionId);
 assert.equal(current.authorityRole,"Executive Director");
 assert.equal(current.version,3);
});

test("switch ED to BS and the very next stamp request is denied; BS to ED is allowed",async()=>{
 await setAuthority("Executive Director");
 assert.equal((await authorizeStampUser(ed,context)).uid,uid);
 await setAuthority("Board Secretary");
 await assert.rejects(()=>authorizeStampUser(ed,context),error=>error.status===403&&error.code==="ACCESS_AUTHORITY_MISMATCH");
 await setAuthority("Executive Director");
 assert.equal((await authorizeStampUser(ed,context)).uid,uid);
});

test("stamp session authority is read from ESIGN_DO and never from eventually consistent KV",async()=>{
 const gateway=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
 const module=await readFile(new URL("../src/accessAuthoritySession.mjs",import.meta.url),"utf8");
 assert.match(gateway,/readAccessAuthoritySession\(\s*env,/);
 assert.match(gateway,/requireSessionAuthority\(\{\s*env,/);
 assert.match(module,/readStrongSession\(env,uid,id\)/);
 assert.doesNotMatch(module,/DRIVE_KV/);
});
