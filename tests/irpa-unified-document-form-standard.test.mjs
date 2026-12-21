import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workspace = await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url), "utf8");
const types = await readFile(new URL("../src/documents/irpaDocumentTypes.mjs", import.meta.url), "utf8");

test("every controlled issuance type renders through the same letterhead, logo and QR PDF layout", () => {
  assert.match(workspace, /async function renderLetterheadPdf\(\{spec,fields,issued\}\)\s*\{[\s\S]*?return renderFinancePdf\(\{spec,fields,issued\}\)/);
  assert.match(workspace, /async function loadLetterheadPng\(\)/);
  assert.match(workspace, /fetch\("\/assets\/letterhead\.svg"/);
  assert.match(workspace, /encodeQrMatrix\(issued\.verificationUrl\)/);
  assert.match(workspace, /const drawPageStationery=target=>/);
  assert.match(workspace, /IRPA LIVE AUTHENTICITY CHECK/);
  assert.match(workspace, /Scan to verify/);
  assert.match(workspace, /fields\.authorisationStatus==="APPROVED"/);
  assert.match(workspace, /drawPageStationery\(page\);y=mm\(220\)/);
  assert.match(workspace, /const amountValue=fields\.amount\?\?fields\.estimatedAmount/);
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
