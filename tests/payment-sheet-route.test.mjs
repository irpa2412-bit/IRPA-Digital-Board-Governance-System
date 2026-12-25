import test from "node:test";
import assert from "node:assert/strict";
import { resolvePaymentSheetRoute } from "../src/utils/signature/paymentSheetRoute.mjs";

test("ordinary Signature Portal navigation keeps the existing workspace",()=>{
 assert.equal(resolvePaymentSheetRoute("?portal=Signature%20Platform"),null);
 assert.equal(resolvePaymentSheetRoute(""),null);
});

test("payment signer invitation selects only the authenticated signer page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?portal=Signature%20Platform&paymentSignerToken=sheet.signer.invitation"),{
  mode:"signer",signerToken:"sheet.signer.invitation"
 });
});

test("payment owner collection link selects only the owner collection page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?portal=Signature%20Platform&paymentOwnerSheet=sheet_12345678"),{
  mode:"owner",ownerSheetId:"sheet_12345678"
 });
});

test("ambiguous signer and owner links fail closed",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=token&paymentOwnerSheet=sheet_12345678"),{mode:"invalid"});
});
