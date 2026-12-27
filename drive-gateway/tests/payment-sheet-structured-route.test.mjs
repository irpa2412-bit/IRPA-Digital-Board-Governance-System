import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {handlePaymentSheetRoute} from "../src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";

test("structured create route persists calculated rows through the real Gateway handler",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[];
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentPaletteAuthority:async user=>user?.uid==="requester-uid"?"Finance Personnel":null,
  corsHeaders:()=>({}),
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}}
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
   documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",title:"Field allowance",period:"December 2026",
   ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",
   confidentialityDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0",text:"I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"},
   signers:[{email:"one@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:3}]
  })
 }),ctx);
 assert.equal(response.status,201);
 const payload=await response.json();
 assert.equal(payload.ok,true);
 assert.equal(payload.signers[0].total,90000);
 const record=await meta.get("paymentSheets",payload.id);
 assert.equal(record.signers[0].amount,90000);
 assert.equal(record.signers[0].dailyAmount,30000);
 assert.equal(record.signers[0].days,3);
 assert.equal(record.paymentMethod,"requester_selected_per_payee");
 assert.equal(record.signers[0].paymentMethod,"bank_account","the payer selects and locks the payee method before invitation dispatch");
 assert.equal(record.signers[0].invitationStatus,"NOT_SENT");
 assert.equal(record.confidentialityDeclaration.accepted,true);
 assert.equal(record.confidentialityDeclaration.actorUid,"requester-uid");
 assert.equal(mail.length,0,"create route stores the draft; dispatch remains the explicit send route");
});

test("palette access endpoint admits every verified Finance and Internal Oversight office label",async()=>{
 let assignedRole="";
 const ctx={
  authenticate:async()=>({uid:"office-assignee",email:"person@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentPaletteAuthority:async()=>assignedRole,
  corsHeaders:()=>({})
 };
 const offices=[
  "Finance","Finance Department","Finance Office","Finance Unit","Finance & Administration",
  "Finance and Administration","Finance Administration","Directorate of Internal Oversight","Internal Oversight"
 ];
 for(const office of offices){
  assignedRole=office;
  const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/palette-access"),ctx);
  assert.equal(response.status,200,office+" should resolve normally");
  assert.deepEqual(await response.json(),{ok:true,allowed:true,authorityRole:office},office+" is a verified permitted office");
 }
});

test("palette access endpoint returns only the authenticated account's registered role result",async()=>{
 const ctx={
  authenticate:async request=>({uid:request.headers.get("x-test-uid")||"ordinary-member",email:"person@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentPaletteAuthority:async user=>({
   "ed-user":"Executive Director",
   "dio-user":"Director Internal Oversight",
   "finance-user":"Finance Personnel"
  }[user.uid]||null),
  corsHeaders:()=>({})
 };
 for(const [uid,role] of [["ed-user","Executive Director"],["dio-user","Director Internal Oversight"],["finance-user","Finance Personnel"]]){
  const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/palette-access",{headers:{"x-test-uid":uid}}),ctx);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true,allowed:true,authorityRole:role});
 }
 const denied=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/palette-access",{headers:{"x-test-uid":"ordinary-member"}}),ctx);
 assert.equal(denied.status,200);
 assert.deepEqual(await denied.json(),{ok:true,allowed:false,authorityRole:null});
});

test("a stalled palette authority lookup returns a bounded service error, never an authorization denial",async()=>{
 const ctx={
  authenticate:async()=>({uid:"ed-user",email:"ed@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentPaletteAuthority:()=>new Promise(()=>{}),
  corsHeaders:()=>({})
 };
 const started=Date.now();
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/palette-access"),ctx);
 const payload=await response.json();
 assert.equal(response.status,503);
 assert.equal(payload.code,"PAYMENT_SHEET_PALETTE_AUTHORITY_TIMEOUT");
 assert.match(payload.error,/within 8 seconds/);
 assert.match(payload.error,/access has not been denied/);
 assert.ok(Date.now()-started<9000,"Gateway authority lookup must settle within the configured deadline");
});

test("unlisted roles cannot create a structured confidential Payment Sheet",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"ordinary-member",email:"member@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentPaletteAuthority:async()=>null,
  corsHeaders:()=>({}),
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},body:"{}"
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_PALETTE_FORBIDDEN");
 assert.deepEqual(await meta.list("paymentSheets"),[],"denied requests create no payment-sheet records");
});

test("unlisted roles cannot submit the legacy PDF confidential palette preparation route",async()=>{
 const ctx={
  authenticate:async()=>({uid:"board-secretary",email:"secretary@example.org",emailVerified:true}),
  resolvePaymentPaletteAuthority:async()=>null,
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:""}),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_PALETTE_FORBIDDEN");
});

test("signer particulars JSX keeps the account-holder label as a valid opening tag",()=>{
 const signerPage=readFileSync(new URL("../../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(signerPage,/}\s*<<\s*label\b/);
});

test("structured signer page displays the payer-selected method and never offers the payee a method selector",()=>{
 const signerPage=readFileSync(new URL("../../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 assert.match(signerPage,/Payment method/);
 assert.match(signerPage,/signer\.paymentMethod/);
 assert.match(signerPage,/submittedParticulars\.paymentMethod/);
 assert.doesNotMatch(signerPage,/<label>Payment method<select aria-label="Payment method"/);
 assert.match(signerPage,/mobile_money/);
 assert.match(signerPage,/bank_account/);
});

test("requester can set the missing method on an already-sent unsigned payee row",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","PAY-LEGACY-12345678",{
  id:"PAY-LEGACY-12345678",documentType:"PAYMENT_SHEET",requesterUid:"requester-uid",documentOwnerUid:"requester-uid",
  ownerCollectionEmail:"requester@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"signer_selected",audit:[],
  signers:[{signerId:"legacy-row",email:"one@example.org",status:"PENDING",invitationStatus:"SENT",paymentMethod:null,particularsCiphertext:null,particularsVersion:0}]
 });
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false,
  corsHeaders:()=>({}),
  audit:{write:async()=>({ok:true})}
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-LEGACY-12345678/signers/legacy-row/payment-method",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({paymentMethod:"mobile_money"})
 }),ctx);
 assert.equal(response.status,200);
 const payload=await response.json();assert.equal(payload.ok,true);assert.equal(payload.paymentMethod,"mobile_money");
 const stored=await meta.get("paymentSheets","PAY-LEGACY-12345678");
 assert.equal(stored.signers[0].paymentMethod,"mobile_money");
 assert.equal(stored.paymentMethod,"requester_selected_per_payee");
});


test("payee cannot change the payer-selected method through direct Gateway requests",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","PAY-DIRECT-12345678",{
  id:"PAY-DIRECT-12345678",documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",
  ownerCollectionEmail:"payer@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"requester_selected_per_payee",audit:[],
  signers:[{signerId:"payee-row",uid:null,email:"payee@example.org",status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",particularsMode:"signer",particularsCiphertext:null,particularsVersion:0,emailLinkSessions:[{tokenHash:createHash("sha256").update("f".repeat(64)).digest("hex"),status:"active",expiresAt:new Date(Date.now()+15*60*1000).toISOString()}]}]
 });
 const sessionToken="PAY-DIRECT-12345678.payee-row."+"f".repeat(64);
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"payee-uid",email:"payee@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false,
  corsHeaders:()=>({})
 };
 const changeMethod=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-DIRECT-12345678/signers/payee-row/payment-method",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({paymentMethod:"mobile_money"})
 }),ctx);
 assert.equal(changeMethod.status,403);
 assert.equal((await changeMethod.json()).code,"PAYMENT_SHEET_OWNER_REQUIRED");
 const changeParticulars=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-DIRECT-12345678/signers/payee-row/particulars",{
  method:"POST",headers:{"content-type":"application/json","X-Payment-Session":sessionToken},body:JSON.stringify({particulars:{paymentMethod:"mobile_money",provider:"Synthetic",mobileNumber:"255700000001",registeredName:"Synthetic Payee"}})
 }),ctx);
 assert.equal(changeParticulars.status,403);
 assert.equal((await changeParticulars.json()).code,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
 const stored=await meta.get("paymentSheets","PAY-DIRECT-12345678");
 assert.equal(stored.signers[0].paymentMethod,"bank_account");
 assert.equal(stored.signers[0].particularsCiphertext,null);
});
