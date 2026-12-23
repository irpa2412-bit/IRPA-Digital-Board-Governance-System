import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const translation = readFileSync(new URL("../../src/documents/DocumentTranslationWorkspace.jsx", import.meta.url), "utf8");
const reader = readFileSync(new URL("../../src/documents/LifecycleDocumentReader.jsx", import.meta.url), "utf8");
const lifecycle = readFileSync(new URL("../../src/pages/DocumentLifecycleModule.jsx", import.meta.url), "utf8");

test("translation output controls have declared loading state", () => {
  assert.match(translation, /\[pdfGenerating,setPdfGenerating\]=useState\(false\)/);
  assert.match(translation, /\[archiving,setArchiving\]=useState\(false\)/);
});

test("translation validation failures are caught and displayed to the user", () => {
  const start = translation.indexOf("async function processRequest(){");
  const end = translation.indexOf("async function finalizeTranslation(){", start);
  assert.notEqual(start, -1, "translation processor exists");
  assert.ok(end > start, "translation processor has a terminating boundary");
  const processor = translation.slice(start, end);
  const tryIndex = processor.indexOf("try{");
  const firstValidation = processor.indexOf("if(!selected||!canProcess)");
  assert.ok(tryIndex >= 0 && firstValidation > tryIndex, "all validation runs inside the visible error handler");
  assert.match(processor, /catch\(e\)\{[\s\S]*setError\(failure\)/);
  assert.match(processor, /processingError:failure\.slice\(0,500\)/);
});

test("translation refuses empty provider output and gives chunk progress feedback", () => {
  assert.match(translation, /translation service returned an empty result for section/);
  assert.match(translation, /setProgress\("Translating section "\+\(i\+1\)/);
  assert.match(translation, /role="status" aria-live="polite"/);
  assert.match(translation, /selected\.processingError&&<div className="error-message action-feedback"/);
});

test("unspecified source language is never silently treated as English", () => {
  assert.match(translation, /\{"AUTO":"","other":""/);
  assert.match(translation, /if\(!sourceLanguage\)throw new Error\("Select the document source language/);
  assert.match(translation, /<option value="">Select the document source language<\/option>/);
});

test("Documents Portal uses its isolated lifecycle components rather than shared portal components", () => {
  assert.match(lifecycle, /import DocumentReader from "\.\.\/documents\/LifecycleDocumentReader"/);
  assert.match(lifecycle, /import DocumentTranslationWorkspace from "\.\.\/documents\/DocumentTranslationWorkspace"/);
});

test("My Documents reader uses the authenticated document-lifecycle download route", () => {
  assert.match(reader, /import\{downloadLifecycleDocument\}from"\.\.\/firebase\/documentLifecycle"/);
  assert.match(reader, /lifecycleDocument\?await downloadLifecycleDocument\(documentId,doc\.fileId\)/);
  assert.match(reader, /\[doc\?\.documentId,doc\?\.id,doc\?\.fileId/);
  assert.match(lifecycle, /<DocumentReader document=\{\{\.\.\.selected,id:selected\.documentId,documentId:selected\.documentId\}\} lifecycleDocument/);
});
