import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workspace = await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url), "utf8");
const types = await readFile(new URL("../src/documents/irpaDocumentTypes.mjs", import.meta.url), "utf8");

test("every controlled issuance type renders through the V2 IRPA letterhead and QR PDF layout", () => {
  for (const required of [
    "async function renderLetterheadPdf({spec,fields,issued})",
    "async function loadLetterheadPng()",
    'fetch("/assets/letterhead.svg"',
    "encodeQrMatrix(issued.verificationUrl)",
    'section("Document title and control")',
    'section("Document particulars")',
    'section("Review and authorisation")',
    'section("Final release and archive")',
    "approvedByUid",
    "Date-time (EAT)",
    "Comments",
    "const reviewTable=(entries)=>",
    "ensure(mm(100));",
    "approvedAt",
    "SCAN TO VERIFY IRPA DOCUMENT",
    '"Page "+(index+1)+" of "+pages.length',
    "No review-stage record was returned by the issuing service.",
    "Awaiting completed server-side approval"
  ]) assert.ok(workspace.includes(required), "missing V2 document output element: "+required);
  assert.ok(workspace.includes("const amountValue=fields.amount??fields.estimatedAmount"));
});

test("all selected document types generate the standard PDF while finance retains its Excel archive", () => {
  assert.match(workspace, /const financeWorkbook=pending\.spec\.department==="Finance"\?buildFinanceWorkbook\(\{spec:pending\.spec,fields:pending\.fields,issued:\{\.\.\.pending\.result\}\}\):null/);
  assert.match(workspace, /attachIssuedIrpaDocumentPdf\(pending\.result\.documentId,pdfBytes,financeWorkbook\)/);
  assert.match(workspace, /if\(financeWorkbook\)downloadIssuedWorkbook\(financeWorkbook,pending\.result\.reference\)/);
});

test("the selector drives only the selected type's declared fields", () => {
  assert.match(workspace, /onChange=\{event=>updateType\(event\.target\.value\)\}/);
  assert.match(workspace, /spec\?\.fields\.map\(key=>/);
  assert.match(workspace, /setValues\(initialFields\(IRPA_DOCUMENT_TYPES\[next\]\)\)/);
  assert.match(types, /DOCUMENT_REGISTER:/);
});


test("issued records expose repeat downloads for the archived PDF and Finance Excel workbook", () => {
  assert.match(workspace, /fileId:attachment\.fileId\|\|null/);
  assert.match(workspace, /Download issued PDF/);
  assert.match(workspace, /downloadLifecycleDocument\(issued\.documentId,issued\.fileId\)/);
  assert.match(workspace, /Download archived Excel workbook/);
  assert.match(workspace, /downloadLifecycleDocument\(issued\.documentId,issued\.workbookFileId\)/);
});
