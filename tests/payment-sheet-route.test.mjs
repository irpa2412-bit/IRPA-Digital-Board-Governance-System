import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePaymentEmailSigningRoute } from "../src/utils/paymentSheetEmailRoute.mjs";
import { resolvePaymentSheetRoute, buildPaymentRequesterRouteUrl, shouldOpenPaymentSheetRequesterEntry } from "../src/utils/signature/paymentSheetRoute.mjs";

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
 assert.ok(page.includes('<PaymentSheetAuthoriserPage sheetId={route.sheetId} onDocumentOpened={onAuthoriserOpened} onExit={onExit}/>'),"the authoriser link opens the dedicated authenticated authoriser page and exposes optional route lifecycle callbacks");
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
 const tokenState=app.indexOf('const [emailSigningToken,setEmailSigningToken]=useState(()=>params.get("emailSignToken")||"");');
 const activeToken=app.indexOf('const activeEmailSigningToken=emailSigningToken||params.get("emailSignToken");');
 const consumeLink=app.indexOf("const consumeEmailSigningLink=useCallback(");
 const emailRoute=app.indexOf("if(activeEmailSigningToken)return <EmailSigningReadOnlyPage");
 const authGate=app.indexOf("if(!user)return <AuthScreen/>");
 const profileGate=app.indexOf("if(profile===undefined)");
 assert.ok(tokenState>=0&&activeToken>=0&&consumeLink>=0&&emailRoute>=0&&emailRoute<authGate&&emailRoute<profileGate,"the shared shell retains the email token and routes the authoriser before generic login/profile gates");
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
 assert.ok(app.includes('if(activeEmailSigningToken)return <EmailSigningReadOnlyPage token={activeEmailSigningToken} onAuthoriserOpened={consumeEmailSigningLink} onExit={closeEmailSigningLink}/>'),"the shared shell retains the emailed authoriser route through authentication");
 assert.ok(emailPage.includes('route?.mode==="signer"'));
 assert.ok(emailPage.includes('route?.mode==="authoriser"'));
 assert.ok(emailPage.includes('<PaymentSheetAuthoriserPage sheetId={route.sheetId} onDocumentOpened={onAuthoriserOpened} onExit={onExit}/>'));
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


test("authenticated requester deep links bypass only the application-shell authority selector",()=>{
 const search="?portal=Signature%20Platform&paymentRequesterSheet=PAY-fa164898-0ef2-474c-8a05-0022ff69297b";
 const context={user:{uid:"requester-uid"},profile:{uid:"requester-uid",authorizationType:"member"},invitationState:null};
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search,context),true,
  "a signed-in registered requester must reach the requester route without choosing an unrelated operating authority");
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search,{...context,user:null}),false,
  "Firebase authentication remains mandatory");
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search,{...context,profile:null}),false,
  "the application profile must finish resolving before the requester route mounts");
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search,{...context,profile:{authorizationType:"signer"}}),false,
  "external signer sessions cannot be redirected into the requester workflow");
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search,{...context,invitationState:"PASSWORD_SETUP_PENDING"}),false,
  "pending invitation activation retains its dedicated completion path");
 assert.equal(shouldOpenPaymentSheetRequesterEntry("?paymentOwnerSheet=PAY-fa164898-0ef2-474c-8a05-0022ff69297b",context),false,
  "owner collection links do not enter the requester route");
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search+"&paymentOwnerSheet=PAY-fa164898-0ef2-474c-8a05-0022ff69297b",context),false,
  "ambiguous payment routes fail closed");
 assert.equal(shouldOpenPaymentSheetRequesterEntry(search+"&gatewayToken=explicit-signing-token",context),false,
  "an explicit Gateway signing invitation keeps its own route");
});

test("the root application dispatches requester deep links before mounting the authority-gated Shell",()=>{
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 const accessDenied=app.indexOf("if(!profile)return <AccessDenied");
 const requesterDispatch=app.indexOf("if(shouldOpenPaymentSheetRequesterEntry(window.location.search,{user,profile,invitationState}))return <SignaturePlatformWithUpload/>;");
 const gatewaySigningDispatch=app.indexOf("if(gatewaySigningToken)return <GatewaySigningPortal token={gatewaySigningToken}/>");
 const shellDispatch=app.indexOf("return <Shell buttonFeedback=");
 assert.ok(accessDenied>=0&&requesterDispatch>accessDenied,
  "requester routing occurs only after successful Firebase authentication and profile resolution");
 assert.ok(gatewaySigningDispatch>requesterDispatch&&shellDispatch>requesterDispatch,
  "a requester return link mounts the Signature Portal directly before the Shell can display its authority-selection gate");
 assert.ok(app.includes('import {shouldOpenPaymentSheetRequesterEntry} from "./utils/signature/paymentSheetRoute.mjs";'));
 assert.ok(app.includes("const authoritySelectionRequired=!meetingInviteSession&&!sessionAdministrator&&authorityCategories.length>0&&!selectedAuthority;"),
  "the general operating-authority gate remains in place for normal application navigation");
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
 assert.ok(portal.includes('<PaymentSheetRequesterPage sheetId={route.sheetId} onRegisterOpened={consumeRequesterRoute} onClose={closeRequesterRoute}/>'));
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
 assert.match(emailPage,/<PaymentSheetAuthoriserPage sheetId=\{route\.sheetId\} onDocumentOpened=\{onAuthoriserOpened\} onExit=\{onExit\}\/>/);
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


test("authoriser link establishes the selected Employee Register authority and forwards its session to every protected Gateway action",()=>{
 const page=readFileSync(new URL("../src/pages/PaymentSheetAuthoriserPage.jsx",import.meta.url),"utf8");
 assert.ok(page.includes("resolveAuthenticatedLoginContext()"),"authority choices come from the authenticated Gateway login-context resolver");
 assert.ok(page.includes('entry?.source||"").trim()==="Employee Register"'),"only verified Employee Register appointments are offered");
 assert.ok(page.includes("selectAccessAuthoritySession(selectedAuthorityRole)"),"the selected role is established as a server-bound authority session");
 assert.ok(page.includes("getAccessAuthoritySession()"),"an existing ED/delegate session can be resumed");
 assert.ok(page.includes("x-irpa-access-session"),"the session is passed to Gateway requests");
 assert.ok(page.includes("onDocumentOpened?.()"),"the email-link URL is consumed only after the same signed document is successfully opened");
 assert.ok(page.includes('Selected authority: <strong>{selectedAuthorityRole')&&page.includes("authorityProfileName"),"the profile header reflects the selected Employee Register capacity");
 assert.ok(page.includes("Continue with selected authority"),"a manual choice remains available when multiple eligible authorities need disambiguation");
 assert.ok(page.includes("Gateway login and authority confirmation"),"the issued authoriser link presents the Gateway confirmation step");
 assert.ok(page.includes("selectAccessAuthoritySession(preferredRole)"),"the Gateway automatically confirms the established ED or single eligible authority after login");
 assert.ok(page.includes("Gateway login and current authority confirmed"),"the same invitation proceeds only after Gateway session confirmation");
});

test("non-owner requester links stay isolated from ED authorisation and do not expose the requester register",()=>{
 const page=readFileSync(new URL("../src/pages/PaymentSheetRequesterPage.jsx",import.meta.url),"utf8");
 assert.ok(page.includes('data.code==="PAYMENT_SHEET_OWNER_REQUIRED"'));
 assert.ok(page.includes("This secure link opens the requester register only"),"a non-owner sees a requester-specific access explanation");
 assert.ok(page.includes("It does not open the Executive Director or ED-delegate authorisation declaration"),"a requester link cannot silently redirect into ED authorisation");
 assert.ok(!page.includes('window.location.replace("/")'),"a non-owner is not redirected into the ordinary portal where ED authorisation may open");
 assert.ok(page.includes("if(notRequester)return null"),"the requester register is not rendered for another user's sheet");
 const portal=readFileSync(new URL("../src/pages/SignaturePlatformWithUpload.jsx",import.meta.url),"utf8");
 assert.ok(portal.includes('url.searchParams.delete("paymentRequesterSheet")'));
 assert.ok(portal.includes('url.searchParams.delete("portal")'),"a consumed requester deep link does not survive into the next normal login");
});


test("requester register Close returns to the Signature Portal without changing the sheet",()=>{
 const portal=readFileSync(new URL("../src/pages/SignaturePlatformWithUpload.jsx",import.meta.url),"utf8");
 const page=readFileSync(new URL("../src/pages/PaymentSheetRequesterPage.jsx",import.meta.url),"utf8");
 assert.ok(portal.includes("const [route,setRoute]=useState(()=>resolvePaymentSheetRoute(window.location.search))"));
 assert.ok(portal.includes("const closeRequesterRoute=useCallback(()=>{consumeRequesterRoute();setRoute(null);},[consumeRequesterRoute])"));
 assert.ok(portal.includes("<PaymentSheetRequesterPage sheetId={route.sheetId} onRegisterOpened={consumeRequesterRoute} onClose={closeRequesterRoute}/>"));
 assert.ok(page.includes('aria-label="Close Payment Sheet requester register"'));
 assert.ok(page.includes("onClick={()=>onClose?.()}"),"Close only dismisses the view through its parent callback");
});

test("the requester return inbox exposes the shared workspace Collapse ribbon",()=>{
 const inbox=readFileSync(new URL("../src/pages/PaymentSheetRequesterInbox.jsx",import.meta.url),"utf8");
 const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
 assert.ok(inbox.includes('aria-label="Payment Sheet requester inbox"'));
 assert.ok(inbox.includes(">Returned signed Payment Sheets</h2>"));
 assert.ok(!inbox.includes('data-irpa-no-collapse="true"'),"the requester return section must not opt out of the shared pane controller");
 assert.ok(app.includes('section[aria-label]'),"the shared pane selector recognises the labelled requester section");
 assert.ok(app.includes('bar.dataset.irpaPaneCollapseRibbon = "true"'),"the shared controller injects its collapse ribbon");
 assert.ok(app.includes('button.textContent = collapsed ? "EXPAND" : "COLLAPSE"'),"the shared ribbon exposes the Collapse/Expand control");
});
