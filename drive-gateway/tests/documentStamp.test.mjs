import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStampAuditEntry,
  requireExecutiveDirector,
  stampDocumentType,
  verifyStampRestoration
} from "../src/documentStamp.mjs";

const ed = { uid: "ed-test-uid", roles: ["Executive Director"] };
const nonEd = { uid: "staff-test-uid", roles: ["Board Secretary"] };

test("stamp authorization requires the exact Executive Director role", () => {
  assert.equal(requireExecutiveDirector(ed), ed);
  assert.throws(() => requireExecutiveDirector(nonEd), { status: 403 });
  assert.throws(() => requireExecutiveDirector({ uid: "x", roles: ["Administrator"] }), { status: 403 });
});

test("stamp format detection refuses legacy .doc with the required message", () => {
  assert.equal(stampDocumentType("minutes.PDF"), "pdf");
  assert.equal(stampDocumentType("minutes.docx"), "docx");
  assert.throws(() => stampDocumentType("minutes.doc"), { status: 415, message: "Save as .docx to stamp" });
  assert.throws(() => stampDocumentType("minutes.rtf"), { status: 415 });
});

test("audit payload records actor, document, action, EAT zone and before/after hashes", async () => {
  const before = new TextEncoder().encode("original");
  const after = new TextEncoder().encode("stamped");
  const entry = await buildStampAuditEntry({
    user: ed,
    documentId: "DOC-123",
    action: "STAMP",
    beforeBytes: before,
    afterBytes: after,
    now: new Date("2026-12-09T04:00:00.000Z")
  });
  assert.equal(entry.userUid, ed.uid);
  assert.equal(entry.documentId, "DOC-123");
  assert.equal(entry.action, "STAMP");
  assert.equal(entry.occurredAt, "2026-12-09T04:00:00.000Z");
  assert.equal(entry.timeZone, "Africa/Dar_es_Salaam");
  assert.match(entry.beforeSha256, /^[a-f0-9]{64}$/);
  assert.match(entry.afterSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(entry.beforeSha256, entry.afterSha256);
  await assert.rejects(buildStampAuditEntry({
    user: nonEd, documentId: "DOC-123", action: "STAMP",
    beforeBytes: before, afterBytes: after
  }), { status: 403 });
});

test("restoration is accepted only when the restored bytes match the original SHA-256", async () => {
  const original = new TextEncoder().encode("exact original document bytes");
  const digest = await crypto.subtle.digest("SHA-256", original);
  const expected = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
  const verified = await verifyStampRestoration(original, expected);
  assert.equal(verified.verified, true);
  assert.equal(verified.restoredSha256, expected);
  await assert.rejects(verifyStampRestoration(new TextEncoder().encode("altered"), expected), { status: 409 });
});
