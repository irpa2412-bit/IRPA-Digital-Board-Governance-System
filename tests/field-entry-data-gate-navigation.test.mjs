import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gate = await readFile(new URL("../src/FieldEntryDataGate.jsx", import.meta.url), "utf8");

test("connected workflow navigation never triggers the data-entry environment gate", () => {
  const match = gate.match(/const NEVER_GATE='([^']+)'/);
  assert.ok(match, "the gate must keep an explicit navigation exclusion selector");
  assert.ok(match[1].includes(".module-interlink-bar"), "Signing Workspace and Post-Signature Work are navigation destinations, not data-entry actions");
  assert.ok(gate.includes("if(el.closest(NEVER_GATE))return false;"), "the exclusion must be applied before action-label classification");
});
