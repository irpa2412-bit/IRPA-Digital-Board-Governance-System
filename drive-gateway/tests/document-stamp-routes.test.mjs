import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { makeContext, route } from "../src/router.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { sha256 } from "../src/stampCore.mjs";

const ed = { uid: "ed-route-test", role: "Executive Director", roles: ["Executive Director"], sessionAuthority:"Executive Director", accessAuthoritySessionId:"ed-session" };
const staff = { uid: "staff-route-test", role: "Board Secretary", roles: ["Board Secretary"], sessionAuthority:"Board Secretary", accessAuthoritySessionId:"bs-session" };

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const name = Buffer.from(type);
  const body = Buffer.concat([name, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, body, crc]);
}
function pngFixture() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const pixels = deflateSync(Buffer.from([0, 20, 40, 60, 255]));
  return new Uint8Array(Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    pngChunk("IHDR", ihdr), pngChunk("IDAT", pixels), pngChunk("IEND", Buffer.alloc(0))
  ]));
}
async function pdfFixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 300]);
  return pdf.save();
}
function context(user, meta = memoryMeta(), storage = memoryStorage()) {
  const ctx = makeContext({
    env: { IRPA_ENVIRONMENT: "test", DRIVE_MOCK: "true" },
    meta, storage, verifyUser: async request => ({...user,accessAuthoritySessionId:request.headers.get("x-irpa-access-session")||user.accessAuthoritySessionId}),
    verifyStampCapability: async current => {if(current.sessionAuthority!=="Executive Director"||current.accessAuthoritySessionId!=="ed-session")throw Object.assign(new Error("Stamp capability required"),{status:403,code:"ACCESS_AUTHORITY_CAPABILITY_REQUIRED"});return {authorityRole:"Executive Director",capabilities:["institutional-stamp"],emailVerified:true,disabled:false};},
    now: () => new Date("2026-12-09T05:00:00.000Z"),
    logger: { error() {} }
  });
  ctx.sessionId=user?.accessAuthoritySessionId||"";
  return { ctx, meta, storage };
}
async function call(ctx, method, path, body) {
  const init = { method, headers: { "x-irpa-access-session": ctx.sessionId || "ed-session" } };
  if (body instanceof FormData || body instanceof Uint8Array) init.body = body;
  else if (body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(body); }
  return route(new Request("https://gateway.test" + path, init), ctx);
}
async function seedDocument(meta, storage, bytes) {
  const stored = await storage.put({ path: "documents/DOC-123.pdf", bytes, contentType: "application/pdf", metadata: {} });
  await meta.create("documents", "DOC-123", {
    id: "DOC-123", status: "Stored", ownerUid: ed.uid, fileName: "minutes.pdf",
    primaryStorageId: stored.id, hash: await sha256(bytes), authorizedUids: []
  });
}

test("Executive Director can upload, view, replace, disable and remove the stamp; stamp and remove are audited", async () => {
  const { ctx, meta, storage } = context(ed);
  const original = await pdfFixture();
  await seedDocument(meta, storage, original);

  const upload = new FormData();
  upload.append("file", new Blob([pngFixture()], { type: "image/png" }), "stamp.png");
  const uploaded = await call(ctx, "POST", "/api/admin-profile/upload-stamp-image", pngFixture());
  assert.equal(uploaded.status, 200);

  const viewed = await call(ctx, "GET", "/api/admin-profile/stamp-image");
  assert.equal(viewed.status, 200);
  assert.equal(viewed.headers.get("content-type"), "image/png");
  const savedInk = await call(ctx, "POST", "/api/admin-profile/set-stamp-ink", pngFixture());
  assert.equal(savedInk.status, 200);

  const stamped = await call(ctx, "POST", "/api/documents/DOC-123/stamp", { placement: { page: 1, x: 20, y: 20, width: 50, height: 30 } });
  assert.equal(stamped.status, 200);
  const stampResult = await stamped.json();
  assert.equal(stampResult.ok, true);
  const stampedRecord = await meta.get("documents", "DOC-123");
  assert.notEqual(stampedRecord.hash, await sha256(original));
  assert.ok(stampedRecord.stampOriginalStorageId);

  const removed = await call(ctx, "POST", "/api/documents/DOC-123/remove-stamp");
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).verified, true);
  const restoredRecord = await meta.get("documents", "DOC-123");
  const restoredBytes = await storage.get(restoredRecord.primaryStorageId);
  assert.deepEqual(restoredBytes, original);
  assert.equal(restoredRecord.hash, await sha256(original));
  assert.equal(restoredRecord.stampOriginalStorageId, null);

  const replacement = new FormData();
  replacement.append("file", new Blob([pngFixture()], { type: "image/png" }), "replacement.png");
  assert.equal((await call(ctx, "POST", "/api/admin-profile/upload-stamp-image", pngFixture())).status, 200);
  assert.equal((await call(ctx, "POST", "/api/admin-profile/disable-stamp-image")).status, 200);
  assert.equal((await call(ctx, "POST", "/api/documents/DOC-123/stamp", {})).status, 409);
  assert.equal((await call(ctx, "POST", "/api/admin-profile/remove-stamp-image")).status, 200);
  assert.equal((await meta.get("stampAssets", "executive-director")), null);

  const audits = await meta.list("stampAudit");
  const documentAudits = audits.filter(row => ["STAMP", "REMOVE_STAMP"].includes(row.action));
  assert.equal(documentAudits.length, 2);
  assert.deepEqual(documentAudits.map(row => row.action).sort(), ["REMOVE_STAMP", "STAMP"]);
  for (const audit of documentAudits) {
    assert.equal(audit.userUid, ed.uid);
    assert.equal(audit.documentId, "DOC-123");
    assert.match(audit.timestampEAT, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/);
    assert.match(audit.sha256Before, /^[a-f0-9]{64}$/);
    assert.match(audit.sha256After, /^[a-f0-9]{64}$/);
  }
});

test("every stamp and stamp-image route rejects non-Executive-Director roles with 403", async () => {
  const { ctx } = context(staff);
  const routes = [
    ["POST", "/api/documents/DOC-123/stamp", {}],
    ["POST", "/api/documents/DOC-123/remove-stamp"],
    ["POST", "/api/admin-profile/upload-stamp-image", new Uint8Array([1, 2, 3])],
    ["POST", "/api/admin-profile/set-stamp-ink", new Uint8Array([1, 2, 3])],
    ["POST", "/api/admin-profile/disable-stamp-image"],
    ["GET", "/api/admin-profile/stamp-image"],
    ["POST", "/api/admin-profile/remove-stamp-image"]
  ];
  for (const [method, path, body] of routes) {
    const response = await call(ctx, method, path, body);
    assert.equal(response.status, 403, method + " " + path);
  }
});
