import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import mammoth from "mammoth";
import {
  applyDocxSignature, assertDocxUpload, inspectDocxAnchors,
  validateDocxAnchorMap, validateDocxPackage, createDocxOriginalIntegrity, verifyDocxVersionIntegrity, createDocxVersionEvidence
} from "../src/docxSigning.mjs";

const CT = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const ROOT_RELS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
const DOC_RELS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';

async function fixture(text = '<w:r><w:t>[[SIGN:</w:t></w:r><w:r><w:t>Chairperson]]</w:t></w:r>') {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CT);
  zip.file("_rels/.rels", ROOT_RELS);
  zip.file("word/_rels/document.xml.rels", DOC_RELS);
  zip.file("word/document.xml", '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl><w:tr><w:tc><w:p>' + text + '</w:p></w:tc></w:tr></w:tbl><w:sectPr/></w:body></w:document>');
  return zip.generateAsync({ type: "uint8array" });
}

const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/n1sAAAAASUVORK5CYII="), c => c.charCodeAt(0));

test("accepts DOCX only and explains legacy DOC rejection", () => {
  assert.equal(assertDocxUpload("minute.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), true);
  assert.equal(assertDocxUpload("minute.docx", "application/octet-stream"), true);
  assert.throws(() => assertDocxUpload("minute.doc", "application/msword"), error => error.message === "Legacy .doc files are not supported. Save as .docx.");
});

test("finds an anchor split across adjacent Word runs in a table", async () => {
  const bytes = await fixture();
  const anchors = await inspectDocxAnchors(bytes);
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].tag, "[[SIGN:Chairperson]]");
  assert.equal(anchors[0].part, "word/document.xml");
  assert.equal(validateDocxAnchorMap(anchors, { "[[SIGN:Chairperson]]": "S1" }), true);
});

test("rejects duplicate and missing signer mappings", async () => {
  const bytes = await fixture('<w:r><w:t>[[DATE:Secretary]] [[DATE:Secretary]]</w:t></w:r>');
  const anchors = await inspectDocxAnchors(bytes);
  assert.throws(() => validateDocxAnchorMap(anchors, { "[[DATE:Secretary]]": "S2" }), error => error.code === "DOCX_ANCHOR_MAP_INVALID" && error.details.some(row => row.error === "duplicate"));
  assert.throws(() => validateDocxAnchorMap([], { "[[SIGN:Chairperson]]": "S1" }), error => error.code === "DOCX_ANCHOR_MAP_INVALID");
});

test("inserts a signature image and relationship, then validates the resulting OOXML package", async () => {
  const bytes = await fixture();
  const result = await applyDocxSignature(bytes, { tag: "[[SIGN:Chairperson]]", signaturePng: png, signerName: "A. Signer", serverTime: "2026-12-08T17:00:00+03:00" });
  const checked = await validateDocxPackage(result.bytes, { mammothConvertToHtml: options => mammoth.convertToHtml({ buffer: Buffer.from(options.arrayBuffer) }) });
  assert.equal(checked.valid, true);
  assert.equal(checked.anchors.length, 0);
  const zip = await JSZip.loadAsync(result.bytes);
  assert.ok(zip.file(result.mediaPath));
  const rels = await zip.file("word/_rels/document.xml.rels").async("string");
  assert.match(rels, /relationships\/image/);
  const xml = await zip.file("word/document.xml").async("string");
  assert.match(xml, /w:drawing/);
  assert.match(xml, /A\. Signer/);
  assert.match(xml, /2026-12-08T17:00:00\+03:00/);
});

test("refuses a missing anchor without mutating the original bytes", async () => {
  const bytes = await fixture();
  const before = await crypto.subtle.digest("SHA-256", bytes);
  await assert.rejects(() => applyDocxSignature(bytes, { tag: "[[SIGN:Secretary]]", signaturePng: png, signerName: "A. Signer", serverTime: "2026-12-08T17:00:00+03:00" }), /Missing signature anchor/);
  const after = await crypto.subtle.digest("SHA-256", bytes);
  assert.deepEqual(new Uint8Array(after), new Uint8Array(before));
});

test("date anchors are stamped with server time without adding a media relationship", async () => {
  const bytes = await fixture('<w:r><w:t>[[DATE:Secretary]]</w:t></w:r>');
  const result = await applyDocxSignature(bytes, { tag: "[[DATE:Secretary]]", signerName: "Secretary Name", serverTime: "2026-12-08T17:00:00+03:00" });
  const zip = await JSZip.loadAsync(result.bytes);
  const xml = await zip.file("word/document.xml").async("string");
  assert.match(xml, /2026-12-08T17:00:00\+03:00/);
  assert.equal(result.mediaPath, null);
});

test("creates original integrity metadata and refuses a tampered current version", async () => {
  const bytes = await fixture();
  const original = await createDocxOriginalIntegrity(bytes);
  assert.equal(original.byteLength, bytes.byteLength);
  assert.equal(original.sha256.length, 64);
  assert.deepEqual(await verifyDocxVersionIntegrity(bytes, { newHash: original.sha256 }), { valid: true, sha256: original.sha256 });
  const changed = new Uint8Array(bytes);
  changed[changed.length - 1] ^= 1;
  await assert.rejects(() => verifyDocxVersionIntegrity(changed, { newHash: original.sha256 }), error => error.code === "DOCX_TAMPER_DETECTED");
});

test("records signer, version, previous and resulting hashes for an immutable DOCX version", async () => {
  const bytes = await fixture();
  const original = await createDocxOriginalIntegrity(bytes);
  const event = await createDocxVersionEvidence(bytes, { docVersion: 2, prevHash: original.sha256, signerId: "S1", signerName: "A. Signer", serverTime: "2026-12-08T17:00:00+03:00", ip: "203.0.113.10" });
  assert.equal(event.type, "docx.version.signed");
  assert.equal(event.docVersion, 2);
  assert.equal(event.prevHash, original.sha256);
  assert.equal(event.newHash, original.sha256);
});

async function richFixture() {
  const bytes = await fixture('<w:r><w:t>First page</w:t></w:r><w:r><w:br w:type="page"/></w:r><w:r><w:t>Second page</w:t></w:r>');
  const zip = await JSZip.loadAsync(bytes);
  zip.file("[Content_Types].xml", CT.replace("</Types>", '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'));
  zip.file("word/header1.xml", '<?xml version="1.0"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>[[INITIAL:</w:t></w:r><w:r><w:t>Secretary]]</w:t></w:r></w:p></w:hdr>');
  zip.file("word/footer1.xml", '<?xml version="1.0"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>IRPA footer</w:t></w:r></w:p></w:ftr>');
  zip.file("word/_rels/header1.xml.rels", DOC_RELS);
  zip.file("word/_rels/footer1.xml.rels", DOC_RELS);
  zip.file("word/_rels/document.xml.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>');
  zip.file("word/media/existing.png", png);
  const document = await zip.file("word/document.xml").async("string");
  zip.file("word/document.xml", document.replace("<w:sectPr/>", '<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/></w:sectPr>').replace('<w:body>', '<w:body xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'));
  return zip.generateAsync({ type: "uint8array" });
}

test("scans and signs a split-run anchor in a header while preserving footer and other package parts", async () => {
  const bytes = await richFixture();
  const anchors = await inspectDocxAnchors(bytes);
  assert.ok(anchors.some(anchor => anchor.part === "word/header1.xml" && anchor.tag === "[[INITIAL:Secretary]]"));
  const result = await applyDocxSignature(bytes, { tag: "[[INITIAL:Secretary]]", signaturePng: png, signerName: "Secretary Name", serverTime: "2026-12-08T17:00:00+03:00" });
  const zip = await JSZip.loadAsync(result.bytes);
  assert.match(await zip.file("word/header1.xml").async("string"), /w:drawing/);
  assert.match(await zip.file("word/footer1.xml").async("string"), /IRPA footer/);
  assert.ok(zip.file("word/media/existing.png"));
  assert.ok(zip.file("word/media/" + result.mediaPath.split("/").pop()));
  assert.match(await zip.file("word/document.xml").async("string"), /w:br w:type="page"/);
  assert.equal((await validateDocxPackage(result.bytes)).valid, true);
});
