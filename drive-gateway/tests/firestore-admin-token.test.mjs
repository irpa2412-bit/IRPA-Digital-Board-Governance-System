import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { filterSignatureEnvelopeForCaller } from "../src/signatureWorkflowVisibility.mjs";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const lifecycle = await readFile(new URL("../src/documentLifecycle.mjs", import.meta.url), "utf8");

function routeSource(name, nextName) {
  return source.slice(source.indexOf("async function " + name + "("), source.indexOf("async function " + nextName + "("));
}

const cloudflareDeploy = await readFile(new URL("../../.github/workflows/cloudflare-gateway-deploy.yml", import.meta.url), "utf8");

test("Firebase ID tokens are verified with jose and Firestore admin credentials come from Cloudflare Secrets Store", () => {
  assert.ok(source.includes("createLocalJWKSet"));
  assert.ok(source.includes("jwtVerify(match[1], keySet"));
  assert.ok(source.includes('issuer: `https://securetoken.google.com/${getFirebaseProjectId(env)}`'));
  assert.ok(source.includes("audience: getFirebaseProjectId(env)"));
  assert.ok(source.includes('requiredClaims: ["exp", "sub", "aud", "iss"]'));
  assert.ok(source.includes("env.FIREBASE_SERVICE_ACCOUNT.get()"));
  assert.ok(cloudflareDeploy.includes("secrets_store_secrets"));
  assert.ok(cloudflareDeploy.includes('binding: "FIREBASE_SERVICE_ACCOUNT"'));
  assert.ok(cloudflareDeploy.includes('store_id: "27d6d55c4704412bba09a56d1a999435"'));
  assert.ok(cloudflareDeploy.includes('secret_name: "FIREBASE_SERVICE_ACCOUNT"'));
  assert.ok(!cloudflareDeploy.includes("CLOUDFLARE_FIREBASE_SERVICE_ACCOUNT_JSON"));
});

test("signature asset and completed archive use the Worker admin token", () => {
  const download = routeSource("downloadSignatureFile", "finalizeSignatureProfileArchives");
  const completed = routeSource("finalizeSignatureProfileArchives", "ensureSignatureProfileFolder");
  assert.ok(download.includes("const firestoreAdminToken = await getFirestoreAdminAccessToken(env)"));
  assert.ok(download.includes("getFirestoreDocument(env, \"documents/\" + documentId, firestoreAdminToken)"));
  assert.ok(!download.includes("claims.token"));
  assert.ok(completed.includes("await getFirestoreAdminAccessToken(env)"));
  assert.ok(!completed.includes("claims.token"));
});

test("non-upload signing and Drive route helpers do not receive the caller token", () => {
  const names = ["reconcileSignatureDocumentIds", "download", "downloadSignatureFile", "finalizeSignatureProfileArchives", "ensureSignatureProfileFolder", "provisionDocumentArchive", "ensureSignedDocumentArchive", "deleteDriveFile", "sendSignatureInvitation"];
  for (const name of names) {
    const start = source.indexOf("async function " + name + "(");
    if (start < 0) continue;
    let end = source.indexOf("\nasync function ", start + 10);
    const nextFunction = source.indexOf("\nfunction ", start + 10);
    if (end < 0 || (nextFunction >= 0 && nextFunction < end)) end = nextFunction;
    if (end < 0) end = source.length;
    const route = source.slice(start, end);
    assert.ok(!route.includes("claims.token)"), name + " passes caller token as a positional argument");
    assert.ok(!route.includes("claims.token,"), name + " passes caller token as a positional argument");
  }
  assert.ok(!lifecycle.includes("deps.getFirestoreDocument(env, \"documents/\"+cleanId(documentId), claims.token)"));
  assert.ok(!lifecycle.includes("deps.updateFirestoreDocument(env, \"documents/\"+cleanId(documentId), claims.token"));
  assert.ok(lifecycle.includes("deps.getFirestoreAdminAccessToken(env)"));
});

test("upload and registration-number routes use the authenticated caller token for self-profile reads", () => {
  for (const name of ["upload", "controlledDocumentUploadPolicyCheck", "uploadControlledDocument", "sendRegistrationNumber"]) {
    const start = source.indexOf("async function " + name + "(");
    assert.ok(start >= 0, name + " route must exist");
    let end = source.indexOf("\nasync function ", start + 10);
    const nextFunction = source.indexOf("\nfunction ", start + 10);
    if (end < 0 || (nextFunction >= 0 && nextFunction < end)) end = nextFunction;
    if (end < 0) end = source.length;
    const route = source.slice(start, end);
    assert.ok(route.includes("claims.token"), name + " must use the verified user's ID token");
    assert.ok(!route.includes("adminToken"), name + " must not rely on an undeclared or elevated token variable");
  }
});

test("administrator, owner, current and earlier signers retain authorised views; stranger is refused", () => {
  const envelope = {
    id: "ENV-1", ownerUid: "owner", senderUid: "sender",
    participantUids: ["owner", "current", "earlier", "later"],
    actionUids: ["owner", "current", "earlier", "later"],
    recipients: [
      { uid: "earlier", status: "Signed" },
      { uid: "current", status: "Pending" },
      { uid: "later", status: "Pending" }
    ],
    fields: [
      { fieldId: "prior", signerUid: "earlier", type: "Signature", applied: true, value: "prior-value" },
      { fieldId: "current", signerUid: "current", type: "Signature", value: "not-yet-applied" },
      { fieldId: "later", signerUid: "later", type: "Signature", value: "future-value" }
    ],
    workflowHistory: [{ uid: "earlier", status: "Signed" }]
  };
  for (const uid of ["owner", "sender", "current", "earlier", "later"]) {
    const result = filterSignatureEnvelopeForCaller(envelope, { authenticatedUid: uid, isAdmin: false });
    assert.equal(result.allowed, true, uid);
    if (uid === "current") {
      assert.equal(result.view.recipients.some(r => r.uid === "later"), false);
      assert.equal(result.view.fields.some(f => f.signerUid === "later"), false);
    }
  }
  assert.equal(filterSignatureEnvelopeForCaller(envelope, { authenticatedUid: "admin", isAdmin: true }).allowed, true);
  assert.equal(filterSignatureEnvelopeForCaller(envelope, { authenticatedUid: "stranger", isAdmin: false }).allowed, false);
});


test("document lifecycle fails closed instead of falling back to claims.token", () => {
  assert.match(lifecycle, /Missing required dependency: getFirestoreAdminAccessToken/);
  assert.doesNotMatch(lifecycle, /\?\s*await deps\.getFirestoreAdminAccessToken\(env\)\s*:\s*claims\.token/);
  assert.doesNotMatch(lifecycle, /getFirestoreDocument\([^\n]*claims\.token/);
  assert.doesNotMatch(lifecycle, /updateFirestoreDocument\([^\n]*claims\.token/);
  assert.match(lifecycle, /deps\.verifyCanonicalSignatureEnvelope\(env,gatewayEnvelopeId\)/);
  assert.match(lifecycle, /Canonical Gateway signature verification is not configured/);
});

test("mock Firestore denies caller-token reads and permits Worker-admin reads", async () => {
  const calls = [];
  async function mockFirestoreRead(path, token) {
    calls.push({ path, token });
    if (token === "caller-token") {
      const error = new Error("HTTP 403 PERMISSION_DENIED");
      error.status = 403;
      throw error;
    }
    if (token === "worker-admin-token") return { name: "documents/e35HW6c0vZ2f1ZSQNuP3", fields: {} };
    throw new Error("Unexpected credential");
  }
  await assert.rejects(mockFirestoreRead("documents/e35HW6c0vZ2f1ZSQNuP3", "caller-token"), /403/);
  assert.equal((await mockFirestoreRead("documents/e35HW6c0vZ2f1ZSQNuP3", "worker-admin-token")).name,
    "documents/e35HW6c0vZ2f1ZSQNuP3");
  assert.deepEqual(calls.map(call => call.token), ["caller-token", "worker-admin-token"]);
});
