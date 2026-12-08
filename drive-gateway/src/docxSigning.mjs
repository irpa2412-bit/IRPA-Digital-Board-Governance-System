import JSZip from "jszip";
import { XMLParser, XMLValidator } from "fast-xml-parser";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  preserveOrder: true,
  processEntities: false,
  trimValues: false
});
const XML_PART = /\.xml$/i;
const RELS_PART = /\.rels$/i;
const TAG = /\[\[(SIGN|DATE|INITIAL):([^\]\r\n]+)\]\]/g;

function fail(message) {
  const error = new Error(message);
  error.code = "DOCX_VALIDATION_FAILED";
  throw error;
}

function decodeXml(value) {
  return String(value).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function textRuns(paragraphXml) {
  const runs = [];
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
  let match;
  while ((match = re.exec(paragraphXml))) runs.push({ start: match.index, end: re.lastIndex, text: decodeXml(match[1]) });
  return runs;
}

/**
 * Finds anchors across adjacent Word runs without changing the source package.
 * Returns part + paragraph coordinates so callers can require an explicit signer map.
 */
export async function inspectDocxAnchors(input) {
  const zip = await JSZip.loadAsync(input, { checkCRC32: true });
  const anchors = [];
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || !XML_PART.test(path) || !/^word\/(document|header\d*|footer\d*)\.xml$/i.test(path)) continue;
    const xml = await entry.async("string");
    if (XMLValidator.validate(xml) !== true) fail(`Malformed Word XML: ${path}`);
    const paragraphs = /<w:p\b[\s\S]*?<\/w:p>/g;
    let paragraph, paragraphIndex = 0;
    while ((paragraph = paragraphs.exec(xml))) {
      const runs = textRuns(paragraph[0]);
      const combined = runs.map(run => run.text).join("");
      for (const match of combined.matchAll(TAG)) {
        anchors.push({ part: path, paragraphIndex, tag: match[0], kind: match[1], role: match[2].trim() });
      }
      paragraphIndex += 1;
    }
  }
  return anchors;
}

/**
 * Performs strict package integrity checks used both before and after a signing edit.
 * The signature mutation path calls this before persisting any new immutable version.
 */
export async function validateDocxPackage(input, { mammothConvertToHtml } = {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const names = new Set(Object.keys(zip.files).filter(name => !zip.files[name].dir));
  if (!names.has("[Content_Types].xml") || !names.has("word/document.xml")) fail("DOCX package is missing required OOXML parts.");
  for (const name of names) {
    if (XML_PART.test(name) || RELS_PART.test(name)) {
      const xml = await zip.file(name).async("string");
      if (XMLValidator.validate(xml) !== true) fail(`Malformed XML package part: ${name}`);
      parser.parse(xml);
    }
    if (RELS_PART.test(name)) {
      const source = name === "_rels/.rels" ? "" : name.replace(/\/_rels\/[^/]+\.rels$/, "/");
      const xml = await zip.file(name).async("string");
      const rel = /<Relationship\b([^>]*)\/?\s*>/g;
      let match;
      while ((match = rel.exec(xml))) {
        const attrs = Object.fromEntries([...match[1].matchAll(/([\w:]+)="([^"]*)"/g)].map(item => [item[1], decodeXml(item[2])]));
        if (!attrs.Target || attrs.TargetMode === "External") continue;
        const target = attrs.Target.startsWith("/") ? attrs.Target.slice(1) : new URL(attrs.Target, `https://docx.invalid/${source}`).pathname.replace(/^\//, "");
        const normalized = target.split("/").reduce((parts, item) => item === ".." ? parts.slice(0, -1) : item === "." ? parts : [...parts, item], []).join("/");
        if (!names.has(normalized)) fail(`Dangling OOXML relationship in ${name}: ${attrs.Target}`);
      }
    }
  }
  if (typeof mammothConvertToHtml === "function") {
    const result = await mammothConvertToHtml({ arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    if (!result || typeof result.value !== "string") fail("Mammoth could not read the DOCX package.");
  }
  return { valid: true, parts: names.size, anchors: await inspectDocxAnchors(bytes) };
}

export function assertDocxUpload(filename, mimeType) {
  const name = String(filename || "");
  if (/\.doc$/i.test(name) && !/\.docx$/i.test(name)) fail("Legacy .doc files are not supported. Save as .docx.");
  if (!/\.docx$/i.test(name)) fail("Only .docx files are accepted.");
  if (mimeType && !["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"].includes(mimeType)) {
    fail("The uploaded file is not a valid .docx content type.");
  }
  return true;
}

export function validateDocxAnchorMap(anchors, mapping) {
  const mapped = mapping && typeof mapping === "object" ? mapping : {};
  const errors = [];
  const counts = new Map();
  for (const anchor of anchors) counts.set(anchor.tag, (counts.get(anchor.tag) || 0) + 1);
  for (const [tag, count] of counts) {
    if (count > 1) errors.push({ tag, error: "duplicate" });
    if (!mapped[tag]) errors.push({ tag, error: "missing signer mapping" });
  }
  for (const [tag, signerId] of Object.entries(mapped)) {
    if (!counts.has(tag)) errors.push({ tag, signerId, error: "anchor not found in document" });
  }
  if (errors.length) {
    const error = new Error("DOCX signature fields require correction.");
    error.code = "DOCX_ANCHOR_MAP_INVALID";
    error.details = errors;
    throw error;
  }
  return true;
}

export { escapeXml };



function relationshipPartFor(part) {
  const slash = part.lastIndexOf("/");
  const dir = slash >= 0 ? part.slice(0, slash + 1) : "";
  const file = part.slice(slash + 1);
  return dir + "_rels/" + file + ".rels";
}

function makeDrawing(rId, docPrId) {
  return '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1905000" cy="476250"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="' + docPrId + '" name="IRPA signer mark ' + docPrId + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + docPrId + '" name="IRPA signature.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="476250"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
}

function replaceAnchorInParagraph(paragraph, tag, drawing, signerName, serverTime, dateOnly) {
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
  const nodes = [];
  let match;
  while ((match = re.exec(paragraph))) nodes.push({ start: match.index, end: re.lastIndex, openEnd: paragraph.indexOf(">", match.index) + 1, text: decodeXml(match[1]) });
  const combined = nodes.map(node => node.text).join("");
  const start = combined.indexOf(tag);
  if (start < 0 || combined.indexOf(tag, start + tag.length) >= 0) return null;
  const finish = start + tag.length;
  let offset = 0, inserted = false;
  const edits = [];
  for (const node of nodes) {
    const nodeStart = offset, nodeEnd = offset + node.text.length;
    const overlapStart = Math.max(start, nodeStart), overlapEnd = Math.min(finish, nodeEnd);
    let nextText = node.text;
    if (overlapStart < overlapEnd) {
      const localStart = overlapStart - nodeStart, localEnd = overlapEnd - nodeStart;
      nextText = node.text.slice(0, localStart) + node.text.slice(localEnd);
    }
    let insert = "";
    if (!inserted && start >= nodeStart && start <= nodeEnd) {
      insert = (dateOnly ? "" : drawing) + '<w:r><w:t xml:space="preserve">' +
        (dateOnly ? escapeXml(serverTime) : " " + escapeXml(signerName) + " — " + escapeXml(serverTime)) +
        '</w:t></w:r>';
      inserted = true;
    }
    const original = paragraph.slice(node.start, node.end);
    const open = original.slice(0, node.openEnd - node.start);
    edits.push({ start: node.start, end: node.end, replacement: open + escapeXml(nextText) + "</w:t>" + insert });
    offset = nodeEnd;
  }
  if (!inserted) return null;
  let output = paragraph;
  for (const edit of edits.reverse()) output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  return output;
}

export async function applyDocxSignature(input, { tag, signaturePng, signerName, serverTime }) {
  if (typeof tag !== "string" || !/^\[\[(SIGN|DATE|INITIAL):[^\]\r\n]+\]\]$/.test(tag)) fail("A valid SIGN, DATE or INITIAL anchor is required.");
  const kind = tag.slice(2).split(":")[0];
  if (kind !== "DATE" && (!(signaturePng instanceof Uint8Array) || signaturePng.byteLength < 8 || signaturePng[0] !== 0x89 || signaturePng[1] !== 0x50)) fail("A valid PNG signature image is required.");
  if (!String(signerName || "").trim() || !String(serverTime || "").trim()) fail("Signer name and server time are required.");
  const anchors = await inspectDocxAnchors(input);
  const matches = anchors.filter(anchor => anchor.tag === tag);
  if (matches.length !== 1) fail(matches.length ? "Duplicate signature anchor: " + tag : "Missing signature anchor: " + tag);
  const anchor = matches[0];
  const zip = await JSZip.loadAsync(input, { checkCRC32: true });
  let xml = await zip.file(anchor.part).async("string");
  const mediaName = kind === "DATE" ? null : "irpa-signature-" + crypto.randomUUID() + ".png";
  const mediaPath = mediaName ? "word/media/" + mediaName : null;
  let rId = null;
  if (kind !== "DATE") {
    const relsPath = relationshipPartFor(anchor.part);
    let rels = zip.file(relsPath) ? await zip.file(relsPath).async("string") : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    const ids = [...rels.matchAll(/Id="rId(\d+)"/g)].map(item => Number(item[1]));
    rId = "rId" + (Math.max(0, ...ids) + 1);
    rels = rels.replace("</Relationships>", '<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + mediaName + '"/></Relationships>');
    zip.file(relsPath, rels);
    zip.file(mediaPath, signaturePng, { binary: true });
  }
  const drawing = kind === "DATE" ? "" : makeDrawing(rId, 1);
  const paragraphRe = /<w:p\b[\s\S]*?<\/w:p>/g;
  let found = false;
  xml = xml.replace(paragraphRe, value => {
    if (found) return value;
    const changed = replaceAnchorInParagraph(value, tag, drawing, signerName, serverTime, kind === "DATE");
    if (changed) { found = true; return changed; }
    return value;
  });
  if (!found) fail("Unable to safely locate anchor in " + anchor.part);
  const rootOpen = xml.match(/<w:(document|hdr|ftr)\b[^>]*>/);
  if (!rootOpen) fail("Unsupported Word XML root in " + anchor.part);
  let root = rootOpen[0];
  const namespaces = [
    ["wp", "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"],
    ["a", "http://schemas.openxmlformats.org/drawingml/2006/main"],
    ["pic", "http://schemas.openxmlformats.org/drawingml/2006/picture"],
    ["r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships"]
  ];
  for (const [prefix, uri] of namespaces) if (!new RegExp("xmlns:" + prefix + "\\s*=").test(root)) root = root.slice(0, -1) + ' xmlns:' + prefix + '="' + uri + '">';
  xml = xml.replace(rootOpen[0], root);
  zip.file(anchor.part, xml);
  let types = await zip.file("[Content_Types].xml").async("string");
  if (kind !== "DATE" && !/<Default\b[^>]*Extension=["']png["']/i.test(types)) {
    types = types.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>');
    zip.file("[Content_Types].xml", types);
  }
  const output = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  await validateDocxPackage(output);
  return { bytes: output, part: anchor.part, mediaPath, relationshipId: rId, tag };
}


export async function hashDocxBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

export async function createDocxOriginalIntegrity(input) {
  const bytes = input instanceof Uint8Array ? new Uint8Array(input) : new Uint8Array(input);
  await validateDocxPackage(bytes);
  return { sha256: await hashDocxBytes(bytes), byteLength: bytes.byteLength, immutable: true };
}

export async function verifyDocxVersionIntegrity(input, lastAuditEvent) {
  const expected = String(lastAuditEvent?.newHash || lastAuditEvent?.sha256 || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) fail("The last DOCX audit event has no valid SHA-256 hash.");
  const actual = await hashDocxBytes(input);
  if (actual !== expected) {
    const error = new Error("DOCX integrity check failed: stored bytes do not match the last audit hash.");
    error.code = "DOCX_TAMPER_DETECTED";
    throw error;
  }
  return { valid: true, sha256: actual };
}

export async function createDocxVersionEvidence(input, { docVersion, prevHash, signerId, signerName, serverTime, ip = null }) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const newHash = await hashDocxBytes(bytes);
  if (!Number.isInteger(Number(docVersion)) || Number(docVersion) < 1) fail("A positive DOCX version number is required.");
  if (!/^[0-9a-f]{64}$/i.test(String(prevHash || "")) && prevHash !== "GENESIS") fail("A valid previous DOCX hash is required.");
  return {
    type: "docx.version.signed",
    docVersion: Number(docVersion),
    prevHash,
    newHash,
    signerId: String(signerId || ""),
    signerName: String(signerName || ""),
    serverTime: String(serverTime || ""),
    ip: ip || null,
    byteLength: bytes.byteLength
  };
}
