import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const workspace = await read("src/documents/IrpaDocumentIssueWorkspace.jsx");
const output = await read("src/documents/irpaFormDocumentOutput.mjs");
const types = await read("src/documents/irpaDocumentTypes.mjs");

test("controlled documents use the 16 December stationery composition for final PDF output", () => {
  for (const required of [
    'fetch("/assets/letterhead.svg"',
    "StandardFonts.TimesRoman",
    "StandardFonts.TimesRomanBold",
    'page.drawImage(letterhead, { x: 0, y: 0, width: pageWidth, height: pageHeight })',
    'page.drawText(String(title || "IRPA FORM").toUpperCase()',
    'page.drawText("Reference: " + reference',
    'page.drawText("Date issued: " + dateText',
    'target.drawText(verificationUrl ? "Scan to verify" : (qrValue && !/DRAFT|NOT SUBMITTED/i.test(String(status||"")) ? "Request reference only" : "Draft review only"), {',
    'target.drawText("NGO Registration No.: " + IRPA_REGISTRATION_NUMBER',
    'target.drawText("Verify: " + verificationUrl'
  ]) assert.ok(output.includes(required), "missing 16 December document element: " + required);
  assert.match(workspace, /async function renderLetterheadPdf\(\{spec,fields,issued\}\)/);
  assert.match(workspace, /return buildIrpaFormPdf\(/);
});

test("every controlled issuance type generates Excel and PDF while preserving the Finance-only workbook archive contract", () => {
  assert.match(workspace, /const excelWorkbook=buildIrpaFormWorkbookForIssue\(/);
  assert.match(workspace, /const financeWorkbook=pending\.spec\.department==="Finance"\?excelWorkbook:null/);
  assert.match(workspace, /attachIssuedIrpaDocumentPdf\(pending\.result\.documentId,pdfBytes,financeWorkbook\)/);
  assert.match(workspace, /downloadIssuedWorkbook\(excelWorkbook,pending\.result\.reference\)/);
  assert.match(workspace, /localWorkbookBytes:excelWorkbook/);
  assert.match(workspace, /workbookFileId:attachment\.workbookFileId\|\|null/);
  assert.match(workspace, /Download Excel copy/);
  assert.match(workspace, /Download archived Excel workbook/);
  assert.match(output, /export function buildIrpaFormWorkbook\(/);
});

test("the Donor Invoice keeps donor particulars, amount wording, and receiving-bank/payment particulars", () => {
  assert.match(workspace, /function documentOutputTitle\(spec\)/);
  assert.match(workspace, /"DONOR INVOICE"/);
  assert.match(workspace, /const donorInvoiceLabels=/);
  assert.match(workspace, /amount:"Amount"/);
  assert.match(workspace, /if\(spec\.code==="INV"\)/);
  assert.match(workspace, /BENEFICIARY A\/C NAME/);
  assert.match(workspace, /BENEFICIARY A\/C NUMBER/);
  for (const label of ["Donor Name","Donor Address","Grant Reference","Funding Agreement Date","Funding Period","Description","Payment Due Date"]) {
    assert.ok(workspace.includes(label), "missing historical donor-invoice label: " + label);
  }
  assert.match(output, /const wordsAfterIndex = dateFieldIndex >= 0 \? dateFieldIndex : amountFieldIndex/);
  assert.match(output, /Request reference only — no public verification URL/);
  assert.match(output, /amountInWords\(/);
  assert.match(output, /"Amount in words"/);
});

test("the selector continues to render only the selected controlled type's declared fields", () => {
  assert.match(workspace, /onChange=\{event=>updateType\(event\.target\.value\)\}/);
  assert.match(workspace, /spec\?\.fields\.map\(key=>/);
  assert.match(workspace, /setValues\(initialFields\(IRPA_DOCUMENT_TYPES\[next\]\)\)/);
  assert.match(types, /DOCUMENT_REGISTER:/);
});

test("all IRPA document outputs are A4, printable, and use the same workbook/PDF content projection", () => {
  assert.match(output, /const pageWidth = mm\(210\)/);
  assert.match(output, /const pageHeight = mm\(297\)/);
  assert.match(output, /export function printIrpaFormPdf\(/);
  assert.match(output, /frame\.contentWindow\?\.print\(\)/);
  assert.match(output, /export function downloadIrpaFormWorkbook\(/);
  assert.match(output, /export function downloadIrpaFormPdf\(/);
  assert.match(output, /normaliseFields\(fields\)/);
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
