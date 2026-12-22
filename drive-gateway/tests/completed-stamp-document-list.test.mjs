import test from "node:test";
import assert from "node:assert/strict";
import { selectCompletedStampDocuments } from "../src/electronic-stamp/completedDocuments.mjs";

const makeEnvelope = (id, completedAt, extra = {}) => ({
  id,
  createdBy: "owner-" + id,
  status: "Completed",
  signers: [{ id: "signer-1", status: "Signed" }],
  completion: { primaryStorageId: "storage-" + id, finalHash: "a".repeat(64), completedAt, fileName: id + ".pdf" },
  documentId: "DOC-" + id,
  externalReference: "IRPA-" + id,
  title: "Completed " + id,
  ...extra
});

test("completed stamp selector includes only actual, fully signed records with completion references", () => {
  const rows = [
    makeEnvelope("newest", "2026-12-20T10:00:00.000Z"),
    makeEnvelope("trial", "2026-12-19T10:00:00.000Z", { recordOrigin: "TRIAL" }),
    makeEnvelope("test", "2026-12-18T10:00:00.000Z", { trialData: true }),
    makeEnvelope("fixture", "2026-12-17T10:00:00.000Z", { fixture: true }),
    makeEnvelope("pending", "2026-12-16T10:00:00.000Z", { signers: [{ id: "s1", status: "Signed" }, { id: "s2", status: "Pending" }] }),
    makeEnvelope("incomplete", "2026-12-15T10:00:00.000Z", { completion: { finalHash: "a".repeat(64) } }),
    makeEnvelope("older", "2026-12-14T10:00:00.000Z")
  ];
  const result = selectCompletedStampDocuments(rows);
  assert.equal(result.total, 2);
  assert.deepEqual(result.documents.map(item => item.envelopeId), ["newest", "older"]);
  assert.deepEqual(Object.keys(result.documents[0]).sort(), ["completedAt", "documentId", "envelopeId", "fileName", "reference", "title"]);
  assert.equal("ownerUid" in result.documents[0], false);
  assert.equal("signers" in result.documents[0], false);
  assert.equal("finalHash" in result.documents[0], false);
});

test("completed stamp selector sorts newest first and applies bounded pagination", () => {
  const rows = Array.from({ length: 7 }, (_, index) => makeEnvelope("doc-" + index, "2026-12-" + String(20 - index).padStart(2, "0") + "T10:00:00.000Z"));
  const result = selectCompletedStampDocuments(rows, { limit: 3, offset: 2 });
  assert.equal(result.total, 7);
  assert.equal(result.limit, 3);
  assert.equal(result.offset, 2);
  assert.deepEqual(result.documents.map(item => item.envelopeId), ["doc-2", "doc-3", "doc-4"]);
  assert.equal(selectCompletedStampDocuments(rows, { limit: 1000, offset: -5 }).limit, 50);
  assert.equal(selectCompletedStampDocuments(rows, { limit: 1000, offset: -5 }).offset, 0);
});

test("completed stamp selector rejects envelopes without a verified owner identity", () => {
  const row = makeEnvelope("no-owner", "2026-12-20T10:00:00.000Z");
  delete row.createdBy;
  delete row.ownerUid;
  const result = selectCompletedStampDocuments([row]);
  assert.equal(result.total, 0);
  assert.deepEqual(result.documents, []);
});
