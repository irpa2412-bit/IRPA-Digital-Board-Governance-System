import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [rules, stagingRules, procurement] = await Promise.all([
  readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  readFile(new URL("../firestore.staging.rules", import.meta.url), "utf8"),
  readFile(new URL("../src/firebase/procurement.js", import.meta.url), "utf8")
]);

function procurementRuleBlock(source, label) {
  const start = source.indexOf("match /procurementRequests/{id}");
  assert.notEqual(start, -1, label + " procurementRequests rules block must exist");
  const next = source.indexOf("\\n  match ", start + 1);
  return source.slice(start, next < 0 ? undefined : next);
}

test("Procurement requests cannot be created directly by browser clients in production or staging", () => {
  for (const [source, label] of [[rules, "production"], [stagingRules, "staging"]]) {
    const block = procurementRuleBlock(source, label);
    assert.match(block, /allow create\\s*:\\s*if\\s+false\\s*;/, label + " must deny direct creation");
    assert.match(block, /allow read\\s*:/, label + " must preserve existing read controls");
    assert.match(block, /allow update\\s*:/, label + " must preserve existing workflow updates");
  }
});

test("legacy Procurement initiation helper has no direct Firestore write fallback", () => {
  const start = procurement.indexOf("export async function createProcurementRequest(data){");
  const end = procurement.indexOf("\\nexport async function uploadProcurementQuotation", start);
  assert.ok(start >= 0 && end > start, "Procurement initiation helper must exist");
  const body = procurement.slice(start, end);
  assert.match(body, /Direct Procurement creation is disabled/);
  assert.doesNotMatch(body, /setDoc\\s*\\(|addDoc\\s*\\(|runTransaction\\s*\\(/);
});
