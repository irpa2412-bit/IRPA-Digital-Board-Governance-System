import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  SELF_TEST_DOCUMENT_TIMEOUT_MS,
  SELF_TEST_PAGE_SIZE,
  SELF_TEST_PAGE_TIMEOUT_MS,
  decodeSelfTestPdfBase64,
  normalizeSelfTestReconcileResponse,
  safeSelfTestError
} from "../src/utils/signatureSelfTestSafety.mjs";

const selfTest = await readFile(new URL("../src/components/SignaturePathwaySelfTest.jsx", import.meta.url), "utf8");

test("signature self-test pages no more than 20 records in canonical document-ID order", () => {
  assert.equal(SELF_TEST_PAGE_SIZE, 20);
  assert.match(selfTest, /firestoreOrderBy\(firestoreDocumentId\(\)\)/);
  assert.match(selfTest, /firestoreLimit\(SELF_TEST_PAGE_SIZE\)/);
  assert.match(selfTest, /firestoreStartAfter\(startAfter\)/);
  assert.match(selfTest, /setHasMoreDocuments\(snapshot\.docs\.length === SELF_TEST_PAGE_SIZE\)/);
  assert.match(selfTest, /Next 20 documents/);
});

test("self-test processes one document at a time with per-document and page execution limits", () => {
  assert.equal(SELF_TEST_DOCUMENT_TIMEOUT_MS, 15_000);
  assert.equal(SELF_TEST_PAGE_TIMEOUT_MS, 60_000);
  assert.match(selfTest, /for \(let index = 0; index < documentRows\.length; index \+= 1\)/);
  assert.match(selfTest, /runSelfTestDocumentWithinLimit\(/);
  assert.doesNotMatch(selfTest, /runControlledDocumentDiagnosticBatch/);
  assert.match(selfTest, /Cancel self-test/);
  assert.match(selfTest, /controller\.abort/);
});

test("self-test downloads are bounded and require a one-record response tied to the requested document", () => {
  const valid = normalizeSelfTestReconcileResponse({
    ok: true,
    results: [{ documentId: "DOC-001", status: "match", fileId: "drive-1", reason: "matched" }]
  }, "DOC-001");
  assert.equal(valid.documentId, "DOC-001");
  assert.equal(valid.fileId, "drive-1");
  assert.throws(() => normalizeSelfTestReconcileResponse({ ok: true, results: [] }, "DOC-001"), /one-document/);
  assert.throws(() => normalizeSelfTestReconcileResponse({
    ok: true, results: [{ documentId: "DOC-002", status: "match" }]
  }, "DOC-001"), /does not match/);
  assert.throws(() => normalizeSelfTestReconcileResponse({
    ok: true, results: [{ documentId: "DOC-001" }, { documentId: "DOC-001" }]
  }, "DOC-001"), /one-document/);
});

test("self-test renders only the first PDF page at a reduced canvas size and releases resources", () => {
  assert.match(selfTest, /renderPdfPageToCanvas\(pdf, 1, canvas/);
  assert.match(selfTest, /maxWidth: 560/);
  assert.match(selfTest, /maxPixels: 1_500_000/);
  assert.match(selfTest, /await pdf\.destroy\(\)/);
  assert.doesNotMatch(selfTest, /for \(let pageNumber = 1; pageNumber <= pdf\.numPages/);
});

test("PDF base64 validation rejects oversized, malformed and non-PDF content", () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n");
  const base64 = btoa(String.fromCharCode(...pdfBytes));
  assert.deepEqual([...decodeSelfTestPdfBase64(base64)], [...pdfBytes]);
  assert.throws(() => decodeSelfTestPdfBase64("not base64"), /invalid or oversized/);
  assert.throws(() => decodeSelfTestPdfBase64(btoa("not a PDF")), /not a valid PDF/);
});

test("self-test error output suppresses bearer tokens and does not expose raw response payloads", () => {
  assert.equal(
    safeSelfTestError(new Error("PDF worker rejected request with Bearer abc.def.ghi")),
    "PDF worker rejected request with Bearer [redacted]"
  );
  assert.match(safeSelfTestError(Object.assign(new Error("private payload"), { httpStatus: 403 })), /HTTP 403/);
});
