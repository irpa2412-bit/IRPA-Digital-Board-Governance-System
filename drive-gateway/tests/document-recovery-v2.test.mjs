import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentRecoveryV2Router } from "../src/documentRecoveryV2.mjs";
import { createSignatureRecoveryRouter } from "../src/signatureRecovery.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { sha256Hex } from "../src/util.mjs";

const bytes = new TextEncoder().encode("%PDF-1.7\ntrial recovery fixture\n%%EOF");
const hash = await sha256Hex(bytes);
const noTimestamp = value => {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    assert.doesNotMatch(key, /(?:At|Time|Timestamp)$/i, "attempt records must not create timestamps");
    noTimestamp(child);
  }
};
async function fixture({ owner = "owner-1", environment = "TRIAL", stageRecord = true } = {}) {
  const meta = memoryMeta();
  const storage = memoryStorage();
  await storage.put({ path: "trial/source.pdf", bytes, contentType: "application/pdf", metadata: {} });
  await meta.create("envelopes", "ENV-TRIAL", {
    id: "ENV-TRIAL", createdBy: owner, dataEnvironment: environment, status: "CompletionFailed",
    documentId: "DOC-TRIAL", completion: { finalHash: hash, archivePending: { storageId: "mem-1", finalHash: hash, fileName: "pending.pdf", createdAt: "2026-12-01T00:00:00.000Z", environment: "TRIAL" } },
    signers: [{ id: "S1", status: "Signed", signedAt: "2026-11-30T10:00:00.000Z", signatureValue: "unchanged" }],
    fields: [{ fieldId: "F1", type: "Signature", signerId: "S1" }],
    events: [{ type: "signer.signed", signerId: "S1", hash: "fixture-chain-hash" }],
    ...(stageRecord ? { finalisationRecord: { latestStage: "ARCHIVE", stages: { ARCHIVE: { stageCode: "ARCHIVE", status: "FAILED", errorCode: "ARCHIVE_FAILED" } } } } : {})
  });
  await meta.create("documents", "DOC-TRIAL", { id: "DOC-TRIAL", primaryStorageId: "mem-1", sha256: hash });
  const ctx = { meta, storage, env: { IRPA_ENVIRONMENT: "trial" } };
  const operations = {
    getRecoveryQueue: async () => ({ ok: true, items: [] }),
    loadEnvelope: async (_ctx, id) => meta.get("envelopes", id),
    assessRecoveryEvidence: async () => ({
      auditChain: { status: "VERIFIED" }, sourceHashStatus: "VERIFIED",
      finalisationRecord: stageRecord ? { latestStage: "ARCHIVE", stages: { ARCHIVE: { status: "FAILED" } } } : { latestStage: null, stages: {} },
      stampSlots: Array.from({ length: 12 }, (_, index) => ({ fieldId: "F" + (index + 1), page: index < 6 ? 1 : 3, status: "VERIFIED_EXISTING" }))
    }),
    buildUnarchivedCompletedCopy: async () => ({ bytes: new Uint8Array(bytes), hash, generatedAt: "2026-12-01T00:00:00.000Z" }),
    buildEmergencyRetrieval: async () => ({ ok: true, bytes: new Uint8Array(bytes), outputHash: hash, label: "UNARCHIVED COPY; NOT COMPLETED" }),
    buildRecoveryPreview: async () => ({ bytes: new Uint8Array(bytes) })
  };
  return { meta, storage, ctx, operations };
}
function makeRouter(f, { enabled = "true", user = "owner-1" } = {}) {
  return createDocumentRecoveryV2Router({
    authenticateFirebaseRequest: async () => ({ user_id: user }),
    buildContext: async () => f.ctx,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({}),
    operations: f.operations
  });
}
async function request(router, path, { method = "GET", headers = {} } = {}, env = { IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "true" }) {
  return router(new Request("https://worker.test" + path, { method, headers }), env, path);
}

test("V2 feature flag is strictly OFF unless the exact value is true", async () => {
  const f = await fixture();
  const router = makeRouter(f);
  assert.equal(await request(router, "/api/recovery/envelopes", {}, {}), null);
  assert.equal(await request(router, "/api/recovery/envelopes", {}, { IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "TRUE" }), null);
});

test("non-owner is denied server-side and no attempt is persisted", async () => {
  const f = await fixture();
  const response = await request(makeRouter(f, { user: "intruder" }), "/api/recovery/envelopes/ENV-TRIAL/evidence");
  assert.equal(response.status, 403);
  assert.equal((await f.meta.list("documentRecoveryAttempts")).length, 0);
});

test("non-TRIAL data is rejected before any recovery write", async () => {
  const f = await fixture({ environment: "ACTUAL" });
  const response = await request(makeRouter(f), "/api/recovery/envelopes/ENV-TRIAL/evidence");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "RECOVERY_TRIAL_ONLY");
  assert.equal((await f.meta.list("documentRecoveryAttempts")).length, 0);
});

test("diagnosis returns exact FINALISATION_STAGE_NOT_RECORDED and persists failed plus not-checked stages", async () => {
  const f = await fixture({ stageRecord: false });
  const response = await request(makeRouter(f), "/api/envelopes/ENV-TRIAL/diagnose-finalisation", { method: "POST" });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "FINALISATION_STAGE_NOT_RECORDED");
  assert.ok(body.stages.some(stage => stage.status === "FAIL" && stage.error.code === "FINALISATION_STAGE_NOT_RECORDED"));
  assert.ok(body.stages.some(stage => stage.status === "NOT_CHECKED"));
});

test("retry is blocked rather than generating timestamps or changing signing evidence", async () => {
  const f = await fixture();
  const before = await f.meta.get("envelopes", "ENV-TRIAL");
  const response = await request(makeRouter(f), "/api/envelopes/ENV-TRIAL/retry-completion", { method: "POST" });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "RECOVERY_RETRY_MUTATION_FORBIDDEN");
  const after = await f.meta.get("envelopes", "ENV-TRIAL");
  assert.deepEqual(after, before);
});

test("archive-again writes once and reuses deterministic destination on an identical retry", async () => {
  const f = await fixture();
  const objects = new Map();
  let puts = 0;
  f.ctx.recoveryArchive = {
    async lookup(key) { return objects.has(key) ? [key] : []; },
    async put({ key, bytes: input }) { puts++; objects.set(key, new Uint8Array(input)); return key; },
    async read(key) { return objects.get(key) ? new Uint8Array(objects.get(key)) : null; }
  };
  const router = makeRouter(f);
  const headers = { "x-irpa-recovery-idempotency-key": "same-click" };
  const first = await request(router, "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST", headers });
  assert.equal(first.status, 200, await first.clone().text());
  const second = await request(router, "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST", headers });
  assert.equal(second.status, 200, await second.clone().text());
  assert.equal(puts, 1);
  const attempt = (await f.meta.list("documentRecoveryAttempts"))[0];
  assert.ok(attempt.stages.every(stage => ["PASS", "FAIL", "NOT_CHECKED"].includes(stage.status)));
  noTimestamp(attempt);
});

test("partial archive write is reconciled by deterministic lookup without a second put", async () => {
  const f = await fixture();
  const objects = new Map();
  let puts = 0, failOnce = true;
  f.ctx.recoveryArchive = {
    async lookup(key) { return objects.has(key) ? [key] : []; },
    async put({ key, bytes: input }) {
      puts++; objects.set(key, new Uint8Array(input));
      if (failOnce) { failOnce = false; throw Object.assign(new Error("simulated ambiguous partial write"), { code: "PARTIAL_WRITE" }); }
      return key;
    },
    async read(key) { return objects.get(key) ? new Uint8Array(objects.get(key)) : null; }
  };
  const router = makeRouter(f);
  const headers = { "x-irpa-recovery-idempotency-key": "partial-write" };
  const first = await request(router, "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST", headers });
  assert.equal(first.status, 409);
  assert.equal((await first.json()).code, "PARTIAL_WRITE");
  const second = await request(router, "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST", headers });
  assert.equal(second.status, 200, await second.clone().text());
  assert.equal(puts, 1);
});

test("archive read-back hash mismatch fails closed", async () => {
  const f = await fixture();
  f.ctx.recoveryArchive = {
    async lookup() { return []; },
    async put() { return "destination"; },
    async read() { return new TextEncoder().encode("corrupt"); }
  };
  const response = await request(makeRouter(f), "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST" });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "HASH_MISMATCH");
});

test("missing archivePending is recorded as a precise failure", async () => {
  const f = await fixture();
  const envelope = await f.meta.get("envelopes", "ENV-TRIAL");
  delete envelope.completion.archivePending;
  await f.meta.update("envelopes", "ENV-TRIAL", envelope);
  const response = await request(makeRouter(f), "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST" });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "ARCHIVE_PENDING_MISSING");
});

test("emergency retrieval verifies output SHA-256 and does not mutate envelope evidence", async () => {
  const f = await fixture();
  const before = await f.meta.get("envelopes", "ENV-TRIAL");
  const response = await request(makeRouter(f), "/api/recovery/envelopes/ENV-TRIAL/emergency-retrieval", { method: "POST" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-irpa-output-sha256"), hash);
  assert.equal(await sha256Hex(new Uint8Array(await response.arrayBuffer())), hash);
  assert.deepEqual(await f.meta.get("envelopes", "ENV-TRIAL"), before);
});

test("completed-copy endpoint refuses missing creation metadata instead of creating a timestamp", async () => {
  const f = await fixture();
  const envelope = await f.meta.get("envelopes", "ENV-TRIAL");
  delete envelope.completion.archivePending.createdAt;
  await f.meta.update("envelopes", "ENV-TRIAL", envelope);
  const response = await request(makeRouter(f), "/api/recovery/envelopes/ENV-TRIAL/completed-copy.pdf");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "PRESERVED_COPY_TIMESTAMP_MISSING");
});

test("existing recovery router dispatches V2 only when the feature flag is enabled", async () => {
  const f = await fixture();
  const router = createSignatureRecoveryRouter({
    authenticateFirebaseRequest: async () => ({ user_id: "owner-1", token: "test-token" }),
    getFirestoreDocument: async () => null,
    buildContext: async () => f.ctx,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({})
  });
  const path = "/api/recovery/envelopes/ENV-TRIAL/evidence";
  const off = await router(new Request("https://worker.test" + path), {}, path);
  assert.equal(off.status, 200);
  const on = await router(new Request("https://worker.test" + path), { IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "true" }, path);
  assert.equal(on.status, 200);
  const body = await on.json();
  assert.equal(body.v2, undefined);
  assert.ok(body.attemptKey);
  assert.ok(body.stages.length > 0);
});

test("concurrent double-click is rejected while the first attempt owns the idempotency key", async () => {
  const f = await fixture();
  const objects = new Map();
  let releaseLookup, signalLookup;
  const lookupGate = new Promise(resolve => { releaseLookup = resolve; });
  const lookupEntered = new Promise(resolve => { signalLookup = resolve; });
  f.ctx.recoveryArchive = {
    async lookup(key) { signalLookup(); await lookupGate; return objects.has(key) ? [key] : []; },
    async put({ key, bytes: input }) { objects.set(key, new Uint8Array(input)); return key; },
    async read(key) { return objects.has(key) ? new Uint8Array(objects.get(key)) : null; }
  };
  const router = makeRouter(f);
  const headers = { "x-irpa-recovery-idempotency-key": "concurrent-double-click" };
  const firstPromise = request(router, "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST", headers });
  await lookupEntered;
  const second = await request(router, "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST", headers });
  assert.equal(second.status, 409);
  assert.equal((await second.json()).code, "RECOVERY_ATTEMPT_IN_PROGRESS");
  releaseLookup();
  const first = await firstPromise;
  assert.equal(first.status, 200, await first.clone().text());
});

test("V1 and V2 evidence assessment return identical owner-visible evidence for the same fixture", async () => {
  const f = await fixture();
  const router = createSignatureRecoveryRouter({
    authenticateFirebaseRequest: async () => ({ user_id: "owner-1", token: "test-token" }),
    getFirestoreDocument: async () => null,
    buildContext: async () => f.ctx,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({})
  });
  const path = "/api/recovery/envelopes/ENV-TRIAL/evidence";
  const legacy = await router(new Request("https://worker.test" + path), {}, path);
  const next = await router(new Request("https://worker.test" + path), { IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "true" }, path);
  assert.equal(legacy.status, 200);
  assert.equal(next.status, 200);
  const oldBody = await legacy.json();
  const newBody = await next.json();
  delete newBody.attemptKey;
  delete newBody.stages;
  assert.deepEqual(newBody, oldBody);
});

test("V1 and V2 preserved-copy retrieval return byte-identical PDFs and SHA-256", async () => {
  const f = await fixture();
  const router = createSignatureRecoveryRouter({
    authenticateFirebaseRequest: async () => ({ user_id: "owner-1", token: "test-token" }),
    getFirestoreDocument: async () => null,
    buildContext: async () => f.ctx,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({})
  });
  const path = "/api/recovery/envelopes/ENV-TRIAL/completed-copy.pdf";
  const legacy = await router(new Request("https://worker.test" + path), {}, path);
  const next = await router(new Request("https://worker.test" + path), { IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "true" }, path);
  assert.equal(legacy.status, 200);
  assert.equal(next.status, 200);
  const oldBytes = new Uint8Array(await legacy.arrayBuffer());
  const newBytes = new Uint8Array(await next.arrayBuffer());
  assert.deepEqual(newBytes, oldBytes);
  assert.equal(await sha256Hex(newBytes), hash);
  assert.equal(next.headers.get("x-irpa-document-sha256"), legacy.headers.get("x-irpa-document-sha256"));
});

test("archive-again refuses a preserved record not explicitly marked TRIAL", async () => {
  const f = await fixture();
  const envelope = await f.meta.get("envelopes", "ENV-TRIAL");
  envelope.completion.archivePending.environment = "ACTUAL";
  await f.meta.update("envelopes", "ENV-TRIAL", envelope);
  let puts = 0;
  f.ctx.recoveryArchive = {
    async lookup() { return []; },
    async put() { puts++; return "destination"; },
    async read() { return new Uint8Array(bytes); }
  };
  const response = await request(makeRouter(f), "/api/recovery/envelopes/ENV-TRIAL/archive-again", { method: "POST" });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "ARCHIVE_PENDING_ENV_MISMATCH");
  assert.equal(puts, 0);
});
