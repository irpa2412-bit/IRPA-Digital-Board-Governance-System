import test from "node:test";
import assert from "node:assert/strict";
import {handleElectronicStampRoute} from "../src/electronic-stamp/router.mjs";

const request=sessionId=>new Request("https://gateway.test/api/electronic-stamp/apply",{method:"POST",headers:sessionId?{"x-irpa-access-session":sessionId}:{}});
function context(authorityRole){
 const events=[];
 return {
  events,
  authenticate:async()=>({uid:"dual-duty-test-account",roles:["Executive Director","Board Secretary"]}),
  verifyStampCapability:async user=>{
   assert.equal(user.accessAuthoritySessionId,"valid-session");
   if(authorityRole!=="Executive Director")throw Object.assign(new Error("capability denied"),{status:403,code:"ACCESS_AUTHORITY_CAPABILITY_REQUIRED"});
   return {authorityRole,capabilities:["institutional-stamp"],emailVerified:true,disabled:false};
  },
  audit:{write:async(id,event)=>events.push({id,event})},
  clock:()=>new Date("2026-12-14T08:00:00.000Z"),
  id:()=>"test-audit-id"
 };
}

test("electronic-stamp module denies a selected authority without stamp capability",async()=>{
 const ctx=context("Board Secretary");
 const response=await handleElectronicStampRoute(request("valid-session"),ctx);
 const body=await response.json();
 assert.equal(response.status,403);
 assert.equal(body.code,"ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
 assert.equal(ctx.events.length,1);
});

test("electronic-stamp module permits the capability-bearing session while its flag-off stub remains non-operational",async()=>{
 const response=await handleElectronicStampRoute(request("valid-session"),context("Executive Director"));
 assert.equal(response.status,501);
});

test("electronic-stamp module fails closed when the access-session header is missing",async()=>{
 const ctx=context("Executive Director");
 const response=await handleElectronicStampRoute(request(""),ctx);
 const body=await response.json();
 assert.equal(response.status,403);
 assert.equal(body.code,"ACCESS_AUTHORITY_REQUIRED");
});
