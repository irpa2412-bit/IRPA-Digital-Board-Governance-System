import test from "node:test";
import assert from "node:assert/strict";
import {requestPaymentPaletteAuthority} from "../src/utils/paymentSheetPaletteAuthority.mjs";

test("palette authority accepts only a successful explicit allow response",async()=>{
 const result=await requestPaymentPaletteAuthority({gateway:"https://gateway.example/",token:"test-token",fetchImpl:async(url,options)=>{
  assert.equal(url,"https://gateway.example/api/payment-sheets/palette-access");
  assert.equal(options.credentials,"omit");
  assert.equal(options.cache,"no-store");
  return new Response(JSON.stringify({ok:true,allowed:true,authorityRole:"Executive Director"}),{status:200});
 }});
 assert.deepEqual(result,{status:"allowed",role:"Executive Director"});
});

test("a successful explicit denial remains distinct from transport and server errors",async()=>{
 const result=await requestPaymentPaletteAuthority({gateway:"https://gateway.example",token:"test-token",fetchImpl:async()=>new Response(JSON.stringify({ok:true,allowed:false,authorityRole:null}),{status:200})});
 assert.deepEqual(result,{status:"denied",role:""});
 await assert.rejects(()=>requestPaymentPaletteAuthority({gateway:"https://gateway.example",token:"test-token",fetchImpl:async()=>new Response(JSON.stringify({ok:false,error:"Firestore unavailable",code:"PROFILE_LOOKUP_FAILED"}),{status:503})}),error=>error.code==="PROFILE_LOOKUP_FAILED"&&error.status===503);
});

test("a stalled palette authority request settles at the configured deadline with a retryable timeout",async()=>{
 const started=Date.now();
 await assert.rejects(()=>requestPaymentPaletteAuthority({gateway:"https://gateway.example",token:"test-token",timeoutMs:20,fetchImpl:()=>new Promise(()=>{})}),error=>error.code==="PAYMENT_SHEET_PALETTE_AUTHORITY_TIMEOUT"&&/not an authorization denial/.test(error.message));
 assert.ok(Date.now()-started<500,"the timeout must be bounded");
});
