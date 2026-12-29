import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
 fix/payment-bearer-full-document-lifecycle-20261228
import { resolvePaymentSheetRoute, resolvePaymentEmailSigningRoute } from "../src/pages/paymentSheetEmailRoute.mjs";

import { resolvePaymentEmailSigningRoute } from "../src/utils/paymentSheetEmailRoute.mjs";
import { resolvePaymentSheetRoute } from "../src/utils/signature/paymentSheetRoute.mjs";
 main

test("ordinary Signature Portal navigation keeps the existing workspace",()=>{
 assert.equal(resolvePaymentSheetRoute("?portal=Signature%20Platform"),null);
 assert.equal(resolvePaymentSheetRoute(""),null);
});

test("payment signer invitation selects only the authenticated signer page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=sheet.signer.invitation"),{
  mode:"signer",signerToken:"sheet.signer.invitation"
 });
});

 fix/payment-bearer-full-document-lifecycle-20261228
test("payment authoriser invitation selects its authenticated authoriser page",()=>{

test("Payment Sheet authoriser email links identify one document but never supply bearer authority",()=>{
 main
 const secret="a".repeat(64);
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678"),{mode:"authoriser",sheetId:"sheet_12345678"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678."+secret),{mode:"authoriser",sheetId:"sheet_12345678"},"historic bearer suffixes are ignored and do not grant access");
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678.short"),{mode:"invalid"});
});

 fix/payment-bearer-full-document-lifecycle-20261228
test("Implementer and Finance delivery invitations are item-scoped and distinct from signer or authoriser links",()=>{
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-delivery.sheet_12345678.row-one"),{mode:"delivery",sheetId:"sheet_12345678",documentId:"row-one"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-finance-compiled.sheet_12345678"),{mode:"delivery",sheetId:"sheet_12345678",documentId:"compiled"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-delivery.sheet_12345678"),{mode:"invalid"});
});

test("authoriser email identifiers use only the dedicated authenticated Payment Sheet route",()=>{
 const page=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 assert.match(page,/paymentSheetEmailRoute\.mjs/);
 assert.ok(page.includes("<PaymentSheetAuthoriserPage sheetId={route.sheetId}/>"),"the authoriser link opens the dedicated authenticated authoriser page");
 assert.doesNotMatch(page,/authoriserToken/,"the email entry page never forwards a bearer authoriser token");
});

test("Finance authorised Payment Sheets inbox remains directly visible in its portal",()=>{
 const page=readFileSync(new URL("../src/pages/PaymentSheetFinanceInbox.jsx",import.meta.url),"utf8");
 assert.match(page,/data-irpa-no-collapse/,"the Finance handoff inbox must not be hidden behind a collapsed workspace pane");
});
 main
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
  assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678"),{mode:"authoriser",sheetId:"sheet_12345678"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1."+token),{mode:"signer",signerToken:"sheet_12345678.signer_1."+token});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1."+token+".extra"),{mode:"invalid"},"payment signing tokens with extra dot-separated material must not be accepted");
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-owner.invalid id"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1.short"),{mode:"invalid"});
 assert.equal(resolvePaymentEmailSigningRoute("ordinary-email-signature-token"),null);
});

 fix/payment-bearer-full-document-lifecycle-20261228
test("payee invitation remains email-link based while authoriser requires Firebase sign-in and current authority",()=>{

test("payee links remain login-free and authoriser links open through authenticated direct access",()=>{
 main
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const emailPage=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 const payee=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 const authoriser=readFileSync(new URL("../src/pages/PaymentSheetAuthoriserPage.jsx",import.meta.url),"utf8");
 const inbox=readFileSync(new URL("../src/pages/PaymentSheetAuthorisationInbox.jsx",import.meta.url),"utf8");
 assert.ok(app.includes("return <EmailSigningReadOnlyPage token={emailSigningToken}/>"));
 assert.ok(emailPage.includes('route?.mode==="signer"'));
 assert.ok(emailPage.includes('route?.mode==="authoriser"'));
 assert.ok(emailPage.includes('<PaymentSheetAuthoriserPage sheetId={route.sheetId}/>'));
 assert.ok(payee.includes('if(signerToken){'));
 assert.ok(payee.includes('headers:{"X-Payment-Session":activeSession'));
 assert.ok(!payee.includes("getMySignatureProfile"));
 fix/payment-bearer-full-document-lifecycle-20261228
 assert.ok(authoriser.includes("/authoriser/open"));
 assert.ok(authoriser.includes("X-Payment-Session"));
 assert.ok(authoriser.includes('signature:{type:"drawn"'));
 assert.ok(authoriser.includes("firebase/auth"));
 assert.ok(authoriser.includes("onAuthStateChanged"));
 assert.ok(authoriser.includes("loginWithEmail"));
 assert.ok(authoriser.includes("Authorization:"));
 assert.ok(payee.includes("if(ownerSheetId)"));

 const signerBranch=payee.slice(payee.indexOf("if(signerToken){"),payee.indexOf("await auth.authStateReady?.()"));
 assert.ok(signerBranch.includes("/open"));
 assert.doesNotMatch(signerBranch,/Authorization:/,"the payee signer-token route does not attach a Firebase login token");
 assert.doesNotMatch(signerBranch,/password|loginWithEmail|loginWithGoogle/i,"the payee signer-token path does not request credentials");
 assert.match(authoriser,/Sign in and continue/i);
 assert.match(authoriser,/ACCESS_DECLARATION_TEXT/);
 assert.match(authoriser,/authoriser\/access-declaration/);
 assert.ok(inbox.includes('sheetId?gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/open"'));
 main
 assert.ok(payee.includes("Authorization:\"Bearer \"+idToken"),"the requester/owner collection still requires Firebase authentication");
});

test("authoriser invitation is single-use after authenticated redemption and authoriser gets full signed PDF",()=>{
 const service=readFileSync(new URL("../drive-gateway/src/paymentSheet.mjs",import.meta.url),"utf8");
 const router=readFileSync(new URL("../drive-gateway/src/paymentSheetRouter.mjs",import.meta.url),"utf8");
 const authoriser=readFileSync(new URL("../src/pages/PaymentSheetAuthoriserPage.jsx",import.meta.url),"utf8");
 const signer=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 const dispatch=service.slice(service.indexOf("async dispatchInvitations"),service.indexOf("async replaceSignerInvitation"));
 const openAuthoriser=service.slice(service.indexOf("async openAuthoriser"),service.indexOf("async authoriserSessionIdentity"));
 const openSigner=service.slice(service.indexOf("async openSigner"),service.indexOf("async signerCopyForSession"));
 const signRow=service.slice(service.indexOf("async signPaymentRow"),service.indexOf("async requesterSignedDocument"));
 assert.match(dispatch,/WAITING_FOR_PAYEE_SIGNATURE/);
 assert.doesNotMatch(dispatch,/kind:"authoriser"/,"authoriser is not emailed at dispatch");
 assert.match(signRow,/kind:"authoriser-signed-payee"/,"each completed payee signature triggers authoriser delivery");
 assert.match(openAuthoriser,/String\(record\.authoriserTokenStatus\|\|""\)\s*!==\s*"issued"/);
 assert.doesNotMatch(openAuthoriser,/\["issued","opened"\]/);
 assert.match(openAuthoriser,/record\.authoriserTokenStatus\s*=\s*"opened"/);
 assert.match(openAuthoriser,/PAYMENT_SHEET_AUTHORISER_LINK_REDEEMED/);
 assert.doesNotMatch(openAuthoriser,/15\*60\*1000|authoriserTokenExpiresAt/);
 assert.match(openSigner,/emailLinkStatus==="redeemed"\?"opened"/);
 assert.match(openSigner,/9999-12-31/,"existing unsigned invitation expiry is extended on successful bearer open");
 assert.match(router,/authoriser.*document/);
 assert.match(router,/resolvePaymentSheetAuthoriserUid\(assignedUid\)/);
 assert.match(authoriser,/Complete signed payment sheet/);
 assert.match(authoriser,/authoriser\/document\.pdf/);
 assert.doesNotMatch(authoriser,/history\.replaceState/);
 assert.doesNotMatch(signer,/history\.replaceState/);
 assert.doesNotMatch(service,/authoriserTokenSecretForDelivery/,"raw authoriser bearer secrets are never persisted");
 assert.match(service,/recipientDeliveryStatuses/,"approved rows are distributed to named Implementer and assigned Finance recipients");
 assert.match(service,/financeCompiledPdf/,"Finance receives the final compiled authorised pages");
 assert.match(router,/deliveryMatch/,"recipient document delivery is item scoped");
 assert.match(router,/financeCompiledMatch/,"compiled Finance delivery is item scoped");
 assert.match(service,/currentFinanceAttendantForRecord/,"Finance identity is re-resolved from the active register by UID");

});
