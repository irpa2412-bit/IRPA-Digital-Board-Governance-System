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
    "No review-stage record returned by the issuing service.",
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

test("controlled-document destination portals remain aligned with the approved V4.1 inventory", async () => {
  const { IRPA_DOCUMENT_TYPES } = await import("../src/documents/irpaDocumentTypes.mjs");
  const destinations = {
    PROCUREMENT_REQUEST: "Documents Portal",
    REQUEST_FOR_QUOTATION: "Procurement Portal",
    PURCHASE_ORDER: "Procurement Portal",
    GOODS_SERVICES_RECEIVED_NOTE: "Procurement Portal",
    DELIVERY_NOTE: "Procurement Portal",
    PAYMENT_VOUCHER: "Finance Portfolio",
    DONOR_INVOICE_FUND_REQUEST: "Finance Portfolio",
    CASH_RECEIPT: "Finance Portfolio",
    INVOICE: "Finance Portfolio",
    DONOR_INVOICE: "Documents Portal",
    EXPENSE_CLAIM_TRAVEL_AUTHORISATION: "Finance Portfolio",
    PETTY_CASH_IMPREST_VOUCHER: "Finance Portfolio",
    PETTY_CASH_VOUCHER: "Finance Portfolio",
    DONOR_FINANCIAL_REPORT: "Finance Portfolio"
  };
  for (const [type, expectedPortal] of Object.entries(destinations)) {
    const spec = IRPA_DOCUMENT_TYPES[type];
    assert.ok(spec, "missing controlled-document type: " + type);
    assert.equal(spec.destinationPortal || spec.portal, expectedPortal, type + " destination");
  }
  assert.equal(IRPA_DOCUMENT_TYPES.DOCUMENT_REGISTER.registration, false, "Document Register remains read-only");
  assert.equal(IRPA_DOCUMENT_TYPES.PETTY_CASH_IMPREST_VOUCHER.label, "Cash Imprest Voucher");
  assert.equal(IRPA_DOCUMENT_TYPES.PETTY_CASH_VOUCHER.label, "Petty Cash Voucher");
  assert.notEqual(IRPA_DOCUMENT_TYPES.PETTY_CASH_IMPREST_VOUCHER.code, IRPA_DOCUMENT_TYPES.PETTY_CASH_VOUCHER.code, "independent voucher references must remain distinct");
});
