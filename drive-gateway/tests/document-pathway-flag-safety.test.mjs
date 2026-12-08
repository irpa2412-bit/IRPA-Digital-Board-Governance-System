import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { documentPathwayFlags } from "../src/documentPathwayFlags.mjs";

test("document V2 is disabled and has an empty canary by default", () => {
  const flags = documentPathwayFlags({});
  assert.equal(flags.enabled, false);
  assert.equal(flags.canaryCount, 0);
  assert.equal(flags.allowsUid("any-user"), false);
});

test("only exact UIDs in the explicit canary allowlist can use V2", () => {
  const flags = documentPathwayFlags({
    IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS: "true",
    IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS: " fixture-uid,fixture-uid, other-uid "
  });
  assert.equal(flags.enabled, true);
  assert.equal(flags.canaryCount, 2);
  assert.equal(flags.allowsUid("fixture-uid"), true);
  assert.equal(flags.allowsUid("other-uid"), true);
  assert.equal(flags.allowsUid("real-user-uid"), false);
  assert.equal(flags.allowsUid("zz-test-profile-owner"), false);
  assert.deepEqual(
    { enabled: flags.enabled, canaryCount: flags.canaryCount },
    { enabled: true, canaryCount: 2 }
  );
});

test("approved all-users release is explicit in both Gateway deploy paths and the frontend build", () => {
  const root = new URL("../../", import.meta.url);
  const gateway = fs.readFileSync(new URL(".github/workflows/cloudflare-gateway-deploy.yml", root), "utf8");
  const noSecretSync = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  const frontend = fs.readFileSync(new URL(".github/workflows/cloudflare-pages-deploy.yml", root), "utf8");
  const healthVerifier = fs.readFileSync(new URL("drive-gateway/scripts/verify-production-health.mjs", root), "utf8");
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");

  for (const [name, source] of [["Gateway deploy", gateway], ["no-secret-sync", noSecretSync]]) {
    assert.match(source, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS(?::|:)true|IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:\s*"true"/, name);
    assert.match(source, /IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS(?::|:)true|IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:\s*"true"/, name);
    assert.match(source, /IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS(?::|:)("|$)/, name);
    assert.match(source, /--keep-vars/, name);
  }
  assert.match(gateway, /documentPathwayV2Mode/);
  assert.match(noSecretSync, /document_pathway_v2_mode/);
  assert.match(noSecretSync, /all-users/);
  assert.match(noSecretSync, /canary_count.*0|canaryCount.*0/);
  assert.match(frontend, /VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS:\s*"true"/);
  assert.match(frontend, /wrangler deploy --keep-vars|wrangler deploy[^\n]*--keep-vars/);
  assert.match(healthVerifier, /documentPathwayV2Mode !== "all-users"/);
  assert.match(healthVerifier, /documentPathwayV2CanaryCount !== 0/);

  // The fixture-only canary remains separate; it is not the all-users release path.
  assert.match(canaryWorkflow, /workflow_dispatch:/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:true/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:zz-test-profile-owner/);
  assert.match(canaryWorkflow, /Empty the canary allowlist automatically after any failure/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:false/);
  assert.doesNotMatch(canaryWorkflow, /send-to-signature/);
});

test("Gateway health exposes the V2 boolean, mode and numeric canary count without exposing UIDs", () => {
  const root = new URL("../../", import.meta.url);
  const gatewaySource = fs.readFileSync(new URL("drive-gateway/src/index.js", root), "utf8");
  const healthStart = gatewaySource.indexOf('if (url.pathname === "/health")');
  assert.notEqual(healthStart, -1);
  const healthEnd = gatewaySource.indexOf('if (url.pathname === "/oauth/start"', healthStart);
  const health = gatewaySource.slice(healthStart, healthEnd);
  assert.match(health, /documentPathwayV2Enabled:\s*documentPathwayFlags\(env\)\.enabled/);
  assert.match(health, /documentPathwayV2Mode:\s*documentPathwayFlags\(env\)\.mode/);
  assert.match(health, /documentPathwayV2CanaryCount:\s*documentPathwayFlags\(env\)\.canaryCount/);
  assert.doesNotMatch(health, /canaryUids|CANARY_UIDS|uidAllowlist/i);
});

test("fixture operations are skipped unless live health proves V2=true and exactly one canary", () => {
  const root = new URL("../../", import.meta.url);
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");
  const noSecretSync = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  assert.match(canaryWorkflow, /id: fixture[\s\S]*?if: steps\.health\.outcome == 'success' && steps\.health\.outputs\.document_pathway_v2 == 'true' && steps\.health\.outputs\.canary_count == '1'/);
  assert.match(noSecretSync, /id: document-fixture-canary[\s\S]*?if: steps\.health\.outcome == 'success' && steps\.health\.outputs\.document_pathway_v2 == 'true' && steps\.health\.outputs\.document_pathway_v2_mode == 'all-users' && steps\.health\.outputs\.canary_count == '0'/);
});

test("canary deploy preserves existing vars and resets the allowlist after successful fixture verification", () => {
  const root = new URL("../../", import.meta.url);
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");
  assert.match(canaryWorkflow, /push:\s*\n\s+branches: \[main\]/);
  assert.equal((canaryWorkflow.match(/npx wrangler deploy --keep-vars --config wrangler\.toml/g) || []).length, 3);
  assert.match(canaryWorkflow, /Reset V2 and empty canary allowlist after successful fixture verification/);
  assert.match(canaryWorkflow, /if: success\(\) && steps\.fixture\.outcome == 'success'/);
  assert.match(canaryWorkflow, /documentPathwayV2Enabled !== false/);
  assert.match(canaryWorkflow, /documentPathwayV2CanaryCount !== 0/);
});

test("only the approved Gateway and frontend production workflows plus the fixture canary may enable V2", () => {
  const workflowDir = new URL("../../.github/workflows/", import.meta.url);
  const v2OnWorkflows = fs.readdirSync(workflowDir)
    .filter(name => name.endsWith(".yml"))
    .filter(name => /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS\s*:\s*"?true/i.test(
      fs.readFileSync(new URL(name, workflowDir), "utf8")
    ))
    .sort();
  assert.deepEqual(v2OnWorkflows, [
    "cloudflare-document-pathway-canary.yml",
    "cloudflare-gateway-deploy.yml",
    "cloudflare-production-gateway-no-secret-sync.yml"
  ]);
});

test("canary cleanup also runs when the job is cancelled before successful reset", () => {
  const root = new URL("../../.github/workflows/cloudflare-document-pathway-canary.yml", import.meta.url);
  const canaryWorkflow = fs.readFileSync(root, "utf8");
  assert.match(canaryWorkflow, /if: always\(\) && steps\.deploy\.outcome != 'skipped' && steps\.success_reset\.outcome != 'success'/);
});

test("the V2-on workflows are limited to the approved release paths and fixture canary", () => {
  const workflowDir = new URL("../../.github/workflows/", import.meta.url);
  const v2OnWorkflows = fs.readdirSync(workflowDir)
    .filter(name => name.endsWith(".yml"))
    .filter(name => /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS\s*:\s*"?true/i.test(
      fs.readFileSync(new URL(name, workflowDir), "utf8")
    ))
    .sort();
  assert.deepEqual(v2OnWorkflows, [
    "cloudflare-document-pathway-canary.yml",
    "cloudflare-gateway-deploy.yml",
    "cloudflare-production-gateway-no-secret-sync.yml"
  ]);
});

test("canary production job has only the permissions needed for checkout and deployment tracking", () => {
  const root = new URL("../../.github/workflows/cloudflare-document-pathway-canary.yml", import.meta.url);
  const source = fs.readFileSync(root, "utf8");
  const canaryJob = source.slice(source.indexOf("  canary:"));
  assert.ok(canaryJob.includes("    permissions:\n      contents: read\n      deployments: write\n    environment: production"));
});

test("protected Gateway deployment keeps production environment and minimum deployment permission", () => {
  const root = new URL("../../.github/workflows/cloudflare-gateway-deploy.yml", import.meta.url);
  const source = fs.readFileSync(root, "utf8");
  const deployJob = source.slice(source.indexOf("  deploy:"));
  assert.ok(deployJob.includes("    permissions:\n      contents: read\n      deployments: write"));
  assert.ok(deployJob.includes("    environment: production"));
});
