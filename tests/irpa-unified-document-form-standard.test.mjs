import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workspace = await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url), "utf8");
const types = await readFile(new URL("../src/documents/irpaDocumentTypes.mjs", import.meta.url), "utf8");

test("every controlled issuance type renders through the V2 IRPA letterhead and QR PDF layout", () => {
  assert.match(workspace, /async function renderLetterheadPdf\\(\\{spec,fields,issued\\}\\)\\s*\\{[\\s\\S]*?return renderFinancePdf\\(\\{spec,fields,issued\\}\\)/);
  assert.match(workspace, /async function loadLetterheadPng\\(\\)/);
  assert.match(workspace, /fetch\\("\\/assets\\/letterhead\\.svg"/);
  assert.match(workspace, /encodeQrMatrix\\(issued\\.verificationUrl\\)/);
  assert.match(workspace, /Document title and control/);
  assert.match(workspace, /Document particulars/);
  assert.match(workspace, /Review and authorisation/);
  assert.match(workspace, /Final release and archive/);
  assert.match(workspace, /approvedByUid/);
  assert.match(workspace, /approvedAt/);
  assert.match(workspace, /IRPA \\u00b7 /);
  assert.match(workspace, /Page \+\\(index\\+1\\)\+ " of "\+pages\\.length/);
  assert.match(workspace, /SCAN TO VERIFY IRPA DOCUMENT/);
  assert.match(workspace, /const amountValue=fields\\.amount\\?\\?fields\\.estimatedAmount/);
  assert.match(workspace, /No review-stage record was returned by the issuing service/);
  assert.match(workspace, /Awaiting completed server-side approval/);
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
