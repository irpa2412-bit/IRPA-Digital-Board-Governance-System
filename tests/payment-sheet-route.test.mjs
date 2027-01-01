import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePaymentEmailSigningRoute } from "../src/utils/paymentSheetEmailRoute.mjs";
import { resolvePaymentSheetRoute, buildPaymentRequesterRouteUrl } from "../src/utils/signature/paymentSheetRoute.mjs";

test("ordinary Signature Portal navigation keeps the existing workspace",()=>{
 assert.equal(resolvePaymentSheetRoute("?portal=Signature%20Platform"),null);
 assert.equal(resolvePaymentSheetRoute(""),null);
});

test("payment signer invitation selects only the authenticated signer page",()=>{
 assert.deepEqual(resolvePaymentSheetRoute("?paymentSignerToken=sheet.signer.invitation"),{
  mode:"signer",signerToken:"sheet.signer.invitation"
 });
});

test("Payment Sheet authoriser email links identify one document but never supply bearer authority",()=>{
 const secret="a".repeat(64);
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678"),{mode:"authoriser",sheetId:"sheet_12345678"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678."+secret),{mode:"authoriser",sheetId:"sheet_12345678"},"historic bearer suffixes are ignored and do not grant access");
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678.short"),{mode:"invalid"});
});

test("authoriser email identifiers use only the dedicated authenticated Payment Sheet route",()=>{
 const page=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 assert.match(page,/paymentSheetEmailRoute\.mjs/);
 assert.ok(page.includes("<PaymentSheetAuthoriserPage sheetId={route.sheetId}/>"),"the authoriser link opens the dedicated authenticated authoriser page");
 assert.doesNotMatch(page,/authoriserToken/,"the email entry page never forwards a bearer authoriser token");
});

test("Finance authorised Payment Sheets inbox remains directly visible in its portal",()=>{
 const page=readFileSync(new URL("../src/pages/PaymentSheetFinanceInbox.jsx",import.meta.url),"utf8");
 const financePortfolio=readFileSync(new URL("../src/pages/FinancePortfolio.jsx",import.meta.url),"utf8");
 assert.match(page,/data-irpa-no-collapse/,"the Finance handoff inbox must not be hidden behind a collapsed workspace pane");
 assert.match(page,/\/api\/payment-sheets\/finance-tasks/,"the box loads the authenticated Gateway Finance task queue");
 assert.ok(financePortfolio.includes("<PaymentSheetFinanceInbox/>"),"Finance Portfolio mounts the authorised Payment Sheet box in the approval view");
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
  assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-authoriser.sheet_12345678"),{mode:"authoriser",sheetId:"sheet_12345678"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1."+token),{mode:"signer",signerToken:"sheet_12345678.signer_1."+token});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1."+token+".extra"),{mode:"invalid"},"payment signing tokens with extra dot-separated material must not be accepted");
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-owner.invalid id"),{mode:"invalid"});
 assert.deepEqual(resolvePaymentEmailSigningRoute("irpa-payment-signer.sheet_12345678.signer_1.short"),{mode:"invalid"});
 assert.equal(resolvePaymentEmailSigningRoute("ordinary-email-signature-token"),null);
});

test("payee links remain login-free and authoriser links open through authenticated direct access",()=>{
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
 const signerBranch=payee.slice(payee.indexOf("if(signerToken){"),payee.indexOf("await auth.authStateReady?.()"));
 assert.ok(signerBranch.includes("/open"));
 assert.doesNotMatch(signerBranch,/Authorization:/,"the payee signer-token route does not attach a Firebase login token");
 assert.doesNotMatch(signerBranch,/password|loginWithEmail|loginWithGoogle/i,"the payee signer-token path does not request credentials");
 assert.match(authoriser,/Sign in and continue/i);
 assert.match(authoriser,/loginWithGoogle/,"Google sign-in returns to the same authoriser route");
 assert.match(authoriser,/loginWithEmail/,"the existing sign-in method remains available");
 assert.match(authoriser,/getMySignatureProfile/,"the saved profile signature is used");
 assert.doesNotMatch(authoriser,/<canvas/i,"authorisation does not accept a newly drawn signature");
 assert.match(authoriser,/CONFIRM MY SIGNATURE AND AUTHORIZE/);
 assert.match(authoriser,/Sign out/,"shared-device sign-out remains available");
 assert.match(authoriser,/ACCESS_DECLARATION_TEXT/);
 assert.match(authoriser,/authoriser\/access-declaration/);
 assert.ok(inbox.includes('sheetId?gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/open"'));
 assert.ok(payee.includes("Authorization:\"Bearer \"+idToken"),"the requester/owner collection still requires Firebase authentication");
});

test("payer confirmation provides a working handoff to the authenticated requester authorisation route",()=>{
 const sheetId="sheet_12345678";
 const url=buildPaymentRequesterRouteUrl(sheetId);
 const parsed=new URL(url,"https://irpa.invalid");
 assert.equal(parsed.searchParams.get("portal"),"Signature Platform");
 assert.deepEqual(resolvePaymentSheetRoute(parsed.search),{mode:"requester",sheetId});
 assert.throws(()=>buildPaymentRequesterRouteUrl("invalid"));
 const payer=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 const portal=readFileSync(new URL("../src/pages/SignaturePlatformWithUpload.jsx",import.meta.url),"utf8");
 assert.match(payer,/OPEN REQUESTER AUTHORISATION WORKFLOW/);
 assert.match(payer,/buildPaymentRequesterRouteUrl\(ownerSheetId\)/);
 assert.ok(portal.includes('route?.mode==="requester"'));
 assert.ok(portal.includes('<PaymentSheetRequesterPage sheetId={route.sheetId}/>'));
});

test("authoriser email delivery explicitly routes the selected approver to the authenticated signature page",()=>{
 const gateway=readFileSync(new URL("../drive-gateway/src/index.js",import.meta.url),"utf8");
 const emailRoute=readFileSync(new URL("../src/utils/paymentSheetEmailRoute.mjs",import.meta.url),"utf8");
 const emailPage=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 const authoriserPage=readFileSync(new URL("../src/pages/PaymentSheetAuthoriserPage.jsx",import.meta.url),"utf8");
 assert.match(gateway,/kind==="authoriser"/);
 assert.match(gateway,/Payment Sheet authorisation — your signature required/);
 assert.match(gateway,/Open the Payment Sheet authorisation page/);
 assert.match(emailRoute,/return \{mode:"authoriser",sheetId\}/);
 assert.match(emailPage,/<PaymentSheetAuthoriserPage sheetId=\{route\.sheetId\}\/>/);
 assert.match(authoriserPage,/CONFIRM MY SIGNATURE AND AUTHORIZE/);
 assert.match(authoriserPage,/getMySignatureProfile/);
 assert.match(authoriserPage,/authoriser\/open/);
 assert.doesNotMatch(authoriserPage,/emailSignToken.*authorise/i,"the email token routes to the page but never grants authorisation");
});


test("the Signature Portal exposes a persistent requester inbox with a row-scoped notification retry",()=>{
 const inbox=readFileSync(new URL("../src/pages/PaymentSheetRequesterInbox.jsx",import.meta.url),"utf8");
 const portal=readFileSync(new URL("../src/pages/SignaturePlatformWithUpload.jsx",import.meta.url),"utf8");
 assert.ok(inbox.includes("/api/payment-sheets/requester-tasks"));
 assert.ok(inbox.includes("/requester-notices/")&&inbox.includes("/retry"));
 assert.ok(inbox.includes("buildPaymentRequesterRouteUrl(task.id)"));
 assert.ok(portal.includes("<PaymentSheetRequesterInbox/>"),"the signed-in Signature Portal mounts the inbox without an emailed deep link");
});


test("selected Payment Sheet authority is server-bound before the displayed Shell role changes",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const switchStart=app.indexOf("const setSelectedAuthority=async authority=>{");
 const switchEnd=app.indexOf("// PR #1179 post-renewal repair activity",switchStart);
 assert.ok(switchStart>=0&&switchEnd>switchStart,"role switching uses the server-verified authority-session path");
 const switcher=app.slice(switchStart,switchEnd);
 assert.match(switcher,/await selectAccessAuthoritySession\(role\)/);
 assert.match(switcher,/session\?\.uid!==user\?\.uid\|\|session\?\.authorityRole!==role/);
 assert.match(app,/getAccessAuthoritySession\(\)/);
 assert.match(app,/<SignaturePlatformWithUpload selectedAuthority=\{selectedAuthority\}\/?>/);
});

test("Payment Sheet requester register hides the owner-only page for non-owner accounts without weakening Gateway ownership",()=>{
 const requester=readFileSync(new URL("../src/pages/PaymentSheetRequesterPage.jsx",import.meta.url),"utf8");
 const gateway=readFileSync(new URL("../drive-gateway/src/paymentSheet.mjs",import.meta.url),"utf8");
 assert.match(requester,/response\.status===403&&data\.code==="PAYMENT_SHEET_OWNER_REQUIRED"/);
 assert.match(requester,/if\(notOwner\)return null/);
 assert.match(gateway,/Only the authenticated payer may manage payment rows/);
});

test("authoriser and requester/oversight links are consumed after opening, while payee link handling remains unchanged",()=>{
 const email=readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
 const portal=readFileSync(new URL("../src/pages/SignaturePlatformWithUpload.jsx",import.meta.url),"utf8");
 assert.match(email,/route\?\.mode!=="authoriser"/);
 assert.match(email,/url\.searchParams\.delete\("emailSignToken"\)/);
 assert.match(portal,/url\.searchParams\.delete\(route\.mode==="requester"\?"paymentRequesterSheet":"paymentOversightSheet"\)/);
 assert.match(portal,/route\?\.mode==="signer"\)return <PaymentSheetSigningPage signerToken=/);
});

test("authoriser inbox and oversight reload with the currently selected, matching Gateway authority session",()=>{
 const inbox=readFileSync(new URL("../src/pages/PaymentSheetAuthorisationInbox.jsx",import.meta.url),"utf8");
 const oversight=readFileSync(new URL("../src/pages/PaymentSheetOversightPage.jsx",import.meta.url),"utf8");
 for(const source of [inbox,oversight]){
  assert.match(source,/getAccessAuthoritySession/);
  assert.match(source,/selectAccessAuthoritySession\(role\)/);
  assert.match(source,/x-irpa-access-session/);
 }
 assert.match(oversight,/selectedAuthority=\{selectedAuthority\}/);
});
