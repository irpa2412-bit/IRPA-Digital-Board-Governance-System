import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("src/pages/EmailSigningReadOnlyPage.jsx", "utf8");
const gateway = readFileSync("drive-gateway/src/signing.mjs", "utf8");

test("email-link signing has no mandatory document-review gate", () => {
  assert.doesNotMatch(page, /reviewMode|canReview|enterReview|Review complete document and signature placement/);
  assert.doesNotMatch(page, /if\(!pageRendered\)/);
  assert.match(page, /Previous page/);
  assert.match(page, /Next page/);
  assert.match(page, /Open and scroll the PDF whenever you wish/);
});

test("email-link Submit is derived from required fields, signer name and consent only", () => {
  assert.match(page, /const incomplete=fields\.filter\(field=>field\.required&&!complete\(field\)\)/);
  assert.match(page, /const missingRequirements=/);
  assert.match(page, /const canSubmit=Boolean\(sessionActive&&signingToken\)&&missingRequirements\.length===0&&!submitting/);
  assert.match(page, /disabled=\{!canSubmit\}/);
  assert.doesNotMatch(page, /disabled=\{[^}]*pageRendered/);
  assert.doesNotMatch(page, /disabled=\{[^}]*record\.canSign/);
  assert.doesNotMatch(page, /if\(!pageRendered\)/);
  assert.doesNotMatch(page, /if\(!record\?\.canSign\)/);
  assert.match(page, /Signer name not entered/);
  assert.match(page, /Signing consent not given/);
  assert.match(gateway, /const can=\(e,s\)=>s\.status==="Pending"&&e\.signers\.every\(x=>x\.order>=s\.order\|\|x\.status==="Signed"\)/);
});

test("leaving an email signing session never redirects to the IRPA public website or app root", () => {
  assert.doesNotMatch(page, /window\.location\.(?:replace|assign)/);
  assert.doesNotMatch(page, /https:\/\/(?:www\.)?irpa\.or\.tz/);
  assert.match(page, /setLeftSession\(true\);/);
  assert.match(page, /Close this tab/);
  assert.match(page, /window\.close\(\)/);
});

test("email-link signer receives mandatory-field guidance and direct navigation", () => {
  assert.match(page, /const requiredFields=fields\.filter\(field=>field\.required\)/);
  assert.match(page, /const completedRequiredCount=requiredFields\.length-incomplete\.length/);
  assert.match(page, /MANDATORY FIELDS:/);
  assert.match(page, /REQUIRED/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /function focusRequiredField\(field\)/);
  assert.match(page, /Go to field/);
  assert.match(page, /field\\.required\\?"#b91c1c":color/);
  assert.match(page, /Complete all required assigned fields before submitting/);
});
