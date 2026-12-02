import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/components/SystemResetControl.jsx", import.meta.url), "utf8");
const labelsMatch = source.match(/const labels=\{([\s\S]*?)\};/);
assert.ok(labelsMatch, "SystemResetControl labels map must exist");

test("SystemResetControl collection labels contain no duplicate object keys", () => {
  const keys = [...labelsMatch[1].matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g)].map(match => match[1]);
  const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
  assert.deepEqual(duplicates, [], "duplicate object keys create ambiguous labels and build warnings");
  assert.equal(keys.filter(key => key === "staffPaymentRequests").length, 1);
});
