import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildEsignContext } from "../src/esignContext.mjs";
import { handleElectronicStampRoute } from "../src/electronic-stamp/router.mjs";
import { sha256 } from "../src/stampCore.mjs";

const ENVELOPE_ID = "env-123";
const PNG_BYTES = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR4nGMU0Qj4z4AEmBjQAGEBAGTwAZPtEhoWAAAAAElFTkSuQmCC", "base64"));

async function createOriginalPdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]);
  return new Uint8Array(await pdf.save());
}

function httpError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

async function makeFixture(options = {}) {
  const originalBytes = await createOriginalPdf();
  const originalHash = await sha256(originalBytes);
  const stampBytes = new Uint8Array(PNG_BYTES);
  const stampHash = await sha256(stampBytes);
  const collections = new Map();
  const storageObjects = new Map();
  const storageKeys = new Map();
  const myDocuments = new Map();
  const auditCalls = [];
  let storageSequence = 0;
  let signedReadCount = 0;
  let stampReadCount = 0;
  let completedListReadCount = 0;
  const key = (collection, id) => collection + "/" + id;
  const clone = value => value == null ? value : structuredClone(value);
  const user = { uid: "ed-user-001", email: "ed@irpa.or.tz" };

  const context = {
    authenticate: async () => user,
    verifyExecutiveDirector: async () => ({
      verified: options.authorityRole !== "Board Secretary",
      authorityRole: options.authorityRole || "Executive Director"
    }),
    verifyStampSessionAuthority: async (_user, sessionId) => sessionId === "fixture-ed-session"
      ? { authorityRole: options.sessionAuthorityRole || "Executive Director" }
      : null,
    signedDocuments: {
      async listCompleted({ limit = 50, offset = 0 } = {}) {
        completedListReadCount++;
        const source = options.completedDocuments || [{
          envelopeId: ENVELOPE_ID,
          documentId: "DOC-2026-001",
          reference: "IRPA-RES-2026-001",
          title: "Completed signed document",
          fileName: "signed-original.pdf",
          completedAt: "2026-12-14T09:00:00.000Z"
        }];
        return { documents: source.slice(offset, offset + limit), total: source.length, limit, offset };
      },
      async readCompletedPdf(envelopeId) {
        signedReadCount++;
        if (options.trialFixture) throw httpError("TRIAL and TEST signature fixtures are not eligible for electronic stamping.", 403, "STAMP_TRIAL_FIXTURE_BLOCKED");
        if (envelopeId !== ENVELOPE_ID) throw httpError("Unknown envelope.", 404, "ENVELOPE_NOT_FOUND");
        return {
          sealVerified: options.sealVerified !== false,
          sealFinalHash: options.sealFinalHash || originalHash,
          bytes: originalBytes,
          hash: originalHash,
          fileName: "signed-original.pdf",
          completedAt: "2026-12-14T09:00:00.000Z",
          envelope: {
            id: ENVELOPE_ID,
            ownerUid: "document-owner-001",
            title: "Completed signed document",
            documentId: "DOC-2026-001",
            completedAt: "2026-12-14T09:00:00.000Z"
          }
        };
      }
    },
    stampImages: {
      async readEnabled() {
        stampReadCount++;
        if (options.stampEnabled === false) throw httpError("An enabled Executive Director stamp image with a saved ink derivative is required.", 409, "STAMP_IMAGE_NOT_ENABLED");
        return { enabled: true, bytes: stampBytes, sha256: stampHash, imageId: "executive-director" };
      }
    },
    myDocuments: {
      async createStampedVersionRecord(record) {
        const existing = myDocuments.get(record.documentId);
        if (existing) {
          if (existing.versionId === record.versionId && existing.sha256 === record.sha256 && existing.storageId === record.storageId) {
            return { id: record.documentId, created: false, idempotent: true };
          }
          throw httpError("Stamped My Documents record ID conflict.", 409, "STAMP_MY_DOCUMENT_ID_CONFLICT");
        }
        myDocuments.set(record.documentId, clone(record));
        return { id: record.documentId, created: true, idempotent: false };
      }
    },
    firestore: {
      async get(collection, id) { return clone(collections.get(key(collection, id)) || null); },
      async list(collection, field, value) {
        return [...collections.entries()]
          .filter(([recordKey, record]) => recordKey.startsWith(collection + "/") && record?.[field] === value)
          .map(([recordKey, record]) => ({ id: recordKey.slice(collection.length + 1), ...clone(record) }));
      },
      async create(collection, id, fields) {
        const recordKey = key(collection, id);
        if (collections.has(recordKey)) throw httpError("Record already exists.", 409, "FEATURE_MODULE_RECORD_EXISTS");
        collections.set(recordKey, { id, ...clone(fields) });
        return { id };
      },
      async update(collection, id, fields) {
        const recordKey = key(collection, id);
        const existing = collections.get(recordKey);
        if (!existing) throw httpError("Record not found.", 404, "FEATURE_MODULE_RECORD_NOT_FOUND");
        collections.set(recordKey, { ...existing, ...clone(fields) });
        return { id };
      }
    },
    storage: {
      async put(item) {
        const idempotencyKey = String(item?.metadata?.idempotencyKey || "");
        if (idempotencyKey && storageKeys.has(idempotencyKey)) {
          const existingId = storageKeys.get(idempotencyKey);
          const existing = storageObjects.get(existingId);
          if (String(existing?.metadata?.stampedSha256 || "") !== String(item?.metadata?.stampedSha256 || "")) {
            throw httpError("Storage idempotency key conflicts with a different SHA-256.", 409, "STORAGE_IDEMPOTENCY_CONFLICT");
          }
          return { id: existingId, link: "memory://" + existingId };
        }
        const id = "memory-object-" + (++storageSequence);
        storageObjects.set(id, { path: item.path, bytes: new Uint8Array(item.bytes), metadata: clone(item.metadata || {}) });
        if (idempotencyKey) storageKeys.set(idempotencyKey, id);
        return { id, link: "memory://" + id };
      },
      async get(path, id) {
        const stored = storageObjects.get(id);
        if (!stored || !String(stored.path).startsWith(String(path))) return null;
        const bytes = new Uint8Array(stored.bytes);
        if (options.corruptReadback) bytes[0] = bytes[0] ^ 1;
        return bytes;
      }
    },
    audit: {
      async write(id, fields) {
        auditCalls.push({ id, fields: clone(fields) });
        const recordKey = key("stampVersions_audit", id);
        if (collections.has(recordKey)) throw httpError("Audit record already exists.", 409, "FEATURE_MODULE_RECORD_EXISTS");
        collections.set(recordKey, { id, ...clone(fields) });
        return { id };
      }
    },
    clock: () => new Date("2026-12-14T10:30:00.000Z"),
    id: () => "fixture-id"
  };
  return {
    context,
    state: { collections, storageObjects, myDocuments, auditCalls, get signedReadCount() { return signedReadCount; }, get stampReadCount() { return stampReadCount; }, get completedListReadCount() { return completedListReadCount; } },
    originalBytes,
    originalHash,
    stampHash
  };
}

function makeRequest(method, action, body) {
  const path = "/api/electronic-stamp/envelopes/" + ENVELOPE_ID + (action ? "/" + action : "");
  return new Request("https://gateway.test" + path, {
    method,
    headers: { "x-irpa-access-session": "fixture-ed-session", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test("apply creates a version, verified My Documents record and audit; same requestId is idempotent", async () => {
  const fixture = await makeFixture();
  const body = { requestId: "apply-request-0001", page: 1, x: 40, y: 42, width: 120, height: 48, rotation: 12, opacity: 0.8 };
  const first = await handleElectronicStampRoute(makeRequest("POST", "apply", body), fixture.context);
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.idempotent, false);
  assert.equal(firstBody.version.versionNumber, 1);
  assert.equal(firstBody.version.operation, "APPLY");
  assert.equal(firstBody.version.status, "Active");
  assert.equal(firstBody.version.originalSha256, fixture.originalHash);
  assert.equal(firstBody.version.stampImageSha256, fixture.stampHash);
  assert.notEqual(firstBody.version.stampedSha256, fixture.originalHash);
  assert.equal(fixture.state.storageObjects.size, 1);
  assert.equal(fixture.state.myDocuments.size, 1);
  assert.equal(fixture.state.auditCalls.length, 1);
  assert.equal(fixture.state.auditCalls[0].fields.timezone, "Africa/Dar_es_Salaam");
  assert.equal(fixture.state.auditCalls[0].fields.occurredAtEAT, "2026-12-14T13:30:00.000+03:00");
  assert.equal("delete" in fixture.context.storage, false);
  assert.equal("delete" in fixture.context.firestore, false);

  const replay = await handleElectronicStampRoute(makeRequest("POST", "apply", body), fixture.context);
  assert.equal(replay.status, 200);
  const replayBody = await replay.json();
  assert.equal(replayBody.idempotent, true);
  assert.equal(replayBody.version.versionId, firstBody.version.versionId);
  assert.equal(fixture.state.storageObjects.size, 1);
  assert.equal(fixture.state.myDocuments.size, 1);
  assert.equal(fixture.state.auditCalls.length, 1);
});

test("stamped version download returns verified PDF bytes and refuses a corrupted stored object", async () => {
  const fixture = await makeFixture();
  const applied = await handleElectronicStampRoute(
    makeRequest("POST", "apply", { requestId: "download-request-0001" }),
    fixture.context
  );
  assert.equal(applied.status, 201);
  const appliedBody = await applied.json();
  const versionId = appliedBody.version.versionId;
  const download = await handleElectronicStampRoute(
    makeRequest("GET", "versions/" + versionId + "/download"),
    fixture.context
  );
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/pdf");
  assert.equal(download.headers.get("x-irpa-stamp-sha256"), appliedBody.version.stampedSha256);
  assert.equal(await sha256(new Uint8Array(await download.arrayBuffer())), appliedBody.version.stampedSha256);

  const stored = fixture.state.storageObjects.get(appliedBody.version.storageId);
  stored.bytes[0] = stored.bytes[0] ^ 1;
  const corrupted = await handleElectronicStampRoute(
    makeRequest("GET", "versions/" + versionId + "/download"),
    fixture.context
  );
  assert.equal(corrupted.status, 409);
  assert.equal((await corrupted.json()).code, "STAMP_VERSION_DOWNLOAD_HASH_MISMATCH");
});

test("stamped version download cannot cross envelope boundaries", async () => {
  const fixture = await makeFixture();
  const applied = await handleElectronicStampRoute(
    makeRequest("POST", "apply", { requestId: "download-request-0002" }),
    fixture.context
  );
  const body = await applied.json();
  const response = await handleElectronicStampRoute(
    new Request("https://gateway.test/api/electronic-stamp/envelopes/other-envelope/versions/" + body.version.versionId + "/download", { headers: { "x-irpa-access-session": "fixture-ed-session" } }),
    fixture.context
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "STAMP_VERSION_NOT_FOUND");
});

test("preview returns a stamped PDF without creating versions, storage objects, My Documents or audit records", async () => {
  const fixture = await makeFixture();
  const response = await handleElectronicStampRoute(makeRequest("POST", "preview", { page: 1, x: 36, y: 36, width: 120, height: 48 }), fixture.context);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("x-irpa-stamp-preview"), "true");
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.notEqual(await sha256(bytes), fixture.originalHash);
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
  assert.equal(fixture.state.collections.size, 0);
});

test("remove restores the original as a new version, supersedes the previous version and never deletes", async () => {
  const fixture = await makeFixture();
  const applied = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "apply-request-0002" }), fixture.context);
  assert.equal(applied.status, 201);
  const removed = await handleElectronicStampRoute(makeRequest("POST", "remove", { requestId: "restore-request-0003" }), fixture.context);
  assert.equal(removed.status, 201);
  const body = await removed.json();
  assert.equal(body.restored, true);
  assert.equal(body.version.versionNumber, 2);
  assert.equal(body.version.operation, "RESTORE");
  assert.equal(body.version.stampedSha256, fixture.originalHash);
  assert.equal(body.version.stampImageSha256, null);
  assert.equal(body.version.position, null);
  const versions = await fixture.context.firestore.list("stampVersions_versions", "envelopeId", ENVELOPE_ID);
  assert.equal(versions.find(item => item.versionNumber === 1).status, "Superseded");
  assert.equal(versions.find(item => item.versionNumber === 2).status, "Active");
  assert.equal((await fixture.context.firestore.get("stampVersions_envelopes", ENVELOPE_ID)).currentVersion, 2);
  assert.equal(fixture.state.storageObjects.size, 2);
  assert.equal(fixture.state.myDocuments.size, 2);
  assert.equal(fixture.state.auditCalls.length, 2);
});

test("missing or non-ED active authority session is denied before reading documents", async () => {
  const missing = await makeFixture();
  const missingResponse = await handleElectronicStampRoute(
    new Request("https://gateway.test/api/electronic-stamp/envelopes/" + ENVELOPE_ID + "/versions"),
    missing.context
  );
  assert.equal(missingResponse.status, 403);
  assert.equal((await missingResponse.json()).code, "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(missing.state.signedReadCount, 0);
  assert.equal(missing.state.stampReadCount, 0);

  const boardSecretary = await makeFixture({ sessionAuthorityRole: "Board Secretary" });
  const denied = await handleElectronicStampRoute(
    makeRequest("POST", "apply", { requestId: "session-denied-0001" }),
    boardSecretary.context
  );
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(boardSecretary.state.signedReadCount, 0);
  assert.equal(boardSecretary.state.stampReadCount, 0);
});

test("non-Executive-Director authority is denied before reading the signed PDF or stamp image", async () => {
  const fixture = await makeFixture({ authorityRole: "Board Secretary" });
  const response = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "denied-request-0001" }), fixture.context);
  assert.equal(response.status, 403);
  assert.equal(fixture.state.signedReadCount, 0);
  assert.equal(fixture.state.stampReadCount, 0);
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});

test("canonical seal mismatch blocks stamping before any version or side effect is written", async () => {
  const fixture = await makeFixture({ sealFinalHash: "f".repeat(64) });
  const response = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "seal-mismatch-0001" }), fixture.context);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "SIGNED_ORIGINAL_SEAL_HASH_MISMATCH");
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.collections.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});

test("TRIAL/TEST fixture is rejected by the Gateway signed-document capability", async () => {
  const fixture = await makeFixture({ trialFixture: true });
  const response = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "trial-fixture-0001" }), fixture.context);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "STAMP_TRIAL_FIXTURE_BLOCKED");
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.collections.size, 0);
});

test("disabled Executive Director stamp image blocks apply without creating a version", async () => {
  const fixture = await makeFixture({ stampEnabled: false });
  const response = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "disabled-stamp-0001" }), fixture.context);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "STAMP_IMAGE_NOT_ENABLED");
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.collections.size, 0);
});

test("storage read-back SHA-256 mismatch prevents version, My Documents and audit creation", async () => {
  const fixture = await makeFixture({ corruptReadback: true });
  const response = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "readback-failure-0001" }), fixture.context);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "STAMP_VERSION_READBACK_FAILED");
  assert.equal(fixture.state.storageObjects.size, 1);
  assert.equal(fixture.state.collections.size, 1);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});

test("invalid request IDs and placement are rejected before storage writes", async () => {
  const fixture = await makeFixture();
  const badId = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "bad" }), fixture.context);
  assert.equal(badId.status, 400);
  const badPlacement = await handleElectronicStampRoute(makeRequest("POST", "apply", { requestId: "placement-bad-0001", page: 0 }), fixture.context);
  assert.equal(badPlacement.status, 400);
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});

test("versions listing is ED-only and read-only", async () => {
  const fixture = await makeFixture();
  fixture.state.collections.set("stampVersions_versions/env-123-v0001", {
    id: "env-123-v0001",
    envelopeId: ENVELOPE_ID,
    versionId: "env-123-v0001",
    versionNumber: 1,
    status: "Active"
  });
  const response = await handleElectronicStampRoute(makeRequest("GET", "versions"), fixture.context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).versions.length, 1);
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
  const deniedFixture = await makeFixture({ authorityRole: "Board Secretary" });
  const denied = await handleElectronicStampRoute(makeRequest("GET", "versions"), deniedFixture.context);
  assert.equal(denied.status, 403);
});

test("remove without an active version is refused and does not write", async () => {
  const fixture = await makeFixture();
  const response = await handleElectronicStampRoute(makeRequest("POST", "remove", { requestId: "restore-no-active-0001" }), fixture.context);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "STAMP_VERSION_NOT_ACTIVE");
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});

test("mock Drive storage honors the version idempotency key and rejects a changed hash", async () => {
  const storage = buildEsignContext({
    env: { DRIVE_MOCK: "true" },
    verifyUser: async () => null,
    sendInvitation: async () => ({ ok: true })
  }).storage;
  const metadata = { idempotencyKey: "env-123:storage-idempotency-001", stampedSha256: "a".repeat(64) };
  const first = await storage.put({ path: "electronic-stamp/versions/env-123-v0001.pdf", bytes: new Uint8Array([1, 2, 3]), contentType: "application/pdf", metadata });
  const replay = await storage.put({ path: "electronic-stamp/versions/env-123-v0001.pdf", bytes: new Uint8Array([1, 2, 3]), contentType: "application/pdf", metadata });
  assert.equal(replay.id, first.id);
  await assert.rejects(() => storage.put({
    path: "electronic-stamp/versions/env-123-v0001.pdf",
    bytes: new Uint8Array([9, 8, 7]),
    contentType: "application/pdf",
    metadata: { ...metadata, stampedSha256: "b".repeat(64) }
  }), /idempotency key conflicts/);
});

test("completed-document selector lists only the minimal document summary through the ED-authorized route", async () => {
  const fixture = await makeFixture({ completedDocuments: [
    { envelopeId: "env-123", documentId: "DOC-1", reference: "IRPA-2026-001", title: "Board Resolution", fileName: "resolution.pdf", completedAt: "2026-12-14T09:00:00.000Z" },
    { envelopeId: "env-456", documentId: "DOC-2", reference: "IRPA-2026-002", title: "Policy", fileName: "policy.pdf", completedAt: "2026-12-13T09:00:00.000Z" }
  ] });
  const request = new Request("https://gateway.test/api/electronic-stamp/completed?limit=1&offset=1", {
    method: "GET",
    headers: { "x-irpa-access-session": "fixture-ed-session" }
  });
  const response = await handleElectronicStampRoute(request, fixture.context);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.total, 2);
  assert.equal(body.limit, 1);
  assert.equal(body.offset, 1);
  assert.deepEqual(body.documents, [{
    envelopeId: "env-456", documentId: "DOC-2", reference: "IRPA-2026-002",
    title: "Policy", fileName: "policy.pdf", completedAt: "2026-12-13T09:00:00.000Z"
  }]);
  assert.equal(fixture.state.completedListReadCount, 1);
  assert.equal(fixture.state.signedReadCount, 0);
  assert.equal(fixture.state.stampReadCount, 0);
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});

test("completed-document selector rejects invalid paging and does not query the document register", async () => {
  const fixture = await makeFixture();
  const request = new Request("https://gateway.test/api/electronic-stamp/completed?limit=51&offset=0", {
    method: "GET",
    headers: { "x-irpa-access-session": "fixture-ed-session" }
  });
  const response = await handleElectronicStampRoute(request, fixture.context);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "STAMP_DOCUMENT_LIST_QUERY_INVALID");
  assert.equal(fixture.state.completedListReadCount, 0);
});

test("completed-document selector refuses Board Secretary and missing authority session", async () => {
  const boardSecretary = await makeFixture({ authorityRole: "Board Secretary", sessionAuthorityRole: "Board Secretary" });
  const denied = await handleElectronicStampRoute(
    new Request("https://gateway.test/api/electronic-stamp/completed", { headers: { "x-irpa-access-session": "fixture-ed-session" } }),
    boardSecretary.context
  );
  assert.equal(denied.status, 403);
  assert.equal(boardSecretary.state.completedListReadCount, 0);
  const missingSession = await makeFixture();
  const noSession = await handleElectronicStampRoute(new Request("https://gateway.test/api/electronic-stamp/completed"), missingSession.context);
  assert.equal(noSession.status, 403);
  assert.equal(missingSession.state.completedListReadCount, 0);
});

test("original completed PDF route returns only a seal-verified PDF and its original hash", async () => {
  const fixture = await makeFixture();
  const response = await handleElectronicStampRoute(makeRequest("GET", "original"), fixture.context);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("x-irpa-original-sha256"), fixture.originalHash);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), fixture.originalBytes);
  assert.equal(fixture.state.storageObjects.size, 0);
  assert.equal(fixture.state.myDocuments.size, 0);
  assert.equal(fixture.state.auditCalls.length, 0);
});
