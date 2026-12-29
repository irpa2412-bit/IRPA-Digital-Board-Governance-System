import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [rules, stagingRules, procurement] = await Promise.all([
  readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
  readFile(new URL("../firestore.staging.rules", import.meta.url), "utf8"),
  readFile(new URL("../src/firebase/procurement.js", import.meta.url), "utf8")
]);

test("Procurement requests cannot be created directly by an authenticated browser client", () => {
  const start = rules.indexOf("match /procurementRequests/{id}");
  assert.notEqual(start, -1, "procurementRequests rules block must exist");
  const block = rules.slice(start, rules.indexOf("\n  match ", start + 1));
  assert.match(block, /allow create\s*:\s*if\s+false\s*;/);
});

test("legacy Procurement initiation helper has no direct Firestore write fallback", () => {
  const start = procurement.indexOf("export async function createProcurementRequest(data){");
  const end = procurement.indexOf("\nexport async function uploadProcurementQuotation", start);
  assert.ok(start >= 0 && end > start, "Procurement initiation helper must exist");
  const body = procurement.slice(start, end);
  assert.match(body, /Direct Procurement creation is disabled/);
  assert.doesNotMatch(body, /setDoc\s*\(|addDoc\s*\(|runTransaction\s*\(/);
});
