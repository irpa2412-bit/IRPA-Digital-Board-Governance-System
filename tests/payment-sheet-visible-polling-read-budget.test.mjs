import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx", import.meta.url), "utf8");

test("payment-sheet polling is visible-tab-only and capped at one request cycle per 30 seconds", () => {
  assert.equal((source.match(/setInterval\(\(\)=>\{if\(document\.visibilityState==="visible"\)refresh\(\{silent:true\}\)\},30000\)/g) || []).length, 2);
  assert.equal((source.match(/addEventListener\("visibilitychange",refreshIfVisible\)/g) || []).length, 2);
  assert.equal((source.match(/removeEventListener\("visibilitychange",refreshIfVisible\)/g) || []).length, 2);
  assert.doesNotMatch(source, /setInterval\(\(\)=>refresh\(\{silent:true\}\),10000\)/);
});
