import * as XLSX from "xlsx";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { encodeQrMatrix } from "./qrCode.mjs";
import { amountInWords, IRPA_REGISTRATION_NUMBER } from "./irpaDocumentTypes.mjs";

const mm = value => value * 72 / 25.4;
const PDF_MIME = "application/pdf";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const displayValue = value => {
  if (Array.isArray(value)) return value.map(displayValue).join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  const text = String(value ?? "").trim();
  return text || "Not provided";
};
const safeExcelValue = value => {
  const text = displayValue(value);
  return /^[=+@-]/.test(text) ? "'" + text : text;
};
const safeFilename = value => String(value || "IRPA-Form")
  .trim().replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "IRPA-Form";
const normaliseFields = fields => {
  if (Array.isArray(fields)) return fields.map((field, index) => ({
    name: String(field?.name || field?.label || "field-" + (index + 1)),
    label: String(field?.label || field?.name || "Field " + (index + 1)),
    value: field?.value
  }));
  return Object.entries(fields || {}).map(([name, value]) => ({
    name,
    label: name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, c => c.toUpperCase()),
    value
  }));
};
const wrapText = (value, font, size, maxWidth) => {
  const words = String(value ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const next = current ? current + " " + word : word;
    if (current && font.widthOfTextAtSize(next, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ["—"];
};

async function loadLetterheadPng() {
  const response = await fetch("/assets/letterhead.svg", { cache: "no-store" });
  if (!response.ok) throw new Error("The approved 16 December IRPA letterhead could not be loaded.");
  const objectUrl = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = objectUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1588;
    canvas.height = 2246;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable for IRPA letterhead rendering.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("IRPA letterhead PNG conversion failed.")), "image/png");
    });
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * One spreadsheet representation for every IRPA form family.
 * The field list is the caller's already-authorised form projection.
 */
function setXlsxCellStyle(xml, cellReference, styleIndex) {
  const expression = new RegExp("<c\\b([^>]*\\br=\"" + cellReference + "\"[^>]*)>");
  return xml.replace(expression, (whole, attributes) => {
    const updated = /\bs="/.test(attributes)
      ? attributes.replace(/\bs="[^"]*"/, "s=\"" + styleIndex + "\"")
      : attributes + " s=\"" + styleIndex + "\"";
    return "<c" + updated + ">";
  });
}
function appendXlsxCollection(xml, tagName, additions) {
  const expression = new RegExp("(<" + tagName + "\\b)([^>]*)(>)([\\s\\S]*?)(</" + tagName + ">)");
  const match = xml.match(expression);
  if (!match) throw new Error("Excel workbook is missing its " + tagName + " style collection.");
  const count = Number((match[2].match(/\bcount="(\d+)"/) || [])[1] || 0);
  const attributes = match[2].replace(/\s+count="\d+"/, "") + " count=\"" + (count + additions.length) + "\"";
  return {
    xml: xml.replace(expression, match[1] + attributes + match[3] + match[4] + additions.join("") + match[5]),
    baseIndex: count
  };
}
async function createQrPng(payload) {
  if (!payload) return null;
  const matrix = encodeQrMatrix(payload);
  const canvas = document.createElement("canvas");
  const size = 360;
  const quiet = 4;
  const moduleSize = size / (matrix.length + quiet * 2);
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable for IRPA Excel QR generation.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#17212b";
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect(
      Math.floor((x + quiet) * moduleSize),
      Math.floor((y + quiet) * moduleSize),
      Math.ceil(moduleSize),
      Math.ceil(moduleSize)
    );
  }));
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(value => value ? resolve(value) : reject(new Error("IRPA Excel QR conversion failed.")), "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}
async function brandXlsxWorkbook(workbookBytes, headerRow, metadataRows, fieldRows, footerRows, qrPayload = "") {
  const response = await fetch("/assets/letterhead.svg", { cache: "no-store" });
  if (!response.ok) throw new Error("The approved 16 December IRPA letterhead could not be loaded for Excel output.");
  const svg = await response.text();
  const logoMatch = svg.match(/data:image\/png;base64,([^"]+)/);
  if (!logoMatch) throw new Error("The approved IRPA emblem could not be extracted for Excel output.");
  const logoBytes = Uint8Array.from(atob(logoMatch[1]), character => character.charCodeAt(0));
  const qrBytes = await createQrPng(qrPayload);

  const zip = await JSZip.loadAsync(workbookBytes);
  const stylesFile = zip.file("xl/styles.xml");
  const sheetFile = zip.file("xl/worksheets/sheet1.xml");
  const contentTypesFile = zip.file("[Content_Types].xml");
  if (!stylesFile || !sheetFile || !contentTypesFile) throw new Error("The generated Excel workbook is incomplete.");

  let styles = await stylesFile.async("string");
  const fonts = appendXlsxCollection(styles, "fonts", [
    '<font><b/><sz val="12"/><color rgb="FF176437"/><name val="Times New Roman"/><family val="1"/></font>',
    '<font><b/><sz val="16"/><color rgb="FF17212B"/><name val="Times New Roman"/><family val="1"/></font>',
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Times New Roman"/><family val="1"/></font>',
    '<font><b/><sz val="10"/><color rgb="FF17212B"/><name val="Times New Roman"/><family val="1"/></font>',
    '<font><sz val="10"/><color rgb="FF17212B"/><name val="Times New Roman"/><family val="1"/></font>',
    '<font><i/><sz val="9"/><color rgb="FF176437"/><name val="Times New Roman"/><family val="1"/></font>'
  ]);
  styles = fonts.xml;
  const fills = appendXlsxCollection(styles, "fills", [
    '<fill><patternFill patternType="solid"><fgColor rgb="FF176437"/><bgColor indexed="64"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEAF2EC"/><bgColor indexed="64"/></patternFill></fill>'
  ]);
  styles = fills.xml;
  const borders = appendXlsxCollection(styles, "borders", [
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFD4DED8"/></bottom><diagonal/></border>',
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FF176437"/></bottom><diagonal/></border>'
  ]);
  styles = borders.xml;
  const font = fonts.baseIndex, fill = fills.baseIndex, border = borders.baseIndex;
  const cellFormats = appendXlsxCollection(styles, "cellXfs", [
    '<xf numFmtId="0" fontId="' + font + '" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="' + (font + 1) + '" fillId="0" borderId="' + (border + 1) + '" xfId="0" applyFont="1" applyBorder="1"/>',
    '<xf numFmtId="0" fontId="' + (font + 2) + '" fillId="' + fill + '" borderId="' + (border + 1) + '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>',
    '<xf numFmtId="0" fontId="' + (font + 3) + '" fillId="0" borderId="' + border + '" xfId="0" applyFont="1" applyBorder="1"/>',
    '<xf numFmtId="0" fontId="' + (font + 4) + '" fillId="0" borderId="' + border + '" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="' + (font + 5) + '" fillId="0" borderId="' + (border + 1) + '" xfId="0" applyFont="1" applyBorder="1"/>',
    '<xf numFmtId="0" fontId="' + (font + 4) + '" fillId="' + (fill + 1) + '" borderId="' + border + '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="' + (font + 4) + '" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>'
  ]);
  const baseStyle = cellFormats.baseIndex;
  styles = cellFormats.xml;
  zip.file("xl/styles.xml", styles);

  let worksheet = await sheetFile.async("string");
  worksheet = setXlsxCellStyle(worksheet, "B1", baseStyle);
  if (qrPayload) worksheet = setXlsxCellStyle(worksheet, "C5", baseStyle + 7);
  for (const row of [2, 3, 4]) worksheet = setXlsxCellStyle(worksheet, "B" + row, baseStyle + 7);
  worksheet = setXlsxCellStyle(worksheet, "A6", baseStyle + 1);
  for (const row of metadataRows) {
    worksheet = setXlsxCellStyle(worksheet, "A" + row, baseStyle + 3);
    worksheet = setXlsxCellStyle(worksheet, "B" + row, baseStyle + 4);
  }
  worksheet = setXlsxCellStyle(worksheet, "A" + headerRow, baseStyle + 2);
  worksheet = setXlsxCellStyle(worksheet, "B" + headerRow, baseStyle + 2);
  for (const row of fieldRows) {
    worksheet = setXlsxCellStyle(worksheet, "A" + row, baseStyle + 3);
    worksheet = setXlsxCellStyle(worksheet, "B" + row, baseStyle + 4);
  }
  for (const row of footerRows) {
    worksheet = setXlsxCellStyle(worksheet, "A" + row, baseStyle + 5);
    worksheet = setXlsxCellStyle(worksheet, "B" + row, baseStyle + 5);
  }
  if (!/xmlns:r=/.test(worksheet)) worksheet = worksheet.replace("<worksheet ", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  worksheet = worksheet.replace("</worksheet>", '<drawing r:id="rId1"/></worksheet>');
  zip.file("xl/worksheets/sheet1.xml", worksheet);

  zip.file("xl/worksheets/_rels/sheet1.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>' +
    '</Relationships>');
  zip.file("xl/drawings/drawing1.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<xdr:oneCellAnchor>' +
    '<xdr:from><xdr:col>0</xdr:col><xdr:colOff>45720</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>45720</xdr:rowOff></xdr:from>' +
    '<xdr:ext cx="914400" cy="1051560"/>' +
    '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="IRPA Emblem"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>' +
    '<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>' +
    '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="1051560"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>' +
    '<xdr:clientData/></xdr:oneCellAnchor>' +
    (qrBytes
      ? '<xdr:oneCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:colOff>45720</xdr:colOff><xdr:row>5</xdr:row><xdr:rowOff>45720</xdr:rowOff></xdr:from>' +
        '<xdr:ext cx="762000" cy="762000"/>' +
        '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="3" name="IRPA Document Reference QR"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>' +
        '<xdr:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>' +
        '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="762000" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>' +
        '<xdr:clientData/></xdr:oneCellAnchor>'
      : "") + '</xdr:wsDr>');
  zip.file("xl/drawings/_rels/drawing1.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/irpa-emblem.png"/>' +
    (qrBytes ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/irpa-qr.png"/>' : "") +
    '</Relationships>');
  zip.file("xl/media/irpa-emblem.png", logoBytes);
  if (qrBytes) zip.file("xl/media/irpa-qr.png", qrBytes);

  let contentTypes = await contentTypesFile.async("string");
  if (!/<Default\b[^>]*Extension="png"/i.test(contentTypes)) {
    contentTypes = contentTypes.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>');
  }
  contentTypes = contentTypes.replace("</Types>", '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
  zip.file("[Content_Types].xml", contentTypes);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

/**
 * One spreadsheet representation for every IRPA form family.
 * The field list is the caller's already-authorised form projection.
 */
export async function buildIrpaFormWorkbook({
  title,
  fields = [],
  reference = "",
  issuedAt = "",
  status = "",
  verificationUrl = "",
  qrValue = ""
}) {
  const entries = normaliseFields(fields);
  const rows = [
    ["", "IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)"],
    ["", "Sokoine Road, House No. 1, Longido, Arusha, Tanzania"],
    ["", "Website: irpa.or.tz  |  Email: info@irpa.or.tz"],
    ["", "Contact: +255 784 777 760"],
    ["", "", verificationUrl ? "Scan to verify" : (qrValue ? (/DRAFT|NOT SUBMITTED/i.test(String(status||"")) ? "Draft review only" : "Request reference only") : "")],
    [String(title || "IRPA FORM").toUpperCase(), ""],
    ["Reference", reference || "Not yet allocated"],
    ["Date issued / prepared", issuedAt ? new Date(issuedAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam" }) : "Not recorded"],
    ...(status ? [["Status", status]] : []),
    ["NGO Registration No.", IRPA_REGISTRATION_NUMBER],
    ["PARTICULARS", "DETAILS"],
  ];
  const amountFieldIndex = entries.findIndex(field => /^(amount|estimated amount)$/i.test(field.label));
  const dateFieldIndex = entries.findIndex(field => /^date$/i.test(field.label) || /^date$/i.test(field.name));
  const amountField = amountFieldIndex >= 0 ? entries[amountFieldIndex] : null;
  const currencyField = entries.find(field => /^currency$/i.test(field.label));
  let amountWordsRow = null;
  if (amountField && amountField.value !== undefined && String(amountField.value).trim() !== "") {
    try {
      amountWordsRow = ["Amount in words", amountInWords(Number(amountField.value), String(currencyField?.value || "TZS").toUpperCase())];
    } catch {
      // The entered amount remains present; invalid values are not silently rewritten.
    }
  }
  const wordsAfterIndex = dateFieldIndex >= 0 ? dateFieldIndex : amountFieldIndex;
  const fieldRows = [];
  entries.forEach((field, index) => {
    rows.push([field.label, safeExcelValue(field.value)]);
    fieldRows.push(rows.length);
    if (amountWordsRow && index === wordsAfterIndex) {
      rows.push(amountWordsRow);
      fieldRows.push(rows.length);
    }
  });
  rows.push(
    ["Verification URL", verificationUrl || (qrValue ? (/DRAFT|NOT SUBMITTED/i.test(String(status||"")) ? "Draft reference only — not an issued-document verification URL" : "Request reference only — no public verification URL") : "Not available")],
    ["Institutional motto", "IRPA — Pastoral Prosperity"]
  );
  const footerRows = [rows.length - 1, rows.length];

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [{ wch: 26 }, { wch: 72 }, { wch: 18 }];
  const headerRow = rows.findIndex(row => row[0] === "PARTICULARS") + 1;
  sheet["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 3, c: 0 } },
    { s: { r: 5, c: 0 }, e: { r: 5, c: 1 } }
  ];
  sheet["!rows"] = [
    { hpt: 24 }, { hpt: 18 }, { hpt: 18 }, { hpt: 18 }, { hpt: 16 },
    { hpt: 28 }, { hpt: 20 }, { hpt: 20 }, ...(status ? [{ hpt: 20 }] : []),
    { hpt: 20 }, { hpt: 22 },
    ...fieldRows.map(() => ({ hpt: 28 }))
  ];
  sheet["!freeze"] = { xSplit: 0, ySplit: headerRow, topLeftCell: "A" + (headerRow + 1), activePane: "bottomLeft", state: "frozen" };
  sheet["!autofilter"] = { ref: "A" + headerRow + ":B" + Math.max(headerRow + 1, rows.length - 2) };
  sheet["!pageSetup"] = { orientation: "portrait", paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  sheet["!margins"] = { left: 0.25, right: 0.25, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "IRPA Form");
  workbook.Props = {
    Title: String(title || "IRPA Form"),
    Subject: "IRPA institutional form output",
    Author: "Improvement of Rangeland in Pastoral Areas",
    Company: "Improvement of Rangeland in Pastoral Areas (IRPA)"
  };
  const baseBytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  const metadataRows = rows.slice(6, headerRow - 1).map((_, index) => index + 7);
  return brandXlsxWorkbook(baseBytes, headerRow, metadataRows, fieldRows, footerRows, verificationUrl || qrValue);
}

/**
 * Recreates the 16 December 2026 document composition: full A4 stationery,
 * serif title and fields, reference/date at left, QR at upper-right,
 * registration footer, and the verification URL.
 */
export async function buildIrpaFormPdf({
  title,
  fields = [],
  reference = "",
  issuedAt = "",
  status = "",
  verificationUrl = "",
  qrValue = ""
}) {
  const entries = normaliseFields(fields);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const ink = rgb(0.12, 0.16, 0.19);
  const muted = rgb(0.35, 0.39, 0.42);
  const letterhead = await pdf.embedPng(await loadLetterheadPng());
  const qrPayload = verificationUrl || qrValue;
  let qr = [];
  if (qrPayload) qr = encodeQrMatrix(qrPayload);

  const pageWidth = mm(210);
  const pageHeight = mm(297);
  const left = mm(25);
  const contentWidth = mm(160);
  const bottomLimit = mm(40);
  const dateText = issuedAt
    ? new Date(issuedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })
    : "";
  let page;
  let contentY;

  const drawQr = target => {
    if (!qr.length) return;
    const qrSize = mm(28);
    const quiet = 4;
    const module = qrSize / (qr.length + quiet * 2);
    const x = mm(157);
    const y = mm(215);
    target.drawRectangle({ x, y, width: qrSize, height: qrSize, color: rgb(1, 1, 1) });
    for (let row = 0; row < qr.length; row++) {
      for (let column = 0; column < qr[row].length; column++) {
        if (qr[row][column]) {
          target.drawRectangle({
            x: x + module * (column + quiet),
            y: y + module * (qr.length + quiet - 1 - row),
            width: module,
            height: module,
            color: ink
          });
        }
      }
    }
    target.drawText(verificationUrl ? "Scan to verify" : (qrValue && !/DRAFT|NOT SUBMITTED/i.test(String(status||"")) ? "Request reference only" : "Draft review only"), {
      x, y: mm(210), size: 6, font: bold, color: muted
    });
  };

  const newPage = () => {
    page = pdf.addPage([pageWidth, pageHeight]);
    page.drawImage(letterhead, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    page.drawText(String(title || "IRPA FORM").toUpperCase(), {
      x: left, y: mm(242), size: 14, font: bold, color: ink, maxWidth: mm(125)
    });
    if (reference) page.drawText("Reference: " + reference, {
      x: left, y: mm(232), size: 9, font: bold, color: ink, maxWidth: mm(125)
    });
    if (dateText) page.drawText("Date issued: " + dateText, {
      x: left, y: mm(225), size: 9, font: regular, color: muted
    });
    if (status && /DRAFT|NOT SUBMITTED/i.test(status)) {
      page.drawText(String(status).toUpperCase(), {
        x: left, y: mm(218), size: 7, font: bold, color: rgb(0.55, 0.12, 0.12), maxWidth: mm(125)
      });
    }
    drawQr(page);
    contentY = mm(status && /DRAFT|NOT SUBMITTED/i.test(status) ? 208 : 210);
  };

  const ensureSpace = height => {
    if (!page || contentY - height < bottomLimit) newPage();
  };

  newPage();
  const amountFieldIndex = entries.findIndex(field => /^(amount|estimated amount)$/i.test(field.label));
  const dateFieldIndex = entries.findIndex(field => /^date$/i.test(field.label) || /^date$/i.test(field.name));
  const amountField = amountFieldIndex >= 0 ? entries[amountFieldIndex] : null;
  const currencyField = entries.find(field => /^currency$/i.test(field.label));
  let amountWords = "";
  if (amountField && amountField.value !== undefined && String(amountField.value).trim() !== "") {
    try {
      amountWords = amountInWords(Number(amountField.value), String(currencyField?.value || "TZS").toUpperCase());
    } catch {
      // Preserve the entered amount field even if the amount-in-words formatter rejects it.
    }
  }
  for (const [entryIndex, entry] of entries.entries()) {
    const label = String(entry.label || "Field").trim();
    const value = displayValue(entry.value);
    const labelLines = wrapText(label + ":", bold, 9, contentWidth);
    const valueLines = wrapText(value, regular, 9, contentWidth - mm(5));
    const showAmountWordsWithDate = Boolean(amountWords && entryIndex === dateFieldIndex);
    const amountLines = showAmountWordsWithDate
      ? wrapText("Amount in words: " + amountWords, bold, 8.5, contentWidth)
      : [];
    const height = labelLines.length * mm(4.4)
      + amountLines.length * mm(4.4)
      + valueLines.length * mm(4.4)
      + mm(showAmountWordsWithDate ? 2 : 3);
    ensureSpace(height);
    labelLines.forEach((lineText, index) => page.drawText(lineText, {
      x: left, y: contentY - index * mm(4.4), size: 9, font: bold, color: ink
    }));
    let valueY = contentY - labelLines.length * mm(4.4);
    if (showAmountWordsWithDate) {
      amountLines.forEach((lineText, index) => page.drawText(lineText, {
        x: left, y: valueY - index * mm(4.4), size: 8.5, font: bold, color: ink
      }));
      valueY -= amountLines.length * mm(4.4);
    }
    valueLines.forEach((lineText, index) => page.drawText(lineText, {
      x: left + mm(5), y: valueY - index * mm(4.4), size: 9, font: regular, color: ink
    }));
    contentY -= height;
  }

  const pages = pdf.getPages();
  pages.forEach((target, index) => {
    target.drawText("NGO Registration No.: " + IRPA_REGISTRATION_NUMBER, {
      x: left, y: mm(31), size: 8, font: regular, color: muted
    });
    if (verificationUrl) {
      target.drawText("Verify: " + verificationUrl, {
        x: left, y: mm(6), size: 5.5, font: regular, color: muted, maxWidth: mm(160)
      });
    } else if (qrValue) {
      target.drawText((/DRAFT|NOT SUBMITTED/i.test(String(status||"")) ? "Draft reference: " : "Request reference: ") + qrValue, {
        x: left, y: mm(6), size: 5.5, font: regular, color: muted, maxWidth: mm(160)
      });
    }
    if (pages.length > 1) {
      const pageLabel = "Page " + (index + 1) + " of " + pages.length;
      const width = regular.widthOfTextAtSize(pageLabel, 6);
      target.drawText(pageLabel, { x: mm(186) - width, y: mm(14), size: 6, font: regular, color: muted });
    }
  });
  return await pdf.save();
}

function triggerDownload(bytes, filename, contentType) {
  const blob = new Blob([bytes], { type: contentType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export function downloadIrpaFormWorkbook(bytes, reference = "IRPA-Form") {
  triggerDownload(bytes, safeFilename(reference) + ".xlsx", XLSX_MIME);
}
export function downloadIrpaFormPdf(bytes, reference = "IRPA-Form") {
  triggerDownload(bytes, safeFilename(reference) + ".pdf", PDF_MIME);
}
export function printIrpaFormPdf(bytes) {
  const blob = new Blob([bytes], { type: PDF_MIME });
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.title = "IRPA printable form";
  frame.style.position = "fixed";
  frame.style.width = "1px";
  frame.style.height = "1px";
  frame.style.opacity = "0";
  frame.style.pointerEvents = "none";
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
    window.setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 20000);
  };
  frame.src = url;
  document.body.appendChild(frame);
}
