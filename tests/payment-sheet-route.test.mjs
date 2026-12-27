import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePaymentSheetRoute, resolvePaymentEmailSigningRoute } from "../src/utils/signature/paymentSheetRoute.mjs";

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


test("direct payment links enter the payment pane before generic authentication; legacy email links remain compatible",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const page=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 const paymentPage=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 const directRoute=app.indexOf("const paymentSheetRoute=resolvePaymentSheetRoute(window.location.search);");
 const signerRoute=app.indexOf('if(paymentSheetRoute?.mode==="signer")return <PaymentSheetSigningPage signerToken={paymentSheetRoute.signerToken}/>;');
 const ownerRoute=app.indexOf('if(paymentSheetRoute?.mode==="owner")return <PaymentSheetSigningPage ownerSheetId={paymentSheetRoute.ownerSheetId}/>;');
 const emailRoute=app.indexOf('const emailSigningToken=params.get("emailSignToken");if(emailSigningToken)return <EmailSigningReadOnlyPage token={emailSigningToken}/>;');
 const authGate=app.indexOf("if(!user)return <AuthScreen/>");
 const profileGate=app.indexOf("if(profile===undefined)");
 assert.ok(directRoute>=0&&signerRoute>directRoute&&ownerRoute>signerRoute&&ownerRoute<authGate&&ownerRoute<profileGate,"direct payment signer and owner links must open the payment pane before generic login/profile gates");
 assert.ok(emailRoute>ownerRoute&&emailRoute<authGate,"previously issued emailSignToken invitations retain their compatibility route");
 assert.ok(app.includes("resolvePaymentSheetRoute(window.location.search)"));
 assert.ok(!paymentPage.includes("getMySignatureProfile"));
});

test("email-signature route parser recognises payer and payee links, rejects malformed tokens, and leaves ordinary signature tokens unchanged",()=>{
 const token="a".repeat(64);
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-owner.sheet_12345678"),{mode:"owner",ownerSheetId:"sheet_12345678"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1."+token),{mode:"signer",signerToken:"sheet_12345678.signer_1."+token});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1."+token+".extra"),{mode:"invalid"},"payment signing tokens with extra dot-separated material must not be accepted");
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-owner.invalid id"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1.short"),{mode:"invalid"});
 assert.equal(resolvePaymentEmailSigningRoute("ordinary-email-signature-token"),null);
});

test("payee signing requires verified email identity, not an IRPA Signature Profile",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const page=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 assert.ok(app.includes("return <EmailSigningReadOnlyPage token={emailSigningToken}/>"));
 assert.ok(page.includes("current.emailVerified!==true"));
 assert.ok(page.includes("auth.currentUser"));
 assert.ok(!page.includes("getMySignatureProfile"));
 assert.ok(page.includes("You do not need an IRPA Signature Profile"));
 assert.ok(page.includes("You are the payer/requester"));
 assert.ok(page.includes("You are the payee"));
 assert.ok(page.includes("registerWithEmail"));
 assert.ok(page.includes("Use another email address"));
});
