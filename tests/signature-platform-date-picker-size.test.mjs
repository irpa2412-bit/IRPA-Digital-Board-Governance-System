import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("../src/pages/SignaturePlatform.jsx",import.meta.url),"utf8");

test("Signature Platform restores a calendar picker for each assigned Date field",()=>{
  assert.match(source,/type="date" required aria-label="Choose signing date"/);
  assert.match(source,/value=\{value\} onChange=\{event=>setValue\(f,event\.target\.value\)\}/);
  assert.doesNotMatch(source,/SERVER_TIMESTAMP_PENDING/);
});

test("Signature Platform scales confirmed signature images to the complete assigned field box",()=>{
  assert.match(source,/width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%",objectFit:"contain"/);
  assert.doesNotMatch(source,/SignatureImagePreview/);
});
