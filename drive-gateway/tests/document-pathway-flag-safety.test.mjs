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

test("all three production workflows consume and validate the single disabled release config", () => {
  const root = new URL("../../", import.meta.url);
  const config = JSON.parse(fs.readFileSync(new URL("config/documents-pathway-release.json", root), "utf8"));
  assert.deepEqual(config, {
    gateway: { documentsV2: false, mode: "disabled", canaryUids: [] },
    frontend: { documentsV2: false }
  });
  const gateway = fs.readFileSync(new URL(".github/workflows/cloudflare-gateway-deploy.yml", root), "utf8");
  const noSecretSync = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  const frontend = fs.readFileSync(new URL(".github/workflows/cloudflare-pages-deploy.yml", root), "utf8");
  const healthVerifier = fs.readFileSync(new URL("drive-gateway/scripts/verify-production-health.mjs", root), "utf8");
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");\n  const wrangler = fs.readFileSync(new URL("drive-gateway/wrangler.toml", root), "utf8");

  for (const [name, source] of [["Gateway deploy", gateway], ["no-secret-sync", noSecretSync], ["frontend deploy", frontend]]) {
    assert.doesNotMatch(source, /\\\$\{\{/, name + " must not escape GitHub Actions expressions");
  }
  for (const [name, source] of [["Gateway deploy", gateway], ["no-secret-sync", noSecretSync], ["frontend deploy", frontend]]) {
    assert.match(source, /config\/documents-pathway-release\.json/, name);
    assert.match(source, /DOCUMENT_PATHWAY_RELEASE_CONFIG_INVALID|DOCUMENT_PATHWAY_RELEASE_CONFIG|documentsV2/, name);
  }
  for (const [name, source] of [["Gateway deploy", gateway], ["no-secret-sync", noSecretSync]]) {
    assert.match(source, /--keep-vars/, name);
    assert.match(source, /steps\.pathway\.outputs\.documents_v2/, name);
    assert.match(source, /steps\.pathway\.outputs\.canary_uids/, name);
    assert.match(source, /IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:true|IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:\$\{\{ steps\.pathway\.outputs\.all_users \}\}/, name);
  }
  assert.match(gateway, /steps\.pathway\.outputs\.mode/);
  assert.match(gateway, /Refuse to re-enable a release already rolled back/);
  assert.match(gateway, /Recheck rollback state immediately before Gateway deployment/);
  assert.match(gateway, /Rollback Gateway and frontend V2 if any production gate fails/);
  assert.match(gateway, /VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS=false/);
  assert.match(frontend, /Wait for Gateway disabled-pathway health before frontend release/);
  assert.match(frontend, /Disable Gateway V2 if any frontend release gate fails/);
  assert.match(frontend, /PREVIOUS_FRONTEND_BUILD_COMMIT/);
  assert.match(frontend, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:false/);\n  assert.match(frontend, /cd drive-gateway\\s+npm ci\\s+npx --yes wrangler deploy --keep-vars/);\n  assert.match(wrangler, /IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS = "false"/);\n  assert.match(wrangler, /IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS = "false"/);\n  assert.match(wrangler, /IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS = ""/);
  assert.match(noSecretSync, /document_pathway_v2_mode/);
  assert.match(noSecretSync, /disabled/);
  assert.match(noSecretSync, /canary_count.*0|canaryCount.*0/);
  assert.match(frontend, /steps\.pathway\.outputs\.frontend_v2/);
  assert.match(frontend, /wrangler deploy --keep-vars|wrangler deploy[^\n]*--keep-vars/);
  assert.match(healthVerifier, /documentPathwayV2Mode !== "disabled"/);
  assert.match(healthVerifier, /documentPathwayV2CanaryCount !== 0/);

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
  assert.match(health, /documentIssuanceModuleEnabled:\s*env\.DOCUMENT_ISSUANCE_MODULE_ENABLED === "true"/);
  assert.doesNotMatch(health, /canaryUids|CANARY_UIDS|uidAllowlist/i);
});

test("fixture checks require the exact expected mode and UID count for their release path", () => {
  const root = new URL("../../", import.meta.url);
  const canaryWorkflow = fs.readFileSync(new URL(".github/workflows/cloudflare-document-pathway-canary.yml", root), "utf8");
  const noSecretSync = fs.readFileSync(new URL(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml", root), "utf8");
  assert.match(canaryWorkflow, /id: fixture[\s\S]*?if: steps\.health\.outcome == 'success' && steps\.health\.outputs\.document_pathway_v2 == 'true' && steps\.health\.outputs\.canary_count == '1'/);
  assert.match(noSecretSync, /id: document-fixture-canary[\s\S]*?if: steps\.preflight\.outputs\.already_deployed != 'true' && steps\.recheck\.outputs\.already_deployed != 'true' && steps\.health\.outcome == 'success' && steps\.health\.outputs\.document_pathway_v2 == 'true' && steps\.health\.outputs\.document_pathway_v2_mode == 'all-users' && steps\.health\.outputs\.canary_count == '0'/);
  assert.match(noSecretSync, /Five category refusals|restricted-administrative/);
  assert.doesNotMatch(noSecretSync, /shared-documents\/send-to-signature/);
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

test("V2 deployment settings are confined to the two Gateway deploys, frontend deploy and fixture canary", () => {
  const workflowDir = new URL("../../.github/workflows/", import.meta.url);
  const pathwayWorkflows = fs.readdirSync(workflowDir)
    .filter(name => name.endsWith(".yml"))
    .filter(name => name.includes("deploy") || name.includes("canary") || name.includes("no-secret-sync"))
    .filter(name => /IRPA_DOCUMENT_PATHWAY_V2_|VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS|documents-pathway-release\.json/.test(
      fs.readFileSync(new URL(name, workflowDir), "utf8")
    ))
    .sort();
  assert.deepEqual(pathwayWorkflows, [
    "cloudflare-document-pathway-canary.yml",
    "cloudflare-gateway-deploy.yml",
    "cloudflare-pages-deploy.yml",
    "cloudflare-production-gateway-no-secret-sync.yml",
    "document-issuance-production-deploy.yml"
  ]);
});

test("canary cleanup also runs when the job is cancelled before successful reset", () => {
  const root = new URL("../../.github/workflows/cloudflare-document-pathway-canary.yml", import.meta.url);
  const canaryWorkflow = fs.readFileSync(root, "utf8");
  assert.match(canaryWorkflow, /if: always\(\) && steps\.deploy\.outcome != 'skipped' && steps\.success_reset\.outcome != 'success'/);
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


test("Documents one-time deploy is path-scoped, protected and preserves live release controls", () => {
  const source = fs.readFileSync(new URL("../../.github/workflows/document-issuance-production-deploy.yml", import.meta.url), "utf8");
  assert.match(source, /paths:\s*\n\s+- "docs\/probe\/document-issuance\/deploy-trigger\.json"/);
  assert.doesNotMatch(source, /github\.event\.head_commit\.message/);
  assert.doesNotMatch(source, /    if:.*IRPA-DOCUMENT-ISSUANCE-DEPLOY-ONCE/);
  assert.match(source, /environment:\s*production/);
  assert.match(source, /preserveLiveDocumentPathwayFlags:\s*true/);
  assert.match(source, /secretSync:\s*false/);
  assert.match(source, /firestoreRulesDeployment:\s*false/);
  assert.match(source, /productionDataMutation:\s*false/);
  assert.match(source, /wrangler deploy --config wrangler\.toml --name irpa-google-drive-gateway --keep-vars/);
  assert.match(source, /wrangler deploy --keep-vars --config wrangler\.jsonc/);
});


test("Documents issuance is enabled only in production and deployment verifies activation",()=>{
 const root=new URL("../../",import.meta.url);
 const wrangler=fs.readFileSync(new URL("drive-gateway/wrangler.toml",root),"utf8");
 const workflow=fs.readFileSync(new URL(".github/workflows/document-issuance-production-deploy.yml",root),"utf8");
 const trigger=JSON.parse(fs.readFileSync(new URL("docs/probe/document-issuance/deploy-trigger.json",root),"utf8"));
 const lifecycle=fs.readFileSync(new URL("drive-gateway/src/documentLifecycle.mjs",root),"utf8");
 assert.equal((wrangler.match(/DOCUMENT_ISSUANCE_MODULE_ENABLED = "true"/g)||[]).length,1);
 assert.equal((wrangler.match(/DOCUMENT_ISSUANCE_MODULE_ENABLED = "false"/g)||[]).length,1);
 assert.equal(trigger.documentIssuanceModuleEnabled,true);
 assert.match(workflow,/typeof h\.documentIssuanceModuleEnabled!=="boolean"/);
 assert.match(workflow,/documentIssuanceModuleEnabled===true/);
 assert.match(workflow,/DOCUMENT_ISSUANCE_MODULE_ENABLED:true/);
 assert.match(workflow,/DOCUMENT_GOVERNANCE_ENFORCED:true/);
 assert.match(workflow,/documentGovernanceEnforced===true/);
 assert.equal(trigger.documentGovernanceEnforced,true);
 assert.match(lifecycle,/env\?\.DOCUMENT_ISSUANCE_MODULE_ENABLED!=="true"/);
});
