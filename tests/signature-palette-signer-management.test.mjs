import test from "node:test";
import "../drive-gateway/tests/payment-sheet-authorisation-flow.test.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";

const source=fs.readFileSync("src/pages/SignaturePlatform.jsx","utf8");
const uploadSource=fs.readFileSync("src/pages/SignaturePlatformWithUpload.jsx","utf8");

test("palette field placement assigns new fields to the active signer, including an owner-only workflow",()=>{
  assert.match(source,/const addAt=\(type,x=50,y=20\)=>\{if\(!pdf\|\|pageError\)/);
  assert.match(source,/makeField\(type,fields\.length,selectedAssigneeUid,pageNum\)/);
  assert.match(source,/<PDFDesigner\b[\s\S]*?recipients=\{workflowRecipients\}[\s\S]*?ownerSigner=\{ownerSigningEnabled\?documentOwner:null\}/);
});

test("document owner can be explicitly enabled and assigned signature fields",()=>{
  assert.ok(source.includes('checked={ownerSigningEnabled}'));
  assert.ok(source.includes('data-owner-signature-placement="true"'));
  assert.ok(source.includes('addOwnerSignatureAt'));
  assert.ok(source.includes('if(ownerSigningEnabled&&!fields.some'));
});

test("palette roll-down exposes signer removal while protecting the document owner",()=>{
  assert.ok(source.includes('data-testid="palette-signer-management"'));
  assert.ok(source.includes('data-testid={"palette-remove-signer-"+r.uid}'));
  assert.ok(source.includes('onRemoveSigner={removeSigner}'));
  assert.match(source,/function removeSigner\(uid\)\{if\(!uid\|\|uid===documentOwner\.uid\)return/);
  assert.match(source,/setFields\(prev=>prev\.map\(f=>f\.signerUid===uid\?\{\.\.\.f,signerUid:""\}:f\)\)/);
});

test("removing an assigned signer leaves their fields explicitly unassigned for reassignment",()=>{
  assert.ok(source.includes('Their fields are now unassigned and can be reassigned in the palette.'));
  assert.ok(source.includes('Assign every field to the document owner or an assigned signer before creating the envelope.'));
});


test("participants are added once and selected directly from the palette for field placement",()=>{
  assert.ok(source.includes('PEOPLE & FIELD ASSIGNMENT'));
  assert.ok(source.includes('onAddSigner={addSigner}'));
  assert.ok(source.includes('Assign fields to this person'));
  assert.ok(source.includes('FIELDS ON THIS DOCUMENT'));
  assert.match(source,/const duplicate=registered\?recipients\.find\(x=>x\.uid===registered\.uid\):null;/);
  assert.ok(source.includes('Only collapse the same registered UID. Separate email-link people may share a mailbox.'));
  assert.ok(source.includes('The existing responsibility was selected; no duplicate was created.'));
});


test("signature palette contrast overrides are scoped to the Signature Portal wrapper",()=>{
  assert.ok(uploadSource.includes('import "../utils/signature/signature-portal.css";'));
  assert.ok(uploadSource.includes('className="signature-portal-scope"'));
  const styles=fs.readFileSync("src/utils/signature/signature-portal.css","utf8");
  assert.match(styles,/signature-portal-scope \.signature-field-palette small[\s\S]*?color: #cbd5e1 !important;[\s\S]*?opacity: 1 !important;/);
  assert.match(styles,/signature-portal-scope \.signature-field-palette input::placeholder[\s\S]*?color: #cbd5e1 !important;/);
  assert.match(styles,/signature-portal-scope \.signature-field-palette button:disabled[\s\S]*?background: #334155 !important;/);
  assert.match(styles,/signature-portal-scope \.signature-confidential-payment-workspace[\s\S]*?background: #fff7ed;/);
});


test("the structured Payment Sheet is the payment-specific palette exposed in Signature Portal",()=>{
  assert.ok(uploadSource.includes('import StructuredPaymentSheetPalette from "./StructuredPaymentSheetPalette";'));
  assert.ok(uploadSource.includes("<StructuredPaymentSheetPalette declarationAccepted={declarationAccepted} declarationAcceptedAt={declarationAcceptedAt}/>"));
  assert.ok(!uploadSource.includes("ConfidentialPaymentSheetPalette"));
  assert.ok(!uploadSource.includes("existing-pdf-confidential-workflow"));
  assert.ok(!uploadSource.includes("showLegacyPaymentWorkflow"));
  assert.ok(!uploadSource.includes("payment-sheet-assigner-masking"));
  const palette=fs.readFileSync("src/pages/StructuredPaymentSheetPalette.jsx","utf8");
  assert.ok(palette.includes('data-payment-sheet-palette="structured"'));
  assert.ok(palette.includes('background:"var(--panel, #fff)"'),"preserve the original Payment Sheet entry-pane background");
  assert.ok(!palette.includes('color:"var(--text)"'),"do not change the existing Payment Sheet entry-pane foreground");
  assert.ok(!palette.includes("authoriserEmail"),"the requester selects an authoriser only after signed payee records return");
  assert.ok(palette.includes("SEND FOR AUTHORIZATION"),"the requester explicitly sends the returned signed record for authorisation");
  assert.ok(palette.includes("/api/payment-sheets/structured"));
  assert.ok(!palette.includes("sourceUrl="));
  assert.ok(!palette.includes("maskingRegion"));
});

test("authoriser nomination starts in the Payment Sheet entry pane and reassignment remains available in the requester owner link",()=>{
 const palette=fs.readFileSync("src/pages/StructuredPaymentSheetPalette.jsx","utf8");
 const requesterPage=fs.readFileSync("src/pages/PaymentSheetRequesterPage.jsx","utf8");
 assert.ok(!palette.includes("authoriserEmail"),"the requester selects the ED or active ED delegate after payee signing");
 assert.ok(palette.includes("SEND FOR AUTHORIZATION"));
 assert.ok(requesterPage.includes("record.canReassignAuthoriser"),"authoriser selection is available in the requester register after a payee signs");
 assert.ok(requesterPage.includes('Replacement Payment Sheet authoriser email'));
 assert.ok(requesterPage.includes('/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser'));
});

test("the single Signature Portal declaration gate precedes the Payment Sheet sender fields",()=>{
 const upload=fs.readFileSync("src/pages/SignaturePlatformWithUpload.jsx","utf8");
 const palette=fs.readFileSync("src/pages/StructuredPaymentSheetPalette.jsx","utf8");
 const declaration=upload.indexOf('data-testid="signature-type-declaration"');
 const paymentPalette=upload.indexOf("<StructuredPaymentSheetPalette declarationAccepted={declarationAccepted} declarationAcceptedAt={declarationAcceptedAt}/>");
 const email=palette.indexOf('aria-label={"Payee / signer email "+(index+1)}');
 const method=palette.indexOf('aria-label={"Payee payment method "+(index+1)}');
 const days=palette.indexOf('aria-label={"Days "+(index+1)}');
 const daily=palette.indexOf('aria-label={"Daily amount "+(index+1)}');
 assert.ok(declaration>=0&&paymentPalette>declaration&&email>=0&&email<method&&method<days&&days<daily,"one Signature Portal declaration must gate the Payment Sheet payer fields");
 assert.ok(!palette.includes('data-testid="structured-payment-sheet-declaration"'),"the Payment Sheet palette must not ask for a second declaration");
 assert.ok(upload.includes("setDeclarationAcceptedAt(event.target.checked?new Date().toISOString()"));
 assert.ok(palette.includes("acceptedAt:String(declarationAcceptedAt)"));
 assert.ok(!palette.includes('aria-label="Payment sheet title"'));
 assert.ok(!palette.includes('aria-label="Owner collection email"'));
});

test("structured Payment Sheet calculates row and grand totals and sends to the verified requester email",()=>{
 const palette=fs.readFileSync("src/pages/StructuredPaymentSheetPalette.jsx","utf8");
 assert.ok(palette.includes("current.emailVerified!==true"));
 assert.ok(palette.includes("const ownerEmail=String(current.email).trim().toLowerCase()"));
 assert.ok(palette.includes("ownerCollectionEmail:ownerEmail,ownerCollectionEmailConfirmation:ownerEmail"));
 assert.ok(palette.includes('const title="Payment Sheet"'));
 assert.ok(palette.includes('Payment method:</strong> Selected by requester for each payee'));
 assert.ok(palette.includes('aria-label={"Payee payment method "+(index+1)}'));
 const signerPage=fs.readFileSync("src/pages/PaymentSheetSigningPage.jsx","utf8");
 assert.ok(signerPage.includes("Payment method selected by payer"));
 assert.ok(!signerPage.includes('<label>Payment method<select aria-label="Payment method"'),"the payee must not be offered a payment-method selector");
 assert.ok(signerPage.includes("submittedParticulars.paymentMethod"));
  const ownerPage=fs.readFileSync("src/pages/PaymentSheetSigningPage.jsx","utf8");
  assert.ok(ownerPage.includes("methodAssignmentAvailable"));
  assert.ok(ownerPage.includes("assignRequesterPaymentMethod"));
  assert.ok(ownerPage.includes("Payer-selected method"));
 const gatewaySource=fs.readFileSync("drive-gateway/src/index.js","utf8");
 assert.ok(gatewaySource.includes("confirmation step before the intended payment to the payee's account"));
 assert.ok(gatewaySource.includes("You are receiving this link as the payee"));
 assert.ok(gatewaySource.includes("This link does not approve or execute a bank or mobile-money transfer."));
 assert.ok(palette.includes("const rowTotalMinor="));
 assert.ok(palette.includes("const sheetTotalMinor="));
 assert.ok(palette.includes('data-testid="payment-sheet-grand-total"'));
 assert.ok(palette.includes('data-testid={"payment-sheet-row-total-"+(index+1)}'));
 assert.ok(palette.includes('rowsReady&&<button type="button"'));
 assert.ok(palette.includes('"Send signature requests"'));
 assert.ok(palette.includes("!declarationAccepted"));
 assert.ok(palette.includes("declarationAcceptedAt"));
 assert.ok(palette.includes("IRPA-PAYMENT-SHEET-DECLARATION-1.0"));
 assert.ok(palette.includes("paymentSheetDeclaration,signers"));
 assert.ok(palette.includes("actorUid:current.uid"));
 assert.ok(palette.includes('disabled={busy||!totalsSafe||!declarationAccepted||!declarationAcceptedAt||(dataMode==="ACTUAL"&&!actualConfirmed)}'),"initial payee dispatch must not depend on a post-sign authoriser selection");
 assert.doesNotMatch(palette,/authoriserEmail/,"authoriser selection is deliberately deferred until signed payee records return");
});

test("both signature palettes are gated by the declaration before either can open",()=>{
  assert.ok(uploadSource.includes("const paymentSheetPaletteAllowed=paletteAccess.status===\"allowed\""));
  assert.ok(!uploadSource.includes("SelectionRoller"),"the Signature Portal no longer uses the generic plain roller for signing type selection");
  assert.ok(uploadSource.includes('data-testid="signature-type-gate"'));
  assert.ok(uploadSource.includes('data-testid="signature-type-declaration"'));
  assert.ok(uploadSource.includes('if(!event.target.checked)setSigningType("");'),"unchecking the declaration clears the signing-type choice");
  const declaration=uploadSource.indexOf('data-testid="signature-type-declaration"');
  const choices=uploadSource.indexOf('data-testid="signature-type-selection"');
  const normal=uploadSource.indexOf('data-testid="normal-signature-palette"');
  const paymentSheet=uploadSource.indexOf('data-testid="payment-sheet-palette"');
  assert.ok(declaration>=0&&declaration<choices&&choices<normal&&choices<paymentSheet);
  assert.ok(uploadSource.includes('name="signatureType" value="NORMAL"'));
  assert.ok(uploadSource.includes('name="signatureType" value="PAYMENT_SHEET"'));
  assert.ok(uploadSource.includes('declarationAccepted&&signingType==="NORMAL"'));
  assert.ok(uploadSource.includes('declarationAccepted&&paymentSheetPaletteAllowed&&signingType==="PAYMENT_SHEET"'),"the declaration and fresh verified Signature Portal access gate remain required");
});

test("NORMAL uses the existing SignaturePlatform and PAYMENT SHEET uses only the structured Payment Sheet palette",()=>{
  assert.ok(uploadSource.includes('<SignaturePlatform signerOnly={signerOnly} signingEnvelopeId={signingEnvelopeId} initialDocument={doc}/>'));
  assert.ok(uploadSource.includes('<StructuredPaymentSheetPalette declarationAccepted={declarationAccepted} declarationAcceptedAt={declarationAcceptedAt}/>'));
  assert.ok(uploadSource.includes('value="NORMAL" checked={signingType==="NORMAL"}'));
  assert.ok(uploadSource.includes('value="PAYMENT_SHEET" checked={signingType==="PAYMENT_SHEET"}'));
  assert.ok(uploadSource.includes("STANDARD DOCUMENT SIGNING"));
  assert.ok(uploadSource.includes("PAYMENT SHEET"));
  assert.ok(!uploadSource.includes("ConfidentialPaymentSheetPalette"));
  assert.ok(!uploadSource.includes("existing-pdf-confidential-workflow"));
});

test("signing type uses visible native radio cards with responsive contrast and focus states",()=>{
  assert.ok(uploadSource.includes('className="signature-type-choice-group"'));
  assert.ok(uploadSource.includes('className="signature-type-choice-grid"'));
  assert.ok(uploadSource.includes('role="status" aria-live="polite"'));
  assert.ok(uploadSource.includes('if(!event.target.checked)setSigningType("");'));
  assert.ok(uploadSource.includes('!declarationAccepted'));
  const styles=fs.readFileSync("src/utils/signature/signature-portal.css","utf8");
  assert.ok(styles.includes(".signature-type-choice-grid"));
  assert.ok(styles.includes(".signature-type-choice:focus-within"));
  assert.ok(styles.includes("grid-template-columns: minmax(0, 1fr)"));
  assert.ok(styles.includes("background: #f0f7f2"));
});

test("PR 1607 confidential signing declaration and email-link routes remain intact",()=>{
  assert.ok(uploadSource.includes('resolvePaymentSheetRoute(window.location.search)'));
  assert.ok(uploadSource.includes('if(route?.mode==="signer")return <PaymentSheetSigningPage signerToken={route.signerToken}/>;'));
  assert.ok(uploadSource.includes('if(route?.mode==="owner")return <PaymentSheetSigningPage ownerSheetId={route.ownerSheetId}/>;'));
  const normal=fs.readFileSync("src/pages/SignaturePlatform.jsx","utf8");
  assert.ok(normal.includes("confidential"));
  assert.ok(normal.includes("declaration"));
});

test("payment signing uses a payment-only pad copy while the shared signature pad remains unchanged",()=>{
  const shared=fs.readFileSync("src/components/SignatureFieldConfirmationPad.jsx","utf8");
  const paymentPage=fs.readFileSync("src/pages/PaymentSheetSigningPage.jsx","utf8");
  assert.ok(shared.includes("export default function SignatureFieldConfirmationPad"),"the existing signature-capture implementation remains available");
  assert.ok(paymentPage.includes('import SignatureFieldConfirmationPad from "../components/SignatureFieldConfirmationPad.jsx";'));
  assert.ok(!paymentPage.includes("PaymentSheetSignaturePad"),"payment signing reuses the unchanged shared capture component rather than adding a duplicate component path");
    assert.ok(paymentPage.includes('import bankDirectoryData from "../data/payment/east-africa-bank-directory.json";'));
  assert.ok(paymentPage.includes("const bankDirectory=bankDirectoryData.entries||[];"));
  assert.ok(paymentPage.includes("const bankSuggestions=bankQuery.length>=2?bankDirectory.filter("));
  assert.ok(paymentPage.includes("const selectBankRecord=bank=>{setParticulars(previous=>({...previous,swiftCode:bank.swiftCode}));};"));
  assert.ok(!paymentPage.includes("https://bicswiftcode.com/api"),"bank suggestions must remain local-only");
  assert.ok(paymentPage.includes('aria-label="Bank country"'));
  assert.ok(paymentPage.includes('aria-label="SWIFT / BIC code — accept suggestion or enter manually"'));
  assert.ok(paymentPage.includes('selectBankRecord(bank)'));
});

test("Payment Sheet palette requires an active Member or Employee register identity after the declaration",()=>{
  assert.ok(uploadSource.includes('"/api/payment-sheets/palette-access"'));
  assert.ok(uploadSource.includes('const paymentSheetPaletteAllowed=paletteAccess.status==="allowed"'));
  assert.ok(uploadSource.includes("{paymentSheetPaletteAllowed&&<label"));
  assert.ok(uploadSource.includes('declarationAccepted&&paymentSheetPaletteAllowed&&signingType==="PAYMENT_SHEET"'));
  assert.ok(uploadSource.includes('paletteAccess.status==="denied"'));
  assert.ok(uploadSource.includes("active IRPA Member or Employee account"));
  assert.ok(uploadSource.includes("getIdToken(true)"));
});

test("Payment Sheet authorisation pane remains mounted with an explanatory empty state",()=>{
  const pane=fs.readFileSync("src/pages/PaymentSheetAuthorisationInbox.jsx","utf8");
  assert.ok(pane.includes('data-testid="payment-sheet-authorisation-pane"'));
  assert.ok(pane.includes("onAuthStateChanged(auth"),"the pane refreshes when the signed-in identity resolves or changes");
  assert.ok(pane.includes('data-testid="payment-sheet-authorisation-empty-reason"'));
  assert.ok(pane.includes("No authorisation items are assigned to this account"));
  assert.ok(pane.includes("No signed signer rows are currently awaiting your decision."));
  assert.doesNotMatch(pane,/if\(!available&&!loading&&!error\)return null/);
  assert.doesNotMatch(pane,/if\(!available&&loading\)return null/);
});
