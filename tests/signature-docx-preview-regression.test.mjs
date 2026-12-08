import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const portal = fs.readFileSync("src/pages/SignaturePlatform.jsx", "utf8");
const documentData = fs.readFileSync("src/firebase/data.js", "utf8");

test("Signature Portal has a dedicated browser-side DOCX renderer", () => {
  assert.match(portal, /import \{renderAsync as renderDocxAsync\} from"docx-preview"/);
  assert.match(portal, /documentContentType/);
  const picker = documentData.slice(documentData.indexOf("export async function getControlledDocumentsForSigning"), documentData.indexOf("export async function getEmployeePaymentRequests"));
  assert.ok(picker.includes("application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
  assert.match(picker, /application\\/vnd\\.openxmlformats-officedocument\\.wordprocessingml\\.document/);
  assert.match(portal, /const isDocx=.*application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
  assert.match(portal, /await renderDocxAsync\(bytes,docxBodyRef\.current,docxStyleRef\.current/);
  assert.match(portal, /renderAltChunks:false/);
  assert.match(portal, /querySelectorAll\("\.irpa-docx-wrapper > section"\)/);
});

test("DOCX files never enter the PDF.js loading path", () => {
  const loadEffect = portal.slice(portal.indexOf("useEffect(()=>{let dead=false;(async()=>{setPdf(null);setDocxPageCount(0)"), portal.indexOf("\n useEffect(()=>{let dead=false;const controller=new AbortController();"));
  assert.ok(loadEffect.length > 0, "document loading effect must be present");
  assert.ok(loadEffect.indexOf("if(isDocx)") < loadEffect.indexOf("pdfjsLib.getDocument(source)"));
  assert.match(portal, /if\(isDocx\)return <section className="panel" data-signature-docx-preview="true"/);
});

test("DOCX envelope creation is blocked until native signing lifecycle is implemented", () => {
  assert.match(portal, /selectedSigningContentType/);
  assert.match(portal, /DOCX preview is read-only[\s\S]{0,180}no envelope was created/);
});

test("PDF rendering path remains present for existing PDF workflows", () => {
  assert.match(portal, /const task=pdfjsLib\.getDocument\(source\);const p=await task\.promise/);
  assert.match(portal, /renderPdfPageToCanvas\(pdf,pageNum/);
});
