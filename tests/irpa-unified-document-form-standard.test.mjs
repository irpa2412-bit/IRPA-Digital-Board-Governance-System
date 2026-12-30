import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import * as XLSX from "xlsx";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const workspace = await read("src/documents/IrpaDocumentIssueWorkspace.jsx");
const output = await read("src/documents/irpaFormDocumentOutput.mjs");
const letterheadSvg = await read("public/assets/letterhead.svg");
const types = await read("src/documents/irpaDocumentTypes.mjs");
const outputActions = await read("src/documents/IrpaFormOutputActions.jsx");
const readabilityCss = await read("src/styles/portal-readability-standard.css");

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
    'target.drawText("Verify: " + verificationUrl'
  ]) assert.ok(output.includes(required), "missing 16 December document element: " + required);
  assert.match(workspace, /async function renderLetterheadPdf\(\{spec,fields,issued\}\)/);
  assert.match(workspace, /return buildIrpaFormPdf\(/);
});

test("every controlled issuance type generates Excel and PDF while preserving the Finance-only workbook archive contract", () => {
  assert.match(workspace, /const excelWorkbook=await buildIrpaFormWorkbookForIssue\(/);
  assert.match(workspace, /const financeWorkbook=pending\.spec\.department==="Finance"\?excelWorkbook:null/);
  assert.match(workspace, /attachIssuedIrpaDocumentPdf\(pending\.result\.documentId,pdfBytes,financeWorkbook\)/);
  assert.match(workspace, /downloadIssuedWorkbook\(excelWorkbook,pending\.result\.reference\)/);
  assert.match(workspace, /localWorkbookBytes:excelWorkbook/);
  assert.match(workspace, /workbookFileId:attachment\.workbookFileId\|\|null/);
  assert.match(workspace, /Download Excel copy/);
  assert.match(workspace, /Download archived Excel workbook/);
  assert.match(output, /export async function buildIrpaFormWorkbook\(/);
  assert.match(output, /xl\/media\/irpa-emblem\.png/);
  assert.match(output, /xl\/drawings\/drawing1\.xml/);
  assert.match(output, /Times New Roman/);
});

test("the Donor Invoice keeps donor particulars, amount wording, and receiving-bank/payment particulars", () => {
  assert.match(workspace, /function documentOutputTitle\(spec\)/);
  assert.match(workspace, /\["DONOR","INVOICE"\]\.join\(" "\)/);
  assert.match(workspace, /const donorInvoiceLabels=/);
  assert.match(workspace, /amount:"Amount"/);
  assert.match(workspace, /if\(spec\.code==="INV"\)/);
  assert.match(workspace, /BENEFICIARY A\/C NAME/);
  assert.match(workspace, /BENEFICIARY A\/C NUMBER/);
  for (const label of ["Donor Name","Donor Address","Grant Reference","Funding Agreement Date","Funding Period","Description","Payment Due Date"]) {
    assert.ok(workspace.includes(label), "missing historical donor-invoice label: " + label);
  }
  assert.match(output, /showAmountWordsWithDate/);
  assert.match(output, /amountInWords\(/);
  assert.match(output, /"Amount in words"/);
});

test("Excel download contains the IRPA emblem, letterhead details, styled heading and printable particulars", async () => {
  const { buildIrpaFormWorkbook } = await import("../src/documents/irpaFormDocumentOutput.mjs");
  const priorFetch = globalThis.fetch;
  const priorDocument = globalThis.document;
  const emblemMatch = letterheadSvg.match(/data:image\/png;base64,([^"]+)/);
  const logoBytesForCanvas = Uint8Array.from(Buffer.from(emblemMatch[1], "base64"));
  globalThis.document = { createElement: tag => {
    assert.equal(tag, "canvas");
    return { width: 0, height: 0, getContext: () => ({ fillStyle: "", fillRect() {} }), toBlob: callback => callback(new Blob([logoBytesForCanvas], { type: "image/png" })) };
  }};
  globalThis.fetch = async url => {
    assert.equal(String(url), "/assets/letterhead.svg");
    return { ok: true, text: async () => letterheadSvg };
  };
  try {
    const bytes = await buildIrpaFormWorkbook({
      title: "DONOR INVOICE",
      reference: "IRPA-INV-2026-000026",
      issuedAt: "2026-12-16T09:00:00.000Z",
      status: "ISSUED",
      fields: [
        { label: "Donor Name", value: "Example Funder" },
        { label: "Date", value: "2026-12-16" },
        { label: "Amount", value: "1250000" },
        { label: "Currency", value: "TZS" },
        { label: "Unused optional field", value: "   " },
        { label: "Unused nullable field", value: null },
        { label: "Approval required", value: false },
        { label: "Number of items", value: 0 }
      ],
      verificationUrl: "https://irpa.or.tz/verify/IRPA-INV-2026-000026"
    });
    const zip = await JSZip.loadAsync(bytes);
    for (const path of [
      "xl/styles.xml",
      "xl/media/irpa-emblem.png",
      "xl/media/irpa-qr.png",
      "xl/drawings/drawing1.xml",
      "xl/drawings/_rels/drawing1.xml.rels",
      "xl/worksheets/_rels/sheet1.xml.rels"
    ]) assert.ok(zip.file(path), "missing branded Excel part " + path);
    const drawing = await zip.file("xl/drawings/drawing1.xml").async("string");
    const styles = await zip.file("xl/styles.xml").async("string");
    const sheetXml = await zip.file("xl/worksheets/sheet1.xml").async("string");
    assert.match(drawing, /IRPA Emblem/);
    assert.match(drawing, /r:embed="rId1"/);
    assert.match(drawing, /IRPA Document Reference QR/);
    assert.match(drawing, /r:embed="rId2"/);
    assert.ok((await zip.file("xl/drawings/_rels/drawing1.xml.rels").async("string")).includes('Target="../media/irpa-qr.png"'));
    assert.ok(zip.file("xl/media/irpa-qr.png"));
    assert.match(styles, /Times New Roman/);
    assert.match(styles, /FF176437/);
    assert.match(sheetXml, /<drawing r:id="rId1"\/>/);
    const logo = await zip.file("xl/media/irpa-emblem.png").async("uint8array");
    assert.deepEqual(Array.from(logo.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    const parsed = XLSX.read(bytes, { type: "array" });
    const rows = XLSX.utils.sheet_to_json(parsed.Sheets["IRPA Form"], { header: 1 });
    assert.equal(rows[0][1], "IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)");
    assert.equal(rows[4][2], "Scan to verify");
    assert.equal(rows[5][0], "DONOR INVOICE");
    assert.ok(rows.some(row => row[0] === "Donor Name" && row[1] === "Example Funder"));
    assert.ok(!rows.some(row => ["Verification URL", "NGO Registration No.", "Institutional motto"].includes(row[0])), "generic form output must not append unrelated footer fields");
    assert.ok(!rows.some(row => row[0] === "Unused optional field"), "blank optional fields must be omitted");
    assert.ok(rows.some(row => row[0] === "Approval required" && row[1] === "false"), "false is a meaningful submitted value");
    assert.ok(rows.some(row => row[0] === "Number of items" && row[1] === "0"), "zero is a meaningful submitted value");
  } finally {
    globalThis.fetch = priorFetch;
    globalThis.document = priorDocument;
  }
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


test("form document output omits unpopulated optional fields and keeps the three output actions readable", () => {
  assert.match(output, /return entries\.filter\(field => hasFormValue\(field\.value\)\)/);
  assert.match(output, /canvas\.width = 3176/);
  assert.match(output, /canvas\.height = 4492/);
  assert.match(letterheadSvg, /x="48" y="20" width="145" height="158"/);
  assert.match(outputActions, /minHeight: 48/);
  assert.match(outputActions, /fontSize: 14/);
  assert.match(readabilityCss, /\.irpa-form-output-actions > button \{[\s\S]*?background: #155b3b !important/);
  assert.match(readabilityCss, /\.irpa-form-output-actions > button:focus-visible/);
  assert.match(readabilityCss, /@media \(max-width: 600px\)[\s\S]*?\.irpa-form-output-actions > button/);
});
