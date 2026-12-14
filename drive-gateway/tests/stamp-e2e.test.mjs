import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import { makeContext, route } from "../src/router.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { sha256 } from "../src/stampCore.mjs";

const ed = { uid: "stamp-e2e-ed", role: "Executive Director", roles: ["Executive Director"], sessionAuthority:"Executive Director", accessAuthoritySessionId:"ed-session" };
const nonEd = { uid: "stamp-e2e-secretary", role: "Board Secretary", roles: ["Board Secretary"], sessionAuthority:"Board Secretary", accessAuthoritySessionId:"bs-session" };
const EAT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/;

function stampImage() {
  return new Uint8Array(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+WQAAAABJRU5ErkJggg==",
    "base64"
  ));
}

async function samplePdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([420, 300]);
  page.drawText("IRPA stamp end-to-end test document", { x: 36, y: 240, size: 14 });
  return pdf.save();
}

async function sampleDocx() {
  const zip = new JSZip();
  zip.file("[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>');
  zip.file("_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>');
  zip.file("word/document.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body><w:p><w:r><w:t>IRPA stamp end-to-end test document</w:t></w:r></w:p>' +
    '<w:sectPr/></w:body></w:document>');
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

function setup(user = ed) {
  const meta = memoryMeta();
  const storage = memoryStorage();
  const ctx = makeContext({
    env: { IRPA_ENVIRONMENT: "test", DRIVE_MOCK: "true" },
    meta,
    storage,
    verifyUser: async request => ({...user,accessAuthoritySessionId:request.headers.get("x-irpa-access-session")||user.accessAuthoritySessionId}),
    verifyStampCapability: async current => {if(current.sessionAuthority!=="Executive Director"||current.accessAuthoritySessionId!=="ed-session")throw Object.assign(new Error("Stamp capability required"),{status:403,code:"ACCESS_AUTHORITY_CAPABILITY_REQUIRED"});return {authorityRole:"Executive Director",capabilities:["institutional-stamp"],emailVerified:true,disabled:false};},
    now: () => new Date("2026-12-09T05:00:00.000Z"),
    logger: { error() {} }
  });
  ctx.sessionId=user?.accessAuthoritySessionId||"";
  return { ctx, meta, storage };
}

async function seedStampAsset(state, enabled = true) {
  const image = await state.storage.put({
    path: "stamp/executive-director.png",
    bytes: stampImage(),
    contentType: "image/png",
    metadata: { purpose: "test-stamp-image" }
  });
  await state.meta.create("stampAssets", "executive-director", {
    storageId: image.id,
    contentType: "image/png",
    enabled
  });
}

async function seedDocument(state, id, fileName, bytes) {
  const stored = await state.storage.put({
    path: "documents/" + id + "/" + fileName,
    bytes,
    contentType: fileName.endsWith(".pdf")
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    metadata: { documentId: id }
  });
  await state.meta.create("documents", id, {
    id,
    status: "Stored",
    ownerUid: ed.uid,
    fileName,
    primaryStorageId: stored.id,
    hash: await sha256(bytes)
  });
}

function post(path, user = ed, body = {}) {
  return new Request("https://gateway.test" + path, {
    method: "POST",
    headers: {
      authorization: "Bearer " + user.uid,
      "content-type": "application/json",
      "x-irpa-access-session": user.accessAuthoritySessionId || "ed-session"
    },
    body: JSON.stringify(body)
  });
}

async function stampAndRemove(state, id, originalBytes, placement = {}) {
  const originalHash = await sha256(originalBytes);
  const stampResponse = await route(post(
    "/api/documents/" + id + "/stamp",
    ed,
    { placement }
  ), state.ctx);
  assert.equal(stampResponse.status, 200, "Executive Director stamp route");
  const stampResult = await stampResponse.json();
  assert.equal(stampResult.ok, true);

  const stampedRecord = await state.meta.get("documents", id);
  const stampedBytes = await state.storage.get(stampedRecord.primaryStorageId);
  const stampedHash = await sha256(stampedBytes);
  assert.notEqual(stampedHash, originalHash);

  const removeResponse = await route(post(
    "/api/documents/" + id + "/remove-stamp",
    ed
  ), state.ctx);
  assert.equal(removeResponse.status, 200, "Executive Director remove-stamp route");
  const removeResult = await removeResponse.json();
  assert.equal(removeResult.verified, true);
  assert.equal(removeResult.restoredSha256, originalHash);

  const restoredRecord = await state.meta.get("documents", id);
  const restoredBytes = await state.storage.get(restoredRecord.primaryStorageId);
  assert.equal(await sha256(restoredBytes), originalHash);
  assert.deepEqual(restoredBytes, originalBytes);

  return { originalHash, stampedHash };
}

test("ED stamps and removes real PDF and DOCX samples; both restorations match original SHA-256 and audits", async () => {
  const state = setup(ed);
  await seedStampAsset(state, true);
  const samples = [
    { id: "STAMP-PDF-01", fileName: "sample.pdf", bytes: await samplePdf(), placement: { page: 1, x: 24, y: 24, width: 72, height: 36 } },
    { id: "STAMP-DOCX-01", fileName: "sample.docx", bytes: await sampleDocx(), placement: { paragraphIndex: 0, width: 72, height: 36 } }
  ];
  const expected = new Map();
  for (const sample of samples) {
    await seedDocument(state, sample.id, sample.fileName, sample.bytes);
    expected.set(sample.id, await stampAndRemove(state, sample.id, sample.bytes, sample.placement));
  }

  const audits = await state.meta.list("stampAudit");
  assert.equal(audits.length, 4);
  for (const sample of samples) {
    const pair = audits.filter(entry => entry.documentId === sample.id);
    assert.equal(pair.length, 2, sample.id);
    const stampAudit = pair.find(entry => entry.action === "STAMP");
    const removeAudit = pair.find(entry => entry.action === "REMOVE_STAMP");
    assert.ok(stampAudit, sample.id + " stamp audit");
    assert.ok(removeAudit, sample.id + " remove audit");
    assert.equal(stampAudit.userUid, ed.uid);
    assert.equal(removeAudit.userUid, ed.uid);
    assert.equal(stampAudit.documentId, sample.id);
    assert.equal(removeAudit.documentId, sample.id);
    assert.match(stampAudit.timestampEAT, EAT);
    assert.match(removeAudit.timestampEAT, EAT);
    assert.equal(stampAudit.sha256Before, expected.get(sample.id).originalHash);
    assert.equal(stampAudit.sha256After, expected.get(sample.id).stampedHash);
    assert.equal(removeAudit.sha256Before, expected.get(sample.id).stampedHash);
    assert.equal(removeAudit.sha256After, expected.get(sample.id).originalHash);
  }
});

test("non-ED receives 403 on both stamp and remove-stamp routes", async () => {
  const state = setup(nonEd);
  for (const path of [
    "/api/documents/STAMP-NONED/stamp",
    "/api/documents/STAMP-NONED/remove-stamp"
  ]) {
    const response = await route(post(path, nonEd), state.ctx);
    assert.equal(response.status, 403, path);
    assert.match((await response.json()).error, /selected access authority does not have permission to manage institutional stamps/i);
  }
});

test("legacy .doc is refused with the exact conversion message", async () => {
  const state = setup(ed);
  await seedStampAsset(state, true);
  const legacyDoc = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await seedDocument(state, "STAMP-LEGACY-01", "legacy.doc", legacyDoc);
  const response = await route(post("/api/documents/STAMP-LEGACY-01/stamp"), state.ctx);
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error, "Save as .docx to stamp");
});

test("stamp route refuses a stored stamp image that is disabled", async () => {
  const state = setup(ed);
  await seedStampAsset(state, false);
  const original = await samplePdf();
  await seedDocument(state, "STAMP-DISABLED-01", "disabled.pdf", original);
  const response = await route(post("/api/documents/STAMP-DISABLED-01/stamp"), state.ctx);
  assert.equal(response.status, 409);
  assert.equal(
    (await response.json()).error,
    "The institutional stamp image is not available or is disabled."
  );
});
