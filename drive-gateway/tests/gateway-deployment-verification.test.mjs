import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyGatewayDeployment } from "../scripts/verify-gateway-deployment.mjs";

const EXPECTED_COMMIT = "new-commit";
const EXPECTED_VERSION = "version-new";
const BASE_HEALTH = {
  ok: true,
  environment: "production",
  commit: EXPECTED_COMMIT,
  documentPathwayV2Enabled: false,
  documentPathwayV2Mode: "disabled",
  documentPathwayV2CanaryCount: 0,
  documentIssuanceModuleEnabled: true,
  documentGovernanceEnforced: false,
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deploymentResponse({
  id = "deployment-1",
  versions = [{ version_id: EXPECTED_VERSION, percentage: 100 }],
  success = true,
} = {}) {
  return jsonResponse({ success, result: { deployments: [{ id, versions }] } });
}

function harness({
  healthResponses = [BASE_HEALTH],
  deploymentResponses = [deploymentResponse()],
} = {}) {
  let healthIndex = 0;
  let deploymentIndex = 0;
  const attempts = [];
  const fetchImpl = async (url) => {
    if (url.endsWith("/deployments")) {
      const selected = deploymentResponses[Math.min(deploymentIndex, deploymentResponses.length - 1)];
      deploymentIndex += 1;
      return selected.clone();
    }
    const selected = healthResponses[Math.min(healthIndex, healthResponses.length - 1)];
    healthIndex += 1;
    return jsonResponse(selected);
  };
  return {
    fetchImpl,
    attempts,
    get healthCalls() { return healthIndex; },
    get deploymentCalls() { return deploymentIndex; },
    options: {
      fetchImpl,
      expectedCommit: EXPECTED_COMMIT,
      expectedVersionId: EXPECTED_VERSION,
      accountId: "test-account",
      apiToken: "test-token",
      timeoutMs: 0,
      intervalMs: 1,
      sleepImpl: async () => {},
      now: () => 0,
      onAttempt: (attempt, detail) => attempts.push({ attempt, detail }),
    },
  };
}

test("transient stale Gateway health is retried and passes when the exact commit becomes live", async () => {
  const stale = { ...BASE_HEALTH, commit: "previous-commit" };
  const h = harness({ healthResponses: [stale, BASE_HEALTH] });
  const result = await verifyGatewayDeployment({
    ...h.options,
    timeoutMs: 10,
    intervalMs: 5,
    now: (() => { let time = 0; return () => time; })(),
    sleepImpl: async () => {},
  });
  assert.equal(result.attempts, 2);
  assert.equal(result.commit, EXPECTED_COMMIT);
  assert.equal(result.workerVersionId, EXPECTED_VERSION);
  assert.equal(result.activePercentage, 100);
  assert.equal(h.healthCalls, 2);
  assert.equal(h.attempts.length, 2);
  assert.match(h.attempts[0].detail, /"result":"RETRY"/);
  assert.match(h.attempts[1].detail, /"result":"PASS"/);
});

test("persistent commit mismatch fails closed after bounded retries and reports every attempt", async () => {
  const h = harness({ healthResponses: [{ ...BASE_HEALTH, commit: "stale-commit" }] });
  let clock = 0;
  await assert.rejects(() => verifyGatewayDeployment({
    ...h.options,
    timeoutMs: 10,
    intervalMs: 5,
    now: () => clock,
    sleepImpl: async (ms) => { clock += ms; },
  }), /failed after 3 attempts over 10ms.*expected new-commit/);
  assert.equal(h.healthCalls, 3);
  assert.deepEqual(h.attempts.map((item) => item.attempt), [1, 2, 3]);
});

test("invalid production health values fail closed", async (t) => {
  const invalidCases = [
    ["ok false", { ok: false }, /health ok was not true/],
    ["wrong environment", { environment: "staging" }, /environment was staging/],
    ["V2 enabled", { documentPathwayV2Enabled: true }, /V2 enabled was not false/],
    ["V2 mode not disabled", { documentPathwayV2Mode: "canary" }, /mode was not disabled/],
    ["nonzero canary", { documentPathwayV2CanaryCount: 1 }, /canary count was not zero/],
    ["issuance module disabled", { documentIssuanceModuleEnabled: false }, /issuance module was not enabled/],
    ["governance enforcement enabled", { documentGovernanceEnforced: true }, /governance enforcement was not false/],
  ];
  for (const [name, patch, expected] of invalidCases) {
    await t.test(name, async () => {
      const h = harness({ healthResponses: [{ ...BASE_HEALTH, ...patch }] });
      await assert.rejects(() => verifyGatewayDeployment(h.options), expected);
      assert.equal(h.attempts.length, 1);
      assert.match(h.attempts[0].detail, /"result":"RETRY"/);
    });
  }
});

test("multiple active Worker versions fail even when one version has 100 percent", async () => {
  const h = harness({
    deploymentResponses: [deploymentResponse({
      versions: [
        { version_id: EXPECTED_VERSION, percentage: 100 },
        { version_id: "unexpected-active-version", percentage: 1 },
      ],
    })],
  });
  await assert.rejects(() => verifyGatewayDeployment(h.options), /2 active Worker versions/);
  assert.equal(h.attempts.length, 1);
});

test("incorrect Worker traffic allocation fails closed", async () => {
  const h = harness({
    deploymentResponses: [deploymentResponse({
      versions: [{ version_id: EXPECTED_VERSION, percentage: 50 }],
    })],
  });
  await assert.rejects(() => verifyGatewayDeployment(h.options), /active traffic was 50%.*expected 100%/);
});

test("active Worker version must be the exact version produced by this deployment", async () => {
  const h = harness({
    deploymentResponses: [deploymentResponse({
      versions: [{ version_id: "different-version", percentage: 100 }],
    })],
  });
  await assert.rejects(() => verifyGatewayDeployment(h.options), /expected version-new/);
});

test("deployment identity and active version must remain stable across the health request", async () => {
  const h = harness({
    deploymentResponses: [
      deploymentResponse({ id: "deployment-before" }),
      deploymentResponse({ id: "deployment-after" }),
    ],
  });
  await assert.rejects(() => verifyGatewayDeployment(h.options), /active deployment changed during the health check/);
});

test("Cloudflare API failure is retried and each attempt is reported", async () => {
  const attempts = [];
  let calls = 0;
  await assert.rejects(() => verifyGatewayDeployment({
    expectedCommit: EXPECTED_COMMIT,
    expectedVersionId: EXPECTED_VERSION,
    accountId: "test-account",
    apiToken: "test-token",
    timeoutMs: 0,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ success: false }, 503);
    },
    now: () => 0,
    sleepImpl: async () => {},
    onAttempt: (attempt, detail) => attempts.push({ attempt, detail }),
  }), /Cloudflare deployment API before health returned HTTP 503/);
  assert.equal(calls, 1);
  assert.equal(attempts.length, 1);
});


test("production no-secret-sync workflow wires exact-version bounded verification", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml", import.meta.url), "utf8");
  const verifier = readFileSync(new URL("../scripts/verify-gateway-deployment.mjs", import.meta.url), "utf8");
  assert.ok(workflow.includes("Current Version ID:\\s*([0-9a-f-]{36})"));
  assert.ok(workflow.includes("EXPECTED_WORKER_VERSION_ID:"));
  assert.ok(workflow.includes("steps.deploy.outputs.version_id"));
  assert.ok(workflow.includes("node scripts/verify-gateway-deployment.mjs"));
  for (const required of [
    "health.ok !== true",
    'health.environment !== "production"',
    "health.commit !== expectedCommit",
    "health.documentPathwayV2Enabled !== false",
    'health.documentPathwayV2Mode !== "disabled"',
    "health.documentPathwayV2CanaryCount !== 0",
    "activeVersionCount !== 1",
    "activePercentage !== 100",
    "activeVersionId !== expectedVersionId",
    "before.deploymentId !== after.deploymentId",
    "onAttempt(attempt, detail)"
  ]) assert.ok(verifier.includes(required), "strict verifier must enforce " + required);
});

test("exhausted final verification fails the job and preserves strict automatic rollback", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml", import.meta.url), "utf8");
  const verifyStart = workflow.indexOf("      - name: Verify and record active Gateway version and exact live commit");
  const rollbackStart = workflow.indexOf("      - name: Roll back by promoting the captured Worker version");
  const failureSummary = workflow.indexOf("      - name: Failure summary", rollbackStart);
  assert.ok(verifyStart >= 0 && rollbackStart > verifyStart && failureSummary > rollbackStart);
  const verify = workflow.slice(verifyStart, rollbackStart);
  const rollback = workflow.slice(rollbackStart, failureSummary);
  assert.ok(verify.includes("node scripts/verify-gateway-deployment.mjs"));
  assert.ok(rollback.includes("if: failure() && steps.previous.outputs.version_id != ''"));
  assert.ok(rollback.includes("PREVIOUS_VERSION"));
  assert.ok(rollback.includes("restored=false"));
  assert.ok(rollback.includes("health_restored=false"));
  assert.ok(rollback.includes("while (( SECONDS < deadline ))"));
  for (const required of [
    "Number(active[0]?.percentage)===100",
    "h.documentPathwayV2Enabled===false",
    'h.documentPathwayV2Mode==="disabled"',
    "h.documentPathwayV2CanaryCount===0",
    "h.commit===process.env.PREVIOUS_COMMIT",
    "h.officeDocumentUploadEnabled===true",
    "previous Gateway version reached 100% but its exact production health contract was not observed"
  ]) assert.ok(rollback.includes(required), "rollback must enforce " + required);
});
