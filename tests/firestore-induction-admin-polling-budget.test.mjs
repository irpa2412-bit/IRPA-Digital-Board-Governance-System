import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/pages/InductionAdmin.jsx", import.meta.url), "utf8");

test("Induction administrator polling is visible-tab-only, capped at 30 seconds, and never overlaps", () => {
  assert.match(source, /setInterval\(\(\)=>\{if\(document\.visibilityState==="visible"\)load\(\)\},30000\)/);
  assert.match(source, /addEventListener\("visibilitychange",refreshIfVisible\)/);
  assert.match(source, /removeEventListener\("visibilitychange",refreshIfVisible\)/);
  assert.match(source, /if\(loadInFlight\.current\)\{refreshQueued\.current=true;return\}/);\n  assert.match(source, /if\(refreshQueued\.current\)\{refreshQueued\.current=false;load\(\)\}/);
  assert.doesNotMatch(source, /setInterval\(\(\)=>load\(\),5000\)/);
});
