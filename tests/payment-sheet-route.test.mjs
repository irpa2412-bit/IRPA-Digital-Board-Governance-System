import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePaymentSheetRoute } from "../src/utils/signature/paymentSheetRoute.mjs";

test("ordinary Signature Portal navigation keeps the existing workspace",()=>{
 assert.equal(resolvePaymentSheetRoute("?portal=Signature%20Platform"),null);
 assert.equal(resolvePaymentSheetRoute(""),null);
});

test("payment signer invitation selects only the authenticated signer page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=sheet.signer.invitation"),{
  mode:"signer",signerToken:"sheet.signer.invitation"
 });
});

test("payment owner collection link selects only the owner collection page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentOwnerSheet=sheet_12345678"),{
  mode:"owner",ownerSheetId:"sheet_12345678"
 });
});


test("requester progress link selects the authenticated requester register",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?portal=Signature%20Platform&paymentRequesterSheet=sheet_12345678"),{
  mode:"requester",sheetId:"sheet_12345678"
 });
});

test("authority oversight link selects only the verified oversight page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?portal=Signature%20Platform&paymentOversightSheet=sheet_12345678"),{mode:"oversight",sheetId:"sheet_12345678"});
});


test("direct payment invitation URL parameters are the only link credentials needed for the route",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=sheet.signer.invitation"),{mode:"signer",signerToken:"sheet.signer.invitation"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentOwnerSheet=sheet_12345678"),{mode:"owner",ownerSheetId:"sheet_12345678"});
});
test("ambiguous signer, owner and oversight links fail closed",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=token&paymentOwnerSheet=sheet_12345678"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentOwnerSheet=sheet_12345678&paymentOversightSheet=sheet_12345678"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=token&paymentOversightSheet=sheet_12345678"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentRequesterSheet=sheet_12345678&paymentOwnerSheet=sheet_12345678"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=first&paymentSignerToken=second"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=same&paymentSignerToken=same"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=&paymentSignerToken=valid"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentSheetRoute("?paymentOwnerSheet=sheet_12345678&paymentOwnerSheet=sheet_87654321"),{mode:"invalid"});
});


test("payment links route directly into the Signature Portal payment pane without a portal landing step",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const portal=readFileSync(new URL("../src/pages/SignaturePlatformWithUpload.jsx",import.meta.url),"utf8");
 assert.match(app,/\["paymentSignerToken","paymentOwnerSheet","paymentRequesterSheet","paymentOversightSheet"\]/);
 const paymentRoute=app.indexOf('["paymentSignerToken","paymentOwnerSheet","paymentRequesterSheet","paymentOversightSheet"]');
 const authGate=app.indexOf("if(!user)return <AuthScreen/>");
 const profileGate=app.indexOf("if(profile===undefined)");
 assert.ok(paymentRoute>=0&&paymentRoute<authGate&&paymentRoute<profileGate,"the invitation pane must open before both the generic login shell and IRPA profile gate");
 assert.match(portal,/resolvePaymentSheetRoute\(window.location.search\)/);
 assert.match(portal,/PaymentSheetSigningPage signerToken=/);
 assert.match(portal,/PaymentSheetSigningPage ownerSheetId=/);
 assert.match(portal,/PaymentSheetRequesterPage sheetId=/);
});

test("payee signing requires verified email identity, not an IRPA Signature Profile",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const page=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 assert.ok(app.includes("return <SignaturePlatformWithUpload/>"));
 assert.ok(page.includes("current.emailVerified!==true"));
 assert.ok(page.includes("auth.currentUser"));
 assert.ok(!page.includes("getMySignatureProfile"));
 assert.ok(page.includes("You do not need an IRPA Signature Profile"));\n assert.ok(page.includes("You are the payer/requester"));\n assert.ok(page.includes("You are the payee"));\n assert.ok(page.includes("registerWithEmail"));\n assert.ok(page.includes("Use another email address"));
});
