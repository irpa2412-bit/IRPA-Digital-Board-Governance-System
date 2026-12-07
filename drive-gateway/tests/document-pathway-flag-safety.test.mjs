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

test("all three production deploy workflows explicitly keep document V2 disabled", () => {
  const root = new URL("../../", import.meta.url);
  const gateway = fs.readFileSync(new URL(".github/workflows/cloudflare-gateway-deploy.yml", root), "utf8");
  const noSecretSync = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  const frontend = fs.readFileSync(new URL(".github/workflows/cloudflare-pages-deploy.yml", root), "utf8");
  const noSecretHealth = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  const healthVerifier = fs.readFileSync(new URL("drive-gateway/scripts/verify-production-health.mjs", root), "utf8");
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");

  assert.match(gateway, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:\s*"false"/);
  assert.match(gateway, /IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:\s*""/);
  assert.match(gateway, /--var IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:false/);
  assert.match(gateway, /command: >-\s+deploy --keep-vars/);
  assert.match(gateway, /--var IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:/);
  assert.doesNotMatch(gateway, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:true/);

  assert.match(noSecretSync, /--var "IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:false"/);
  assert.match(noSecretSync, /--var "IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:"/);
  assert.doesNotMatch(noSecretSync, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:true/);
  assert.match(noSecretSync, /steps\.health\.outputs\.document_pathway_v2 == 'true'/);
  assert.match(noSecretSync, /steps\.health\.outputs\.canary_count == '1'/);

  assert.match(frontend, /VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS:\s*"false"/);
  assert.doesNotMatch(frontend, /VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS:\s*"true"/);
  assert.match(noSecretHealth, /health\.documentPathwayV2Enabled === false/);
  assert.match(noSecretHealth, /health\.documentPathwayV2CanaryCount === 0/);
  assert.match(healthVerifier, /health\?\.documentPathwayV2Enabled !== false/);
  assert.match(healthVerifier, /health\?\.documentPathwayV2CanaryCount !== 0/);
  // The only V2-on path is a manual, protected, one-fixture-UID canary.
  assert.match(canaryWorkflow, /workflow_dispatch:/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:true/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:zz-test-profile-owner/);
  assert.match(canaryWorkflow, /steps\.health\.outputs\.document_pathway_v2 == 'true'/);
  assert.match(canaryWorkflow, /steps\.health\.outputs\.canary_count == '1'/);
  assert.match(canaryWorkflow, /Empty the canary allowlist automatically after any failure/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:false/);
  assert.match(canaryWorkflow, /IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:/);
  assert.equal(canaryWorkflow.includes("\\${"), false);
  assert.equal(canaryWorkflow.includes("\\`"), false);
  assert.doesNotMatch(canaryWorkflow, /send-to-signature/);
});


test("Gateway health exposes only the V2 boolean and numeric canary count", () => {
  const root = new URL("../../", import.meta.url);
  const gatewaySource = fs.readFileSync(new URL("drive-gateway/src/index.js", root), "utf8");
  const healthStart = gatewaySource.indexOf('if (url.pathname === "/health")');
  assert.notEqual(healthStart, -1);
  const healthEnd = gatewaySource.indexOf('if (url.pathname === "/oauth/start"', healthStart);
  const health = gatewaySource.slice(healthStart, healthEnd);
  assert.match(health, /documentPathwayV2Enabled:\s*documentPathwayFlags\(env\)\.enabled/);
  assert.match(health, /documentPathwayV2CanaryCount:\s*documentPathwayFlags\(env\)\.canaryCount/);
  assert.doesNotMatch(health, /canaryUids|CANARY_UIDS|uidAllowlist/i);
});

test("fixture operations are skipped unless live health proves V2=true and exactly one canary", () => {
  const root = new URL("../../", import.meta.url);
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");
  const noSecretSync = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  assert.match(canaryWorkflow, /id: fixture[\s\S]*?if: steps\.health\.outcome == 'success' && steps\.health\.outputs\.document_pathway_v2 == 'true' && steps\.health\.outputs\.canary_count == '1'/);
  assert.match(noSecretSync, /id: document-fixture-canary[\s\S]*?if: steps\.health\.outcome == 'success' && steps\.health\.outputs\.document_pathway_v2 == 'true' && steps\.health\.outputs\.canary_count == '1'/);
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

test("every non-canary Cloudflare deployment workflow keeps document V2 disabled", () => {
  const workflowDir = new URL("../../.github/workflows/", import.meta.url);
  const deploymentFiles = fs.readdirSync(workflowDir)
    .filter(name => name.startsWith("cloudflare-") &&
      (name.includes("deploy") || name.includes("no-secret-sync")) &&
      name !== "cloudflare-document-pathway-canary.yml")
    .sort();
  assert.deepEqual(deploymentFiles, [
    "cloudflare-gateway-deploy.yml",
    "cloudflare-interpreter-deploy.yml",
    "cloudflare-pages-deploy.yml",
    "cloudflare-production-gateway-no-secret-sync.yml"
  ]);
  for (const name of deploymentFiles) {
    const source = fs.readFileSync(new URL(name, workflowDir), "utf8");
    assert.doesNotMatch(source, /(?:IRPA_|VITE_)DOCUMENT_PATHWAY_V2_DOCUMENTS\s*[:=]\s*["']?true/i, name);
  }
});

test("canary cleanup also runs when the job is cancelled before successful reset", () => {
  const root = new URL("../../.github/workflows/cloudflare-document-pathway-canary.yml", import.meta.url);
  const canaryWorkflow = fs.readFileSync(root, "utf8");
  assert.match(canaryWorkflow, /if: always\(\) && steps\.deploy\.outcome != 'skipped' && steps\.success_reset\.outcome != 'success'/);
});

test("the sole workflow allowed to set V2=true is the one-UID fixture canary", () => {
  const workflowDir = new URL("../../.github/workflows/", import.meta.url);
  const v2OnWorkflows = fs.readdirSync(workflowDir)
    .filter(name => name.endsWith(".yml"))
    .filter(name => /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS\s*:\s*"?true/i.test(
      fs.readFileSync(new URL(name, workflowDir), "utf8")
    ))
    .sort();
  assert.deepEqual(v2OnWorkflows, ["cloudflare-document-pathway-canary.yml"]);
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
