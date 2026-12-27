import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {handlePaymentSheetRoute} from "../src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";

test("structured create route persists calculated rows through the real Gateway handler",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[];
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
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
