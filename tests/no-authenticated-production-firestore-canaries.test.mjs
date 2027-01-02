import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const gatewayDeploy = read("../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
const stampCanary = read("../.github/workflows/stamp-production-canary.yml");

test("Gateway production deployment uses local fixture tests, not an authenticated Firestore canary", () => {
  assert.doesNotMatch(gatewayDeploy, /document-fixture-canary/);
  assert.doesNotMatch(gatewayDeploy, /Create additive TRIAL fixture and run production data canary/);
  assert.doesNotMatch(gatewayDeploy, /FIREBASE_SERVICE_ACCOUNT/);
  assert.doesNotMatch(gatewayDeploy, /FIREBASE_WEB_API_KEY/);
  assert.match(gatewayDeploy, /npm test/);
  assert.match(gatewayDeploy, /Verify and record active Gateway version and exact live commit/);
});

test("the electronic stamp production canary cannot run automatically after a Gateway deployment", () => {
  assert.match(stampCanary, /workflow_dispatch:/);
  assert.doesNotMatch(stampCanary, /workflow_run:/);
  assert.doesNotMatch(stampCanary, /github\.event\.workflow_run/);
});
