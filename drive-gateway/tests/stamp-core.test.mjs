import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import { stampPdf, stampDocx, detectFormat, sha256, restoreOriginal } from "../src/stampCore.mjs";

const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pS8AAAAASUVORK5CYII="), c => c.charCodeAt(0));

async function pdfFixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 300]);
  return pdf.save();
}

async function docxFixture() {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/document.xml", '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Test document</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
  return zip.generateAsync({ type: "uint8array" });
}

test("stampPdf embeds the stamp image without converting the PDF", async () => {
  const original = await pdfFixture();
  const stamped = await stampPdf(original, png, { page: 1, x: 10, y: 10, width: 30, height: 30 });
  assert.notEqual(await sha256(stamped), await sha256(original));
  assert.equal((await PDFDocument.load(stamped)).getPageCount(), 1);
});

test("stampDocx embeds the stamp image in the selected Word paragraph", async () => {
  const original = await docxFixture();
  const stamped = await stampDocx(original, png, { paragraphIndex: 0, width: 30, height: 15 });
  assert.notEqual(await sha256(stamped), await sha256(original));
  const zip = await JSZip.loadAsync(stamped);
  assert.match(await zip.file("word/document.xml").async("string"), /<w:drawing>/);
  assert.ok(Object.keys(zip.files).some(name => name.startsWith("word/media/irpa-stamp-")));
});

test("detectFormat refuses legacy OLE .doc with the exact required message", () => {
  const ole = Uint8Array.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1,0,0]);
  assert.throws(() => detectFormat(ole, "minutes.doc"), error => error.message === "Save as .docx to stamp");
});

test("restoreOriginal accepts an exact SHA-256 match and rejects mismatch", async () => {
  const original = new TextEncoder().encode("original source bytes");
  const digest = await sha256(original);
  assert.deepEqual(await restoreOriginal(original, digest), original);
  await assert.rejects(restoreOriginal(original, "0".repeat(64)), /SHA-256 verification failed/);
});
