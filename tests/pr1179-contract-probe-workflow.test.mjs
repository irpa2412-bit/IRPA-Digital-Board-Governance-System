import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/pr1179-contract-probe.yml", import.meta.url),
  "utf8"
);

test("contract probe writes and uploads the same workspace artifact path", () => {
  assert.ok(workflow.includes('fs.writeFileSync(".artifacts/pr1179-contract-result.json"'));
  assert.ok(workflow.includes("path: .artifacts/pr1179-contract-result.json"));
  assert.ok(workflow.includes('fs.mkdirSync(".artifacts", { recursive: true })'));
});

test("contract probe records results as an artifact without committing or pushing to a PR branch", () => {
  assert.match(workflow, /permissions:\s+contents:\s+read/);
  assert.doesNotMatch(workflow, /\bgit\s+(?:commit|push)\b/i);
});
