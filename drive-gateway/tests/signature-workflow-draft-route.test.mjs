import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const worker = fs.readFileSync("src/index.js", "utf8");
const client = fs.readFileSync("../src/firebase/signaturePlatform.js", "utf8");
const selfTest = fs.readFileSync("../src/components/SignaturePathwaySelfTest.jsx", "utf8");
const batch = fs.readFileSync("../src/utils/controlledDocumentDiagnosticBatch.mjs", "utf8");
const rules = fs.readFileSync("../firestore.rules", "utf8");

test("signature draft save is routed through the authenticated Worker", () => {
  assert.match(worker, /pathname === "\/api\/signature-workflow\/draft"/);
  assert.match(worker, /authenticateFirebaseRequest\(request, env\)/);
  assert.match(worker, /getFirestoreAdminAccessToken\(env\)/);
  assert.match(worker, /activeAdmin.*activeMember.*activeEmployee/s);
  assert.match(worker, /signatureEnvelopes\//);
  assert.match(worker, /signatureEvents\//);
  assert.match(worker, /documents\//);
  assert.match(worker, /documents:commit/);
  const start = client.indexOf("export async function saveSignatureWorkflowDraft(");
  const end = client.indexOf("\nexport async function finalizeSignatureWorkflowDraft", start);
  const fn = client.slice(start, end);
  assert.match(fn, /\/api\/signature-workflow\/draft/);
  assert.doesNotMatch(fn, /setDoc\(doc\(db,ENVELOPE_COLLECTION/);
  assert.doesNotMatch(fn, /updateDoc\(doc\(db,"documents"/);
  assert.doesNotMatch(fn, /recordEnvelopeEvent\(id,"Owner Section Saved"/);
});

test("an active employee without a member record may save their own signing draft",()=>{
  const start=worker.indexOf("async function saveSignatureWorkflowDraftRoute(");
  const end=worker.indexOf("async function mutateSignatureWorkflowEnvelopeRoute(",start);
  const route=worker.slice(start,end);
  assert.match(route,/getFirestoreDocument\(env, "employees\/" \+ uid, adminToken\)/);
  assert.match(route,/getFirestoreDocumentsByEmail\(env, "employees", email, adminToken\)/);
  assert.match(route,/activeEmployee/);
  assert.match(route,/!activeAdmin && !activeMember && !activeEmployee/);
  assert.match(route,/Only the source-document owner or an authorized administrator may create a signing draft/);
});

test("Worker reconciliation is single-document, read-only, and does not repair documents", () => {
  assert.match(worker, /Exactly one controlled document must be checked per Worker request/);
  assert.match(worker, /diagnoseControlledDocument/);
  assert.match(worker, /This diagnostic endpoint is read-only/);
  assert.match(worker, /writesPerformed:false,driveMutationsPerformed:false/);
  assert.match(selfTest, /selfTestReconcileDocument\(document, \{ signal \}\)/);
  assert.match(selfTest, /for \(let index = 0; index < documentRows\.length; index \+= 1\)/);
  assert.match(selfTest, /runSelfTestDocumentWithinLimit\(/);
  assert.match(selfTest, /SELF_TEST_DOCUMENT_TIMEOUT_MS/);
  assert.match(selfTest, /SELF_TEST_PAGE_TIMEOUT_MS/);
  assert.match(selfTest, /renderPdfPageToCanvas\(pdf, 1, canvas/);
  assert.match(selfTest, /Cancel self-test/);
  assert.match(batch, /requestDocument\(\[item\], \{ dryRun: true, autoDiscover: false \}\)/);
  assert.doesNotMatch(selfTest, /wiAfPSIxHLTd6MdeM04q/);
  assert.doesNotMatch(selfTest, /autoDiscover: true/);
  assert.match(selfTest, /Copy report/);
  assert.match(selfTest, /Classification:/);
  assert.match(selfTest, /previousDescriptionDocumentId/);
  assert.match(selfTest, /redirect: "error"/);
});

test("new controlled uploads verify the exact canonical document ID in Drive metadata", () => {
  assert.match(worker, /Controlled upload failed metadata verification/);
  assert.match(worker, /storedDescription\.documentId/);
  assert.match(worker, /documentUid:documentId/);
});

test("existing Firestore rules are unchanged and their actual-data gate remains explicit", () => {
  assert.match(rules, /match \/signatureEnvelopes\/\{id\}.*actualCreateAllowed\(\)/);
  assert.match(rules, /function actualCreateAllowed\(\)\{return actualDataAccessOpen\(\)\|\|trialDataRecord\(request\.resource\.data\);\}/);
});
