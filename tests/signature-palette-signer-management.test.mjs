import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source=fs.readFileSync("src/pages/SignaturePlatform.jsx","utf8");

test("palette field placement assigns new fields to the active signer, including an owner-only workflow",()=>{
  assert.match(source,/const addAt=\(type,x=50,y=20\)=>\{if\(!pdf\|\|pageError\)/);
  assert.match(source,/makeField\(type,fields\.length,selectedAssigneeUid,pageNum\)/);
  assert.ok(source.includes('recipients={workflowRecipients} ownerSigner={ownerSigningEnabled?documentOwner:null}'));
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
  assert.ok(source.includes('const duplicate=recipients.find'));
  assert.ok(source.includes('The existing signer record has been selected; no duplicate was created.'));
});


test("signature field palette keeps text and disabled controls readable against its dark surface",()=>{
  const start=source.indexOf('<aside className="signature-field-palette"');
  const end=source.indexOf("</aside>",start);
  assert.ok(start>=0&&end>start,"signature field palette must be present");
  const palette=source.slice(start,end);
  assert.ok(!palette.includes('color:"var(--text)"'),"palette text must not inherit a dark global text token");
  assert.ok(!palette.includes('background:"var(--surface)"'),"palette controls must use a surface matched to the dark palette");
  assert.ok(palette.includes('color:"#cbd5e1"'),"disabled controls must retain readable contrast");
  assert.ok(palette.includes('opacity:.9,fontWeight:500'),"secondary field-tool instructions must remain legible");
  const styles=fs.readFileSync("src/styles/signature-portal.css","utf8");
  assert.match(styles,/input::placeholder\s*\{[^}]*color:\s*#cbd5e1;[^}]*opacity:\s*1;/s);
  assert.match(styles,/button:disabled\s*\{[^}]*text-decoration:\s*none;/s);
  assert.match(styles,/signature-palette-person-actions button:disabled\s*\{[^}]*opacity:\s*1;/s);
});


test("confidential payment documents open the dedicated masking palette only after declaration",()=>{
  assert.ok(source.includes('import ConfidentialPaymentSheetPalette from "./ConfidentialPaymentSheetPalette";'));
  assert.ok(source.includes("function isConfidentialPaymentDocument(document)"));
  assert.ok(source.includes('classification==="CONFIDENTIAL"'));
  assert.ok(source.includes('type.includes("PAYMENT")&&type.includes("SHEET")'));
  assert.ok(source.includes('data-testid="confidential-payment-document-palette"'));
  assert.ok(source.includes("Confidentiality declaration:"));
  assert.ok(source.includes("{declared?<ConfidentialPaymentSheetPalette"));
  assert.ok(source.includes("recipients={workflowRecipients}"));
});


test("payment-sheet assigner must enter and confirm the owner's collection email",()=>{
  assert.ok(source.includes('data-testid="payment-sheet-owner-collection-email"'));
  assert.ok(source.includes('Owner\'s collection email<input type="email" required'));
  assert.ok(source.includes('Confirm owner\'s collection email<input type="email" required'));
  assert.ok(source.includes("setOwnerCollectionEmail(event.target.value)"));
  assert.ok(source.includes("setOwnerCollectionEmailConfirmation(event.target.value)"));
  assert.ok(source.includes("normalizedOwnerEmail===normalizedOwnerEmailConfirmation"));
  assert.ok(source.includes("It may belong to someone other than the signed-in user."));
});

test("the existing payment palette opens only after the confirmed owner email matches",()=>{
  assert.equal((source.match(/import ConfidentialPaymentSheetPalette from/g)||[]).length,1);
  assert.equal((source.match(/<ConfidentialPaymentSheetPalette /g)||[]).length,1);
  assert.ok(source.includes("{declared&&ownerEmailConfirmed?<ConfidentialPaymentSheetPalette"));
  assert.ok(source.includes("ownerCollectionEmail={normalizedOwnerEmail}"));
  assert.ok(!source.includes("ownerCollectionEmail={auth.currentUser?.email||\"\"}"));
});
