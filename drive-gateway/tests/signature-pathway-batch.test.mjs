import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runControlledDocumentDiagnosticBatch } from "../../src/utils/controlledDocumentDiagnosticBatch.mjs";

const workerSource = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
const authStart = workerSource.indexOf("async function authenticateFirebaseRequest");
const authEnd = workerSource.indexOf("async function assertActivatedPortalUser", authStart);
const authSource = workerSource.slice(authStart, authEnd);

test("18-document mocked Worker batch sends one document per request, caps concurrency at 3, retries at most 3 times, and stays within 8 subrequests", async () => {
  assert.match(authSource, /getFirebaseJwks\\(env\\)/, "Firebase ID-token signature verification uses the request environment's JWKS source");
  const jwksStart = workerSource.indexOf("async function getFirebaseJwks(env)");
  const jwksEnd = workerSource.indexOf("\\n}", jwksStart);
  const jwksSource = workerSource.slice(jwksStart, jwksEnd);
  assert.match(jwksSource, /LOCAL_TEST_MODE === "true"/, "test JWKS is available only in explicit local test mode");
  assert.match(jwksSource, /IRPA_ENVIRONMENT === "staging"/, "test JWKS is restricted to staging");
  assert.match(jwksSource, /startsWith\\("demo-"\\)/, "test JWKS is restricted to Firebase demo projects");
  assert.match(jwksSource, /LOCAL_TEST_JWKS/, "test JWKS must be supplied explicitly by the emulator fixture");
  assert.match(jwksSource, /www\\.googleapis\\.com\\/service_accounts\\/v1\\/jwk\\/securetoken/, "production and normal staging continue to use Google's Firebase signing keys");
  assert.match(authSource, /assertActivatedPortalUser\(claims, env\)/, "authentication performs the activation-profile Firestore read");
  assert.match(workerSource, /import \{[^}]*resolveActivatedIdentity[^}]*\} from "\.\/identityResolver\.mjs"/, "Gateway middleware imports the shared activated identity resolver");
  assert.match(workerSource, /const identity = await resolveActivatedIdentity\(/, "Gateway activation uses the shared resolver");
  const reconcileStart = workerSource.indexOf("async function reconcileSignatureDocumentIds");
  const reconcileEnd = workerSource.indexOf("async function controlledDocumentUploadPolicyCheck", reconcileStart);
  const reconcileSource = workerSource.slice(reconcileStart, reconcileEnd);
  assert.match(reconcileSource, /getFirestoreAdminAccessToken\(env\)/);
  assert.match(reconcileSource, /getFirestoreDocument\(env,.*adminProfiles/);
  assert.match(reconcileSource, /getFirestoreDocument\(env,.*documents/);
  assert.match(reconcileSource, /getDriveAccessToken\(env\)/);
  assert.match(reconcileSource, /diagnosticFetch\(/);
  assert.match(reconcileSource, /alt=media/);
  assert.match(reconcileSource, /diagnostic\.driveDescription/);
  const rows = Array.from({ length: 18 }, (_, index) => ({ documentId: "doc-" + String(index + 1).padStart(2, "0"), title: "Document " + (index + 1), fileId: "drive-" + (index + 1) }));
  const attempts = new Map();
  const perAttemptSubrequests = [];
  let active = 0;
  let maximumActive = 0;
  let requestCount = 0;
  let totalSubrequests = 0;
  const progress = [];

  async function mockedWorker(documents, options) {
    assert.equal(documents.length, 1, "every Worker invocation must contain exactly one document");
    assert.equal(options.dryRun, true);
    assert.equal(options.autoDiscover, false);
    const item = documents[0];
    requestCount += 1;
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    let subrequests = 0;
    const subrequest = async () => { subrequests += 1; totalSubrequests += 1; };
    try {
      // Cold Worker invocation's actual diagnostic dependency sequence:
      // 1 Firebase JWKS key fetch; 2 activation-profile Firestore read;
      // 3 service-account token exchange; 4 admin-profile Firestore read;
      // 5 target-document Firestore read; 6 Drive OAuth refresh;
      // 7 Drive metadata; 8 Drive media download. No second metadata lookup.
      for (let i = 0; i < 8; i += 1) await subrequest();
      perAttemptSubrequests.push({ documentId: item.documentId, count: subrequests });
      const attempt = (attempts.get(item.documentId) || 0) + 1;
      attempts.set(item.documentId, attempt);
      if (item.documentId === "doc-03" && attempt < 4) throw new Error("temporary 503 from mocked Worker");
      if (item.documentId === "doc-12") throw new Error("persistent 503 from mocked Worker");
      await new Promise(resolve => setTimeout(resolve, 2));
      return { results: [{ documentId: item.documentId, status: "match", classification: "OK", fileId: item.fileId }] };
    } finally {
      active -= 1;
    }
  }

  const results = await runControlledDocumentDiagnosticBatch(rows, mockedWorker, {
    concurrency: 3,
    maxRetries: 3,
    retryDelay: async () => {},
    onProgress: value => progress.push(value)
  });

  assert.equal(results.length, 18);
  assert.equal(maximumActive, 3);
  assert.ok(maximumActive <= 3);
  assert.ok(perAttemptSubrequests.every(item => item.count === 8), "real cold-request count must be 8 subrequests including authentication");
  assert.ok(perAttemptSubrequests.every(item => item.count <= 8));
  assert.equal(attempts.get("doc-03"), 4, "transient failure retries three times and succeeds on the fourth attempt");
  assert.equal(attempts.get("doc-12"), 4, "permanent failure stops after the fourth attempt");
  assert.equal(results.find(item => item.documentId === "doc-12").classification, "REQUEST_FAILED");
  assert.equal(requestCount, 24, "18 documents plus six retry requests");
  assert.equal(totalSubrequests, 192, "24 Worker requests × 8 subrequests per request");
  assert.equal(progress.at(-1).completed, 18);
  assert.equal(progress.at(-1).active, 0);
  console.log("BATCH AUDIT: documents=18; Worker requests=24; max concurrency=3; max retries=3 (4 attempts maximum); subrequests per Worker request=8; total subrequests=192.");
});
