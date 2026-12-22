import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitSignatureImage } from "../src/utils/signatureImageFit.mjs";

const preview = readFileSync(new URL("../src/components/SignatureImagePreview.jsx", import.meta.url), "utf8");

test("shared signature preview scales cropped ink to the largest aspect-ratio-preserving size inside its box", () => {
  assert.match(preview, /allowUpscale:true,maxScale:Infinity/);
  assert.match(preview, /maxWidth:"100%",maxHeight:"100%",objectFit:"contain"/);
  const fit = fitSignatureImage(30, 10, { x: 0, y: 0, width: 180, height: 35 }, { allowUpscale: true, maxScale: Infinity });
  assert.deepEqual(fit, { x: 0, y: 0, width: 105, height: 35, scale: 3.5 });
  assert.ok(fit.width <= 180 && fit.height <= 35, "upscaling must remain bounded by the assigned field box");
});
