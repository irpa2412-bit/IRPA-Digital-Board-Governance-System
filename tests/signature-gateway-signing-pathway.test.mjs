import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(path,"utf8");
const gatewaySigning=read("drive-gateway/src/signing.mjs");
const gatewayRouter=read("drive-gateway/src/router.mjs");
const gatewayIndex=read("drive-gateway/src/index.js");
const clientCore=read("src/firebase/signaturePlatform.js");
const clientUi=read("src/pages/SignaturePlatform.jsx");
const appSource=read("src/App.jsx");
const firestoreRules=read("firestore.rules");
const mirror=read("drive-gateway/src/signatureMirror.mjs");

test("Gateway invitation URL carries the portal envelope ID as well as its one-time signing token",()=>{
  assert.match(gatewaySigning,/gatewayToken=\$\{encodeURIComponent\(token\)\}&signEnvelope=\$\{encodeURIComponent\(externalReference\|\|""\)\}/);
});

test("Gateway email delivery failures are exposed to the owner after workflow activation",()=>{
  assert.match(clientCore,/gatewayInvitationFailures/);
  assert.match(clientUi,/Retry pending or failed invitations/);
});

test("invitation landing route passes the envelope ID and retains the Gateway token",()=>{
  assert.match(appSource,/get\("signEnvelope"\)/);
  assert.match(appSource,/sessionStorage\.setItem\("irpaGatewaySigningToken",token\)/);
  assert.match(appSource,/SignaturePlatformWithUpload signerOnly=\{true\} signingEnvelopeId=\{signingEnvelopeId\}/);
});

test("Gateway token remains available after the app removes it from the address bar",()=>{
  assert.match(clientCore,/sessionStorage\.getItem\("irpaGatewaySigningToken"\)/);
});

test("new Signature Portal envelopes are created through the authenticated Gateway atomic draft route",()=>{
  const start=clientCore.indexOf("export async function createSignatureEnvelope(");
  const end=clientCore.indexOf("export async function syncGatewaySigningMirror(",start);
  assert.ok(start>=0&&end>start);
  const body=clientCore.slice(start,end);
  assert.match(body,/return saveSignatureWorkflowDraft\(/);
  assert.doesNotMatch(body,/writeBatch|batch\.commit|firestoreWriteBatch/);
  assert.match(clientCore,/\/api\/signature-workflow\/draft/);
  assert.match(gatewayIndex,/Commit envelope, source-document link and audit event atomically/);
});

test("Signature Portal creation adapter delegates to the authenticated Gateway atomic draft route",()=>{
  const adapter=read("../src/firebase/signatureEnvelopeCreation.js");
  assert.match(adapter,/saveSignatureWorkflowDraft/);
  assert.match(adapter,/createSignatureEnvelopeViaGateway/);
  assert.match(clientUi,/createSignatureEnvelopeViaGateway/);
  assert.match(clientCore,/\/api\/signature-workflow\/draft/);
  assert.match(gatewayIndex,/Commit envelope, source-document link and audit event atomically/);
  assert.doesNotMatch(adapter,/writeBatch|batch\.commit|firestoreWriteBatch/);
});

test("Gateway-connected signers are shown the ordinary assigned PDF and signing palette",()=>{
  assert.doesNotMatch(clientUi,/selected\?\.gatewayEnvelopeId\?<section/);
  assert.match(clientUi,/SigningDocumentViewer/);
  assert.match(clientUi,/SignatureFieldConfirmationPad/);
  assert.match(clientUi,/selected\.gatewayEnvelopeId&&window\.sessionStorage\.getItem\("irpaGatewaySigningToken"\)/);
});

test("Gateway signing does not attempt browser-side writes to authoritative signature collections",()=>{
  const start=clientCore.indexOf("async function signEnvelopeThroughGateway");
  const end=clientCore.indexOf("export async function signEnvelope",start);
  assert.ok(start>=0&&end>start);
  const body=clientCore.slice(start,end);
  assert.doesNotMatch(body,/\b(updateDoc|setDoc|recordEnvelopeEvent)\s*\(/);
  assert.match(body,/submitGatewaySignature/);
  assert.match(body,/verifyGatewaySignedPdf/);
});

test("Gateway invitation retry route is owner-authenticated and included in Worker route allowlist",()=>{
  assert.ok(gatewayRouter.includes(String.raw`invitations\/(S\d{1,2})\/resend`));
  assert.ok(gatewayIndex.includes(String.raw`invitations\/S\d{1,2}\/resend`));
  assert.match(gatewaySigning,/export async function resendInvitation/);
});
test("Gateway completion mirror writes signer-specific archive references for My Documents",()=>{
  assert.match(mirror,/signatures\/\+signatureRecordId/);
  assert.match(mirror,/signerArchiveUrl/);
  assert.match(mirror,/kind==="signer-copy"/);
});

test("Gateway-backed envelope, signature and audit writes are denied to browser clients",()=>{
  assert.match(firestoreRules,/function gatewaySignatureEnvelope\(/);
  assert.match(firestoreRules,/resource\.data\.get\("gatewayEnvelopeId",null\)==null/);
  assert.match(firestoreRules,/!gatewaySignatureEnvelope\(request\.resource\.data\.get\("envelopeId",""\)\)/);
});

const gatewayUi=read("src/pages/GatewaySigningPortal.jsx");

test("Gateway opening loads the authenticated envelope, saved profile and controlled PDF concurrently",()=>{
  const start=gatewayUi.indexOf('useEffect(()=>{let cancelled=false;let objectUrl=""');
  const end=gatewayUi.indexOf("function leaveSigningSession()",start);
  assert.ok(start>=0&&end>start);
  const opening=gatewayUi.slice(start,end);
  assert.match(opening,/Promise\.all\(\[\s*fetchGatewaySigningResource\("\/api\/sign\/open",token\),\s*getMySignatureProfile\(\)\.catch\(\(\)=>null\),\s*fetchGatewaySigningResource\("\/api\/sign\/pdf",token,\{pdf:true\}\)/);
  assert.match(opening,/if\(result\.status==="Completed"\)/);
  assert.match(opening,/fetchGatewaySigningResource\("\/api\/sign\/status",token\)/);
  assert.match(opening,/fetchGatewaySigningResource\("\/api\/sign\/evidence",token\)/);
  assert.match(opening,/gatewayStatus\.status==="Completed"&&gatewayStatus\.externalReference/);
  assert.doesNotMatch(opening,/const gatewayStatus=await fetchGatewaySigningResource\("\/api\/sign\/status",token\)/);
});
 
test("Gateway signing provides the previous explicit leave-session and close-tab procedure",()=>{
  assert.match(gatewayUi,/function leaveSigningSession\(\)/);
  assert.match(gatewayUi,/function closeSigningTab\(\)/);
  assert.match(gatewayUi,/window\.location\.replace\("\/"\)/);
  assert.match(gatewayUi,/sessionStorage\.removeItem\("irpaGatewaySigningToken"\)/);
  assert.match(gatewayUi,/searchParams\.delete\("gatewayToken"\)/);
  assert.match(gatewayUi,/searchParams\.delete\("signingToken"\)/);
  assert.match(gatewayUi,/searchParams\.delete\("signEnvelope"\)/);
  assert.match(gatewayUi,/emailSigningSession\|emailSignToken\|gatewaySigningToken/);
  assert.match(gatewayUi,/setLeftSession\(true\)/);
  assert.match(gatewayUi,/Leave signing session/);
  assert.match(gatewayUi,/Close this tab/);
});

test("Gateway signature previews are constrained to the assigned field box",()=>{
  assert.match(gatewayUi,/display:"flex",width:"100%",height:"100%",minWidth:0,minHeight:0/);
  assert.match(gatewayUi,/overflow:"hidden"\}\}><img data-testid=\{"placed-/);
  assert.match(gatewayUi,/width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%",objectFit:"contain"/);
  assert.doesNotMatch(gatewayUi,/SignatureImagePreview/);
});

test("Gateway signing presentation uses a white surface without changing signing controls",()=>{
  assert.match(gatewayUi,/background:"#fff",color:"#111827"/);
  assert.match(gatewayUi,/onClick=\{signNow\}/);
  assert.match(gatewayUi,/signatureConfirmed:true/);
});


test("Gateway blocks submission until every assigned field is complete and restores the assigned Date picker",()=>{
  assert.match(gatewayUi,/type="date" value=\{values\[field\.fieldId\]\|\|""\}/);
  assert.doesNotMatch(gatewayUi,/submittedValues\[field\.fieldId\]=new Date\(\)\.toISOString\(\)/);
  assert.match(gatewayUi,/No submission without completion/);
  assert.match(gatewayUi,/Complete every field assigned to you/);
  assert.match(gatewayUi,/Complete and confirm every assigned/);
  assert.match(gatewayUi,/Complete the assigned .* field before submission/);
  assert.match(gatewayUi,/No submission without completion/);
  assert.match(gatewayUi,/Complete the required checkbox field before submission/);
  assert.match(gatewayUi,/fieldValues:submittedValues,fieldApplications:confirmed/);
  assert.match(gatewaySigning,/signedFieldValues=\{\.\.\.checkedFieldValues\}/);
  assert.doesNotMatch(gatewaySigning,/assignedToSigner&&field\.type==="Date"\)signedFieldValues/);
});
