import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
test("controlled upload Gateway identity lookup uses only the authenticated Firebase ID token", async () => {
  const worker = await read("../src/index.js");
  const start = worker.indexOf("async function uploadControlledDocument(request, env) {");
  const end = worker.indexOf("\nasync function ", start + 1);
  assert.ok(start >= 0 && end > start, "controlled upload route must be present");
  const route = worker.slice(start, end);
  assert.match(route, /authenticateFirebaseRequest\(request, env\)/);
  assert.match(route, /getInstitutionalProfileForUser\(env, claims, claims\.token\)/);
  assert.match(route, /getFirestoreDocument\(env, \`adminProfiles\/\$\{claims\.user_id\}\`, claims\.token\)/);
  assert.doesNotMatch(route, /\badminToken\b/, "no elevated token variable may be referenced in the controlled upload route");
});
test("upload policy check and registration-number lookup also use the caller's ID token", async () => {
  const worker = await read("../src/index.js");
  for (const signature of [
    "async function controlledDocumentUploadPolicyCheck(request, env) {",
    "async function sendRegistrationNumber(request, env) {"
  ]) {
    const start = worker.indexOf(signature);
    const end = worker.indexOf("\nasync function ", start + 1);
    assert.ok(start >= 0 && end > start, signature);
    const route = worker.slice(start, end);
    assert.doesNotMatch(route, /\badminToken\b/);
    assert.match(route, /claims\.token/);
  }
});

test("shared institutional profile resolver defaults to the verified user's ID token", async () => {
  const worker = await read("../src/index.js");
  assert.match(worker, /async function getInstitutionalProfileForUser\(env, claims, token = claims\?\.token\)/);
  const start = worker.indexOf("async function getInstitutionalProfileForUser(");
  const end = worker.indexOf("\n}", start) + 2;
  const resolver = worker.slice(start, end);
  assert.match(resolver, /getFirestoreDocument\(env, \`members\/\$\{uid\}\`, token\)/);
  assert.match(resolver, /getFirestoreDocument\(env, \`employees\/\$\{uid\}\`, token\)/);
  assert.match(resolver, /getFirestoreDocumentsByEmail\(env, "members", email, token\)/);
});
test("upload report marks the generated Firestore document ID as allocated before Gateway upload", async () => {
  const page = await read("../../src/components/ControlledDocumentUpload.jsx");
  assert.ok(page.includes('uploadProgress.documentId = documentId;\n      uploadProgress.steps[0] = ["Allocate document ID", "PASS"];'));
});
test("production-bundle browser regression checks Firebase user-token claims and post-upload steps", async () => {
  const browser = await read("../../tests/browser/upload-production-bundle.spec.mjs");
  assert.ok(browser.includes("userAuthorizationHeaders"));
  assert.ok(browser.includes("securetoken.google.com"));
  assert.ok(browser.includes("Create Drive file"));
  assert.ok(browser.includes("Create Firestore documents record"));
  assert.ok(browser.includes("Store archive registry link"));
});
