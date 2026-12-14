import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STAMP_INK, recolorStampPixels } from "../shared/stampInk.mjs";

test("light-blue stamp ink is the default colour", () => {
  assert.equal(DEFAULT_STAMP_INK, "#5AA9E6");
});

test("recolour preserves fine detail and alpha while making near-white transparent", () => {
  const input = { data: new Uint8ClampedArray([
    0, 0, 0, 255,
    128, 128, 128, 128,
    250, 250, 250, 255,
    255, 255, 255, 255
  ]) };
  const output = recolorStampPixels(input);
  assert.deepEqual([...output.slice(0, 4)], [90, 169, 230, 255]);
  assert.ok(output[7] > 0 && output[7] < 128, "luminance-derived opacity retains fine detail and source alpha");
  assert.equal(output[11], 0);
  assert.equal(output[15], 0);
  assert.equal(input.data[0], 0, "the uploaded/source pixels remain unchanged");
});

test("original-colours mode returns byte-identical pixels", () => {
  const input = { data: new Uint8ClampedArray([20, 40, 60, 123, 255, 255, 255, 255]) };
  assert.deepEqual(recolorStampPixels(input, DEFAULT_STAMP_INK, "original"), input.data);
});

test("custom colour is validated", () => {
  assert.throws(() => recolorStampPixels({ data: new Uint8ClampedArray([0,0,0,255]) }, "blue"), /six-digit hexadecimal/);
});
