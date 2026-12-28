import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(new URL("../.github/workflows/document-governance-stage2-ci.yml", import.meta.url), "utf8");

test("Stage 2 CI never authenticates to production to query Firestore metrics", () => {
  assert.doesNotMatch(workflow, /firestore-quota-metrics:/);
  assert.doesNotMatch(workflow, /FIREBASE_SERVICE_ACCOUNT/);
  assert.doesNotMatch(workflow, /read-firestore-quota-metrics\.cjs/);
  assert.doesNotMatch(workflow, /monitoring\.googleapis\.com/);
  assert.match(workflow, /gateway-tests:/);
  assert.match(workflow, /frontend-build:/);
});
