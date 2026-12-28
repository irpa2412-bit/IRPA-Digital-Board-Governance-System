import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePaymentEmailSigningRoute } from "../src/utils/paymentSheetEmailRoute.mjs";
import { resolvePaymentSheetRoute, resolvePaymentEmailSigningRoute as resolveLegacySharedPaymentEmailSigningRoute } from "../src/utils/signature/paymentSheetRoute.mjs";

test("ordinary Signature Portal navigation keeps the existing workspace",()=>{
 assert.equal(resolvePaymentSheetRoute("?portal=Signature%20Platform"),null);
 assert.equal(resolvePaymentSheetRoute(""),null);
});

test("payment signer invitation selects only the authenticated signer page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=sheet.signer.invitation"),{
  mode:"signer",signerToken:"sheet.signer.invitation"
 });
});

test("legacy payment authoriser bearer invitations fail closed and select no signing page",()=>{
 const secret="a".repeat(64);
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678."+secret),{mode:"invalid"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678.short"),{mode:"invalid"});
 assert.deepEqual(resolveLegacySharedPaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678."+secret),{mode:"invalid"});
 assert.deepEqual(resolveLegacySharedPaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678.short"),{mode:"invalid"});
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


test("payment links use the ordinary email-signature entrypoint before general auth and profile checks",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const page=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 const paymentPage=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 const emailRoute=app.indexOf('const emailSigningToken=params.get("emailSignToken");if(emailSigningToken)return <EmailSigningReadOnlyPage token={emailSigningToken}/>');
 const authGate=app.indexOf("if(!user)return <AuthScreen/>");
 const profileGate=app.indexOf("if(profile===undefined)");
 assert.ok(emailRoute>=0&&emailRoute<authGate&&emailRoute<profileGate,"payment invitations must reuse the ordinary email-signature entrypoint before generic login/profile gates");
 assert.doesNotMatch(app,/paymentSignerToken|paymentOwnerSheet/,"the shared App entrypoint is not changed for payment-specific query parameters");
 assert.match(page,/resolvePaymentEmailSigningRoute\(token\)/);
 assert.match(page,/PaymentSheetSigningPage signerToken=/);
 assert.match(page,/PaymentSheetSigningPage ownerSheetId=/);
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

test("payee email links remain scoped while legacy authoriser links cannot bypass sign-in",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const emailPage=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 const payee=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 const authoriser=readFileSync(new URL("../src/pages/PaymentSheetAuthoriserPage.jsx",import.meta.url),"utf8");
 assert.ok(app.includes("return <EmailSigningReadOnlyPage token={emailSigningToken}/>"));
 assert.ok(emailPage.includes('route?.mode==="signer"'));
 assert.ok(emailPage.includes('route?.mode==="invalid"'));
 assert.ok(payee.includes('if(signerToken){'));
 assert.ok(payee.includes('headers:{"X-Payment-Session":activeSession'));
 assert.ok(!payee.includes("getMySignatureProfile"));
 assert.match(authoriser,/requires sign-in/i);
 assert.match(authoriser,/Gateway verifies your account/i);
 assert.doesNotMatch(emailPage,/PaymentSheetAuthoriserPage/,"authoriser bearer links are not routed to a no-login authoriser page");
 assert.ok(payee.includes("Authorization:\"Bearer \"+idToken"),"the requester/owner collection still requires Firebase authentication");
});
