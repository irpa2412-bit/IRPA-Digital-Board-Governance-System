import test from "node:test";
import assert from "node:assert/strict";
import {handleElectronicStampRoute} from "../src/electronic-stamp/router.mjs";

const request=(sessionId)=>new Request("https://gateway.test/api/electronic-stamp/apply",{method:"POST",headers:sessionId?{"x-irpa-access-session":sessionId}:{}});
function context(authorityRole){
 const events=[];
 return {
  events,
  authenticate:async()=>({uid:"dual-role-user",roles:["Executive Director","Board Secretary"]}),
  verifyStampSessionAuthority:async(_user,sessionId)=>sessionId==="valid-session"?{authorityRole}:null,
  verifyExecutiveDirector:async()=>({authorityRole:"Executive Director"}),
  audit:{write:async(id,event)=>events.push({id,event})},
  clock:()=>new Date("2026-12-14T08:00:00.000Z"),
  id:()=>"test-audit-id"
 };
}

test("electronic-stamp module denies a Board Secretary session even when the account also holds ED",async()=>{
 const ctx=context("Board Secretary");
 const response=await handleElectronicStampRoute(request("valid-session"),ctx);
 const body=await response.json();
 assert.equal(response.status,403);
 assert.equal(body.code,"STAMP_ED_AUTHORITY_REQUIRED");
 assert.equal(ctx.events.length,1);
});

test("electronic-stamp module permits the ED session through the authority gate while the flag-off stub remains non-operational",async()=>{
 const response=await handleElectronicStampRoute(request("valid-session"),context("Executive Director"));
 assert.equal(response.status,501);
});

test("electronic-stamp module fails closed when the access-session header is missing",async()=>{
 const response=await handleElectronicStampRoute(request(""),context("Executive Director"));
 const body=await response.json();
 assert.equal(response.status,403);
 assert.equal(body.code,"STAMP_ED_AUTHORITY_REQUIRED");
});
