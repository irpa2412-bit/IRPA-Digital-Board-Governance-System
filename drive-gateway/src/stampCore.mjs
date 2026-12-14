import { PDFDocument, degrees } from "pdf-lib";
import JSZip from "jszip";
import { validateDocxPackage } from "./docxSigning.mjs";
import { getPdfFieldBox } from "./pdf.mjs";
import { HttpError } from "./util.mjs";

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const text = value => new TextDecoder().decode(value);
const has = (bytes, signature) => signature.every((value, index) => bytes[index] === value);
const asBytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);

export async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", asBytes(bytes));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

export function detectFormat(input, filename = "") {
  const bytes = asBytes(input);
  if (has(bytes, OLE) || /\.doc$/i.test(String(filename))) {
    throw new HttpError(415, "Save as .docx to stamp");
  }
  if (bytes.length >= 5 && text(bytes.subarray(0, 5)) === "%PDF-") return "pdf";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) return "docx";
  throw new HttpError(415, "Only PDF and DOCX documents can be stamped.");
}

function imageKind(input) {
  const bytes = asBytes(input);
  if (has(bytes, PNG)) return { bytes, extension: "png", contentType: "image/png" };
  if (has(bytes, JPEG)) return { bytes, extension: "jpeg", contentType: "image/jpeg" };
  throw new Error("Stamp image must be a valid PNG or JPEG image.");
}

export async function stampPdf(input, stampImage, placement = {}) {
  const bytes = asBytes(input);
  if (detectFormat(bytes) !== "pdf") throw new Error("A PDF document is required.");
  const image = imageKind(stampImage);
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = pdf.getPages();
  const pageNumber = Number(placement.page ?? 1);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pages.length) throw new Error("Stamp placement references a missing PDF page.");
  const page = pages[pageNumber - 1];
  const { width: pageWidth, height: pageHeight } = page.getSize();
  const fieldBox = placement.field ? getPdfFieldBox(page, placement.field) : null;
  const x = Number(fieldBox?.x ?? placement.x ?? 36);
  const y = Number(fieldBox?.y ?? placement.y ?? 36);
  const width = Number(fieldBox?.width ?? placement.width ?? 120);
  const height = Number(fieldBox?.height ?? placement.height ?? 48);
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 || x < 0 || y < 0 || x + width > pageWidth || y + height > pageHeight) {
    throw new Error("Stamp placement is outside the selected PDF page.");
  }
  const rotation = Number(placement.rotation ?? 0);
  const opacity = Number(placement.opacity ?? 1);
  if (!Number.isFinite(rotation) || Math.abs(rotation) > 3600) throw new Error("Stamp rotation must be a finite angle between -3600 and 3600 degrees.");
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new Error("Stamp opacity must be between 0 and 1.");
  const embedded = image.extension === "png" ? await pdf.embedPng(image.bytes) : await pdf.embedJpg(image.bytes);
  page.drawImage(embedded, { x, y, width, height, rotate: degrees(rotation), opacity });
  return pdf.save();
}

function nextRelationshipId(xml) {
  const ids = [...xml.matchAll(/\bId=["']rId(\d+)["']/g)].map(match => Number(match[1]));
  return "rId" + (Math.max(0, ...ids) + 1);
}

function drawingXml(rId, index, width, height) {
  const cx = Math.round(width * 9525), cy = Math.round(height * 9525);
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="' + index + '" name="IRPA electronic stamp ' + index + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + index + '" name="IRPA electronic stamp"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}

export async function stampDocx(input, stampImage, placement = {}) {
  const bytes = asBytes(input);
  if (detectFormat(bytes) !== "docx") throw new Error("A DOCX document is required.");
  await validateDocxPackage(bytes);
  const image = imageKind(stampImage);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const documentPart = zip.file("word/document.xml");
  if (!documentPart) throw new Error("DOCX package is missing word/document.xml.");
  let xml = await documentPart.async("string");
  const paragraphs = [...xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)];
  if (!paragraphs.length) throw new Error("DOCX document has no paragraph for stamp placement.");
  const requested = Number(placement.paragraphIndex ?? paragraphs.length - 1);
  const stampWidth = Number(placement.width ?? 120);
  const stampHeight = Number(placement.height ?? 48);
  if (!Number.isInteger(requested) || requested < 0 || requested >= paragraphs.length) throw new Error("Stamp placement references a missing DOCX paragraph.");
  if (![stampWidth, stampHeight].every(Number.isFinite) || stampWidth <= 0 || stampHeight <= 0) throw new Error("DOCX stamp placement dimensions must be positive finite numbers.");
  const relsPath = "word/_rels/document.xml.rels";
  let rels = zip.file(relsPath)
    ? await zip.file(relsPath).async("string")
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const rId = nextRelationshipId(rels);
  const mediaName = "irpa-stamp-" + crypto.randomUUID() + "." + image.extension;
  rels = rels.replace("</Relationships>", '<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + mediaName + '"/></Relationships>');
  zip.file(relsPath, rels);
  zip.file("word/media/" + mediaName, image.bytes, { binary: true });
  const root = xml.match(/<w:document\b[^>]*>/)?.[0];
  if (!root) throw new Error("Unsupported DOCX document XML.");
  let updatedRoot = root;
  const namespaces = [
    ["wp", "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"],
    ["a", "http://schemas.openxmlformats.org/drawingml/2006/main"],
    ["pic", "http://schemas.openxmlformats.org/drawingml/2006/picture"],
    ["r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships"]
  ];
  for (const [prefix, uri] of namespaces) {
    if (!new RegExp("xmlns:" + prefix + "\\s*=").test(updatedRoot)) {
      updatedRoot = updatedRoot.slice(0, -1) + ' xmlns:' + prefix + '="' + uri + '">';
    }
  }
  xml = xml.replace(root, updatedRoot);
  let paragraphIndex = 0;
  xml = xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, paragraph => {
    if (paragraphIndex++ !== requested) return paragraph;
    return paragraph.replace("</w:p>", drawingXml(rId, requested + 1, stampWidth, stampHeight) + "</w:p>");
  });
  zip.file("word/document.xml", xml);
  let types = await zip.file("[Content_Types].xml").async("string");
  if (!types.toLowerCase().includes('extension="' + image.extension + '"')) {
    types = types.replace("</Types>", '<Default Extension="' + image.extension + '" ContentType="' + image.contentType + '"/></Types>');
    zip.file("[Content_Types].xml", types);
  }
  const output = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  await validateDocxPackage(output);
  return output;
}

export async function restoreOriginal(originalBytes, expectedSha256) {
  const bytes = asBytes(originalBytes);
  const actual = await sha256(bytes);
  if (!/^[a-f0-9]{64}$/i.test(String(expectedSha256 || "")) || actual !== String(expectedSha256).toLowerCase()) {
    const error = new Error("Original document SHA-256 verification failed.");
    error.status = 409;
    throw error;
  }
  return new Uint8Array(bytes);
}
