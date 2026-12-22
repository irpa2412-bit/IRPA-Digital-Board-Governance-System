import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page=fs.readFileSync(new URL("../src/pages/EmailSigningReadOnlyPage.jsx",import.meta.url),"utf8");
const pad=fs.readFileSync(new URL("../src/components/SignatureFieldConfirmationPad.jsx",import.meta.url),"utf8");
const signing=fs.readFileSync(new URL("../drive-gateway/src/signing.mjs",import.meta.url),"utf8");
const app=fs.readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
const gateway=fs.readFileSync(new URL("../drive-gateway/src/index.js",import.meta.url),"utf8");
const auth=fs.readFileSync(new URL("../src/firebase/auth.js",import.meta.url),"utf8");

test("email-link signer receives a short signing explanation and explicit profile declaration before opening the signing session",()=>{
  assert.match(page,/Your signature is required/);
  assert.match(page,/Do you have an IRPA Signature Profile with a saved signature specimen\?/);
  assert.match(page,/Yes — sign in to my Signature Profile/);
  assert.match(page,/No — continue without a saved profile/);
  assert.match(page,/function continueWithoutProfile\(\)\{setProfileDeclaration\("no"\);openDocumentToSign\(\);\}/);
});

test("profile-owner login is bound to the exact invited email and the authenticated account's own active profile",()=>{
  assert.match(page,/loginWithEmail,loginWithGoogle/);
  assert.match(page,/loginWithGoogle\(invitedEmail\)/);
  assert.match(page,/authenticatedEmail!==invitedEmail/);
  assert.match(page,/profile\.uid!==account\.uid/);
  assert.ok(page.includes('String(profile.email||"").trim().toLowerCase()!==invitedEmail'));
  assert.ok(page.includes('String(profile.status||"").toLowerCase()!=="active"'));
  assert.match(page,/setSavedProfile\(profile\);setProfileDeclaration\("yes"\);\s*await openDocumentToSign\(\);/);
});

test("the saved specimen remains explicitly confirmed for the assigned field and is not silently applied",()=>{
  assert.match(page,/savedSignatureUrl=\{savedProfile\?\.signatureUrl\|\|""\}/);
  assert.match(page,/savedInitialsUrl=\{savedProfile\?\.initialsUrl\|\|""\}/);
  assert.match(page,/onConfirm=\{async value=>/);
  assert.match(page,/Your own saved Signature Profile specimen has been confirmed for this assigned field/);
  assert.match(page,/declarations:\{\.\.\.declarations,profileDeclaration\}/);
  assert.match(signing,/profileDeclaration=\["yes","no"\]\.includes\(String\(declarations\?\.profileDeclaration\|\|""\)\.trim\(\)\.toLowerCase\(\)\)\?String\(declarations\.profileDeclaration\)\.trim\(\)\.toLowerCase\(\):"not-declared"/);
  assert.match(signing,/s0\.identityType==="email-link"\?\{profileDeclaration\}:\{\}/);
  assert.match(pad,/Nothing is applied until you tap Confirm/);
});

test("declaring no profile continues the normal signing flow and profile owners are linked to their own My Documents copy",()=>{
  assert.match(page,/function continueWithoutProfile\(\)\{setProfileDeclaration\("no"\);openDocumentToSign\(\);\}/);
  assert.match(page,/Continue without a profile/);
  assert.match(page,/auth\.currentUser/);
  assert.match(page,/profileAuthUser\.getIdToken\(\)/);
  assert.match(page,/Authorization:"Bearer "\+profileIdToken/);
  assert.match(signing,/if\(s\.identityType==="email-link"&&profileDeclaration==="yes"\)/);
  assert.match(signing,/authenticatedEmail!==invitedEmail/);
  assert.match(signing,/s\.profileUid=authenticatedUid/);
  assert.match(signing,/add\(signer\.profileUid\|\|signer\.uid,"signer-copy",signer\.id\)/);
});

test("every outstanding emailSignToken invitation is routed into the new experience without changing its token or signer assignment",()=>{
  assert.match(app,/params\.get\("emailSignToken"\);if\(emailSigningToken\)return <EmailSigningReadOnlyPage token=\{emailSigningToken\}\/>/);
  assert.match(page,/const activeToken=token/);
  assert.match(page,/x-signing-token":activeToken/);
  assert.match(page,/x-signing-token":token/);
  assert.match(gateway,/pathname==="\/api\/sign\/email\/open"/);
  assert.match(gateway,/pathname==="\/api\/sign\/email\/session"/);
  assert.match(signing,/async function load\(ctx,t\)/);
  assert.match(signing,/if\(e\.emailSigningModule==="v2"&&signer\.identityType==="email-link"\)/);
  assert.match(signing,/const suppliedHash=await sha256Hex\(secret\),invitationMatch=safeEqual\(suppliedHash,String\(signer\.tokenHash\|\|""\)\)/);
  assert.match(page,/setRecord\(\{title:metadata\.title\|\|"Controlled document".*fields,canSign:metadata\.canSign===true/);
});
