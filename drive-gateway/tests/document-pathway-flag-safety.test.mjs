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
