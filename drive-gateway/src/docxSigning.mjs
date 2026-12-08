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
      const source = name === "_rels/.rels" ? "" : name.replace(/\/\_rels\/([^/]+)\.rels$/, "/$1");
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
