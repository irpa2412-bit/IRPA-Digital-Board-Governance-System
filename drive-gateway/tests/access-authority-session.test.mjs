import test from "node:test";
import assert from "node:assert/strict";
import {createAccessAuthoritySessionRoute,getAccessAuthoritySession} from "../src/accessAuthoritySession.mjs";

function responseBody(response){return response.json();}
function makeHarness({verified=true,authorityId="AUTH-ED",authorityRole="Executive Director"}={}){
  const values=new Map();
  const kv={async get(key,type){const value=values.get(key);return value?(type==="json"?JSON.parse(value):value):null;},async put(key,value){values.set(key,value);}};
  const audits=[];
  const route=createAccessAuthoritySessionRoute({
    authenticateFirebaseRequest:async()=>({user_id:"uid-1",email:"ed@example.org"}),
    verifyAuthority:async(_env,_claims,role)=>({verified,authorityId,authorityRole:role==="Executive Director"?authorityRole:role,authoritySourceCollection:"employees",authoritySourceRecordId:"emp-1"}),
    resolveOwner:async()=>({name:"Daniel Mollel",email:"ed@example.org"}),
    recordAudit:async(_env,_claims,event)=>audits.push(event),
    json:(data,status=200,headers={})=>Response.json(data,{status,headers}),
    corsHeaders:()=>({}),
    now:()=>new Date("2026-12-14T03:00:00.000Z")
  });
  return {route,kv,audits,values};
}

test("access gate stores one verified authority in the server session",async()=>{
  const h=makeHarness();
  const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityId:"AUTH-ED",authorityRole:"Executive Director",signerTitle:"Board Secretary"})}),{DRIVE_KV:h.kv});
  const result=await responseBody(response);
  assert.equal(response.status,200);
  assert.equal(result.session.authorityRole,"Executive Director");
  assert.equal(result.session.signerName,"Daniel Mollel");
  assert.equal("signerTitle" in result.session,false);
  assert.equal(await getAccessAuthoritySession(h.kv,"uid-1",result.sessionId,new Date("2026-12-14T03:00:00Z").getTime())!==null,true);
});

test("a browser-supplied alternative authority id is rejected and audited",async()=>{
  const h=makeHarness();
  const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityId:"AUTH-BS",authorityRole:"Board Secretary"})}),{DRIVE_KV:h.kv});
  const result=await responseBody(response);
  assert.equal(response.status,403);
  assert.equal(result.reasonCode,"AUTHORITY_NOT_HELD");
  assert.equal(h.audits.length,1);
});

test("missing or expired session blocks access with the required message",async()=>{
  const h=makeHarness();
  const response=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"GET"}),{DRIVE_KV:h.kv});
  const result=await responseBody(response);
  assert.equal(response.status,409);
  assert.equal(result.error,"Select your access authority first");
  assert.equal(result.reasonCode,"ACCESS_AUTHORITY_REQUIRED");
});

test("switching authority updates the same session revision",async()=>{
  const h=makeHarness();
  const first=await h.route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({authorityId:"AUTH-ED",authorityRole:"Executive Director"})}),{DRIVE_KV:h.kv});
  const firstResult=await responseBody(first);
  const route=createAccessAuthoritySessionRoute({
    authenticateFirebaseRequest:async()=>({user_id:"uid-1",email:"ed@example.org"}),
    verifyAuthority:async()=>({verified:true,authorityId:"AUTH-BS",authorityRole:"Board Secretary",authoritySourceCollection:"members",authoritySourceRecordId:"mem-1"}),
    resolveOwner:async()=>({name:"Daniel Mollel",email:"ed@example.org"}),
    recordAudit:async()=>{},
    json:(data,status=200,headers={})=>Response.json(data,{status,headers}),
    corsHeaders:()=>({}),
    now:()=>new Date("2026-12-14T03:01:00.000Z")
  });
  const second=await route(new Request("https://gateway/api/auth/access-authority-session",{method:"POST",headers:{"content-type":"application/json","x-irpa-access-session":firstResult.sessionId},body:JSON.stringify({authorityId:"AUTH-BS",authorityRole:"Board Secretary"})}),{DRIVE_KV:h.kv});
  const secondResult=await responseBody(second);
  assert.equal(secondResult.sessionId,firstResult.sessionId);
  assert.notEqual(secondResult.session.revision,firstResult.session.revision);
  assert.equal(secondResult.session.authorityRole,"Board Secretary");
});
