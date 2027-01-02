// CI rerun after manual-only meeting verification regression correction.
// CI coverage refresh for production quota safeguards.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const readWorkflow = path => readFileSync(resolve(ROOT, path), "utf8");
const assertRetiredStagingWorkflow = (path) => {
  const source = readWorkflow(path);
  const lines = source.split(String.fromCharCode(10));
  const jobsStart = lines.indexOf("jobs:");
  const jobLines = lines.slice(jobsStart + 1);
  const jobStarts = jobLines.map((line,index)=>/^  [a-z0-9-]+:$/.test(line)?index:-1).filter(index=>index>=0);
  const blocks = jobStarts.map((start,index)=>jobLines.slice(start,jobStarts[index+1]??jobLines.length));
  assert.ok(blocks.length > 0, path + " must retain an auditable job inventory");
  assert.ok(blocks.every(block=>block.some(line=>line.trim()==="if: false")), path + " must keep every retired staging job disabled");
  assert.ok(blocks.every(block=>block.some(line=>line.trim()==='- run: echo "Retired staging workflow; no staging action is executed."')), path + " must keep every job inert");
  assert.match(source, /^  workflow_dispatch:/m, path + " must retain an explicit manual entry point only as an inert stub");
  assert.doesNotMatch(source, /secrets\.|wrangler deploy|firebase deploy|rules_api_request|\bcurl\b|uses:/i, path + " must not retain an executable staging action");
  assert.ok(source.includes("Retired staging workflow; no staging action is executed."), path + " must explain the retirement state");
};
const productionDeployWorkflows = [
  ".github/workflows/cloudflare-production-gateway.yml",
  ".github/workflows/cloudflare-production-gateway-no-secret-sync.yml",
  ".github/workflows/cloudflare-gateway-deploy.yml",
  ".github/workflows/cloudflare-pages-deploy.yml",
  ".github/workflows/firebase-cli-deploy.yml",
  ".github/workflows/firebase-deploy.yml",
  ".github/workflows/grant-crawler-production.yml",
  ".github/workflows/deploy-grant-crawler.yml",
  ".github/workflows/cloudflare-interpreter-deploy.yml",
  ".github/workflows/cloudflare-livekit-secrets.yml",
  ".github/workflows/firestore-rules-only-manual.yml"
];

test("production Firebase data mutations and Functions deployments require explicit owner dispatch approval", () => {
  const source = readWorkflow(".github/workflows/firebase-deploy.yml");
  assert.match(source, /authorize_production_data_migration:[\s\S]*?default: "no"/);
  assert.doesNotMatch(source, /authorize_production_functions_deployment/);
  for (const step of [
    "Deploy login authorization resolver",
    "Deploy retained Firebase password-reset function",
    "Deploy actual-data access control callables",
    "Deploy signed meeting attendance register callables"
  ]) {
    assert.equal(source.indexOf("- name: " + step), -1, step + " must not be deployed as a Firebase Function");
  }
  assert.doesNotMatch(source, /--only\\s+[^\\n]*functions:/);
  assert.match(source, /- name: Deploy Firebase Hosting independently/);
});
test("existing combined production Firestore workflow remains manual and separately guarded", () => {
  const source = readWorkflow(".github/workflows/firestore-production-no-billing.yml");
  assert.match(source, /confirm_production_firestore_rules_deployment:[\s\S]*?type: string/);
  assert.match(source, /CONFIRMATION/);
  assert.match(source, /DEPLOY RULES/);
  assert.match(source, /inputs\.confirm_production_firestore_rules_deployment == 'DEPLOY RULES'/);
  assert.match(source, /rules_api_request POST "\$api\/projects\/irpa-digital-board-governance\/rulesets"/);
  assert.match(source, /rules_api_request PATCH "\$api\/\$release_name"/);
  assert.match(source, /updateMask:"rulesetName"/);
  assert.match(source, /--only firestore:indexes/);
  assert.doesNotMatch(source, /--only firestore:rules(?:,firestore:indexes)?/);
  assert.match(source, /environment: production/);
  assert.match(source, /group: irpa-firestore-production-release/);
  const firebaseHosting = readWorkflow(".github/workflows/firebase-deploy.yml");
  assert.match(firebaseHosting, /--only hosting/);
  assert.doesNotMatch(firebaseHosting, /Deploy Firestore Rules and Indexes/);
  assert.doesNotMatch(firebaseHosting, /--only firestore(?:[: ,]|$)/);
  const crawlerDeploy = readWorkflow(".github/workflows/firebase-cli-deploy.yml");
  assert.doesNotMatch(crawlerDeploy, /Deploy Firestore/);
  assert.doesNotMatch(crawlerDeploy, /--only firestore(?:[: ,]|$)/);
  assert.doesNotMatch(crawlerDeploy, /Configure Firebase CLI authentication/);
});
test("crawler Worker deployment retains its separate approval while Firestore publication is prohibited", () => {
  const source = readWorkflow(".github/workflows/firebase-cli-deploy.yml");
  const approvalStart = source.indexOf("      authorize_production_worker_deployment:");
  const approvalEnd = source.indexOf("permissions:", approvalStart);
  const approvalInput = source.slice(approvalStart, approvalEnd);
  for (const required of ["type: choice", "options:", '- "no"', '- "yes"', 'default: "no"']) assert.ok(approvalInput.includes(required), "Worker approval input must contain " + required);
  assert.doesNotMatch(source, /confirm_production_firestore_rules_deployment/);
  assert.doesNotMatch(source, /Deploy Firestore Rules and Indexes/);
  assert.doesNotMatch(source, /Deploy Firestore only while crawler cutover is blocked/);
  assert.doesNotMatch(source, /--only firestore(?:[: ,]|$)/);
  const workerStart = source.indexOf("- name: Deploy grant crawler to Cloudflare Workers");
  assert.ok(workerStart >= 0, "the protected Worker deployment step must remain");
  assert.ok(source.includes("if: steps.cloudflare_gate.outcome == 'success' && github.event_name == 'workflow_dispatch' && inputs.authorize_production_worker_deployment == 'yes'"));
  assert.ok(source.includes("wrangler deploy --config cloudflare/grant-crawler/wrangler.toml"));
  assert.ok(source.includes("wrangler --config cloudflare/grant-crawler/wrangler.toml secret put FIREBASE_SERVICE_ACCOUNT_JSON"));
  assert.ok(!source.includes("working-directory: cloudflare/grant-crawler"));
});
test("retired staging Firestore rules publisher remains inert", () => {
  assertRetiredStagingWorkflow(".github/workflows/publish-staging-firestore-rules-only.yml");
});
test("retired staging Gateway E2E workflow remains inert", () => {
  assertRetiredStagingWorkflow(".github/workflows/staging-gateway-e2e.yml");
});
test("retired LiveKit staging frontend workflow remains inert", () => {
  assertRetiredStagingWorkflow(".github/workflows/cloudflare-livekit-staging-frontend.yml");
});
test("Firebase deployment workflow does not assert Cloudflare build identity", () => {
  const source = readWorkflow(".github/workflows/firebase-deploy.yml");
  assert.match(source, /Verify live Firebase Hosting independently/);
  assert.match(source, /firebase-hosting-live/);
  assert.doesNotMatch(source, /cloudflare\/frontend-live/);
  assert.doesNotMatch(source, /CLOUDFLARE_LIVE_OK/);
  assert.doesNotMatch(source, /Verify live Cloudflare production frontend independently/);
});
test("production deployment workflows are not triggered by pull requests", () => {
  for (const path of productionDeployWorkflows) {
    const source = readWorkflow(path);
    assert.doesNotMatch(source, /^\s{2}pull_request(?:_target)?:/m, path + " must not deploy from pull_request");
    assert.match(source, /environment:\s*(?:production|irpa-grant-crawler-production)/, path + " must retain its protected production environment");
  }
});
test("retired grant crawler staging workflow remains inert", () => {
  assertRetiredStagingWorkflow(".github/workflows/grant-crawler-parallel-staging.yml");
});
test("retired Gateway PR workflow remains inert", () => {
  assertRetiredStagingWorkflow(".github/workflows/staging-gateway-e2e.yml");
});
test("production promotion pull-request gate explicitly remains non-deploying", () => {
  const source = readWorkflow(".github/workflows/production-promotion-gate.yml");
  assert.match(source, /^\s{2}pull_request:/m);
  assert.match(source, /PRODUCTION_PROMOTION_GATE_IS_NON_DEPLOYING=true/);
});
test("draft pull requests cannot create production-promotion proof tags", () => {
  const source = readWorkflow(".github/workflows/production-promotion-gate.yml");
  assert.match(source, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(source, /candidate-proof:\s*\n\s+if: github\.event\.pull_request\.draft == false/);
  assert.match(source, /gate-proof:\s*\n\s+if: github\.event\.pull_request\.draft == false/);
  assert.match(source, /git push origin "refs\/tags\/\$TAG_NAME"/);
});
test("production Gateway deployment requires SMTP_PASSWORD secret and configures the IRPA sender",()=>{
  const source=readWorkflow(".github/workflows/cloudflare-gateway-deploy.yml");
  const validator=readFileSync(resolve(ROOT,"scripts/productionBindingValidation.mjs"),"utf8");
  assert.match(source,/import \{ validateProductionBindings \} from "\.\.\/scripts\/productionBindingValidation\.mjs"/);
  assert.match(source,/validateProductionBindings\(bindings\)/);
  assert.match(validator,/const smtpPasswordBindings = bindings\.filter\(binding => binding\?\.name === "SMTP_PASSWORD"\)/);
  assert.match(validator,/smtpPasswordBindings\.length !== 1 \|\| smtpPasswordBindings\[0\]\?\.type !== "secret_text"/);
  assert.match(validator,/exactly one SMTP_PASSWORD secret binding/);
  assert.doesNotMatch(validator,/console\.log\([^\n]*SMTP_PASSWORD/);
  const gateway=readFileSync(resolve(ROOT,"drive-gateway/src/index.js"),"utf8");
  const mailRoute=readFileSync(resolve(ROOT,"drive-gateway/src/invitationEmail.mjs"),"utf8");
  assert.match(gateway,/emailDeliveryService: payload\.irpaEmailDeliveryService === true/);
  assert.match(mailRoute,/claims\?\.user_id !== "irpa-email-dispatcher"/);
  assert.match(mailRoute,/claims\?\.firebaseClaims\?\.emailDeliveryService !== true/);
  assert.doesNotMatch(source,/INVITE_SERVICE_KEY/);
  assert.match(mailRoute,/x-irpa-service-key/);
  assert.match(source,/SMTP_HOST: "mail\.irpa\.or\.tz"/);
  assert.match(source,/SMTP_PORT: "465"/);
  assert.match(source,/SMTP_FROM: "info@irpa\.or\.tz"/);
  assert.match(source,/deploy --keep-vars/);
});
test("quota incident disables non-essential scheduled Firestore consumers", () => {
  const crawler = readWorkflow("cloudflare/grant-crawler/wrangler.toml");
  assert.doesNotMatch(crawler, /^\s*\[triggers\]/m);
  assert.doesNotMatch(crawler, /^\s*crons\s*=/m);
  const meeting = readWorkflow(".github/workflows/meeting-real-record-protection-canary.yml");
  assert.doesNotMatch(meeting, /^\s{2}schedule:/m);
  assert.doesNotMatch(meeting, /^\s{2}workflow_run:/m);
  const gateway = readWorkflow(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
  assert.match(gateway, /Verify live production health reports the disabled pathway state/);
  assert.match(gateway, /Verify and record active Gateway version and exact live commit/);
  assert.doesNotMatch(gateway, /Create additive TRIAL fixture and run production data canary/);
  assert.doesNotMatch(gateway, /firebase-admin\/firestore/);
  assert.doesNotMatch(gateway, /withFirestoreQuotaRetry/);
  assert.match(gateway, /skip-gateway-auto-deploy/);
  const legacyGateway = readWorkflow(".github/workflows/cloudflare-gateway-deploy.yml");
  assert.match(legacyGateway, /skip-legacy-gateway-deploy/);
});
test("Gateway Cron triggers are explicitly cleared while external reminders are disabled", () => {
  const config = readWorkflow("drive-gateway/wrangler.toml");
  assert.match(config, /EXTERNAL_FORM_REMINDERS_ENABLED = "false"/);
  assert.match(config, /^\[triggers\]\s*$/m);
  assert.match(config, /^\s*crons\s*=\s*\[\s*\]\s*$/m);
  assert.doesNotMatch(config, /0 6 \* \* \*/);
});
test("Gateway deployment verifier enforces the exact commit and exact active Worker version at 100%", () => {
  const workflow = readWorkflow(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
  const verifier = readWorkflow("drive-gateway/scripts/verify-gateway-deployment.mjs");
  const verifyStart = workflow.indexOf("- name: Verify and record active Gateway version and exact live commit");
  const rollbackStart = workflow.indexOf("- name: Roll back by promoting the captured Worker version", verifyStart);
  const verifyStep = workflow.slice(verifyStart, rollbackStart);

  assert.ok(verifyStart >= 0 && rollbackStart > verifyStart, "final Gateway verification step must remain present");
  assert.match(verifyStep, /EXPECTED_WORKER_COMMIT:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(verifyStep, /EXPECTED_WORKER_VERSION_ID:\s*\$\{\{\s*steps\.deploy\.outputs\.version_id\s*\}\}/);
  assert.match(verifyStep, /node scripts\/verify-gateway-deployment\.mjs/);
  assert.match(verifier, /health\.commit !== expectedCommit/);
  assert.match(verifier, /snapshot\.activeVersionCount !== 1/);
  assert.match(verifier, /snapshot\.activePercentage !== 100/);
  assert.match(verifier, /snapshot\.activeVersionId !== expectedVersionId/);
  assert.match(verifier, /before\.activeVersionId !== after\.activeVersionId/);
});
test("Gateway production deployment reports its active Worker version after exact-commit health verification", () => {
  const source = readWorkflow(".github/workflows/cloudflare-production-gateway.yml");
  assert.match(source, /h\.commit\s*!==\s*process\.env\.GIT_SHA/);
  assert.match(source, /workerVersionId:active\[0\]\.version_id/);
});

test("Gateway rollback reports success only after the previous 100% Worker version and its exact health commit are verified", () => {
  const source = readWorkflow(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
  const rollbackStart = source.indexOf("      - name: Roll back by promoting the captured Worker version");
  const rollbackEnd = source.indexOf("      - name: Failure summary", rollbackStart);
  const rollback = source.slice(rollbackStart, rollbackEnd);

  assert.ok(rollbackStart >= 0 && rollbackEnd > rollbackStart, "Gateway rollback step must remain present");
  assert.match(rollback, /PREVIOUS_VERSION:/);
  assert.match(rollback, /PREVIOUS_COMMIT:/);
  assert.ok(rollback.includes("active.length===1&&Number(active[0]?.percentage)===100&&active[0].version_id===process.env.PREVIOUS_VERSION"), "rollback must verify exactly one active Worker version at 100%");
  assert.match(rollback, /if \[\[ "\$restored" != "true" \]\]/);
  assert.match(rollback, /h\.commit===process\.env\.PREVIOUS_COMMIT/);
  assert.match(rollback, /health_restored=false/);
  assert.match(rollback, /while \(\( SECONDS < deadline \)\)/);
  assert.match(rollback, /officeDocumentUploadEnabled===true/);
  assert.match(rollback, /Rollback health propagation pending/);
  assert.match(rollback, /workerVersionId:process\.env\.PREVIOUS_VERSION,commit:h\.commit/);
  assert.ok(
    rollback.indexOf('console.log(JSON.stringify({rollback:"VERIFIED"') < rollback.indexOf("PASS: previous Gateway version restored"),
    "rollback success output must follow the health and exact-commit verification"
  );
  assert.doesNotMatch(rollback, /workers\/triggered_by/);
});

test("production Gateway health gates require an explicit production environment", () => {
  const noSecretSync = readWorkflow(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
  const productionGateway = readWorkflow(".github/workflows/cloudflare-production-gateway.yml");

  assert.ok(noSecretSync.includes('h.environment !== "production"'));
  assert.ok(noSecretSync.includes('health.environment !== "production"'));
  assert.ok(noSecretSync.includes('h.environment === "production"'));
  assert.ok(!noSecretSync.includes('h.environment === "staging"'));
  assert.ok(!noSecretSync.includes('h.environment !== "staging"'));
  assert.ok(!noSecretSync.includes('health.environment === "staging"'));
  assert.ok(!noSecretSync.includes('health.environment !== "staging"'));

  assert.ok(productionGateway.includes('health.environment === "production"'));
  assert.ok(productionGateway.includes('h.environment!=="production"'));
  assert.ok(!productionGateway.includes('health.environment !== "staging"'));
  assert.ok(!productionGateway.includes('h.environment==="staging"'));
});

test("legacy production Gateway deployment preserves the disabled Document Pathway release state", () => {
  const source = readWorkflow(".github/workflows/cloudflare-production-gateway.yml");
  for (const required of [
    '--keep-vars',
    '--var "IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:false"',
    '--var "IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:false"',
    '--var "IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:"'
  ]) assert.ok(source.includes(required), "legacy Gateway deployment must preserve " + required);
  const healthStart = source.indexOf("- name: Verify production gateway health");
  const versionStart = source.indexOf("- name: Verify and report active Gateway Worker version", healthStart);
  const health = source.slice(healthStart, versionStart);
  for (const required of [
    "health.documentPathwayV2Enabled === false",
    'health.documentPathwayV2Mode === "disabled"',
    "health.documentPathwayV2CanaryCount === 0",
    "health.documentIssuanceModuleEnabled === true",
    "health.documentGovernanceEnforced === false"
  ]) assert.ok(health.includes(required), "legacy Gateway health must verify " + required);
  const versionCheck = source.slice(versionStart);
  assert.ok(versionCheck.includes("h.documentPathwayV2Enabled!==false"));
  assert.ok(versionCheck.includes('h.documentPathwayV2Mode!=="disabled"'));
  assert.ok(versionCheck.includes("h.documentPathwayV2CanaryCount!==0"));
});

test("frontend-release Gateway fallback prints observed health fields and fails closed on every disabled-pathway contract field", () => {
  const source = readWorkflow(".github/workflows/cloudflare-pages-deploy.yml");
  const start = source.indexOf("- name: Disable Gateway V2 if any frontend release gate fails");
  const end = source.indexOf("- name: Publish migration boundary", start);
  const fallback = source.slice(start, end);
  assert.ok(start >= 0 && end > start, "Gateway fallback block must remain present");
  for (const required of [
    "Gateway rollback health observed:",
    "GATEWAY_ROLLBACK_HEALTH_CONTRACT_FAILED:",
    'h.environment !== "production"',
    "h.commit !== process.env.GIT_SHA",
    "h.documentPathwayV2Enabled !== false",
    'h.documentPathwayV2Mode !== "disabled"',
    "h.documentPathwayV2CanaryCount !== 0"
  ]) assert.ok(fallback.includes(required), "Gateway fallback must diagnose and enforce " + required);
});

test("production Firestore publisher verifies PCU ED rules, source size and rollback baseline", () => {
  const source = readWorkflow(".github/workflows/firestore-production-no-billing.yml");
  assert.match(source, /rules_bytes=.*wc -c/);
  assert.match(source, /rules_bytes > 245000/);
  assert.match(source, /PREVIOUS_FIRESTORE_RULESET/);
  assert.match(source, /VERIFIED_ROLLBACK_BASELINE/);
  assert.match(source, /previous_ruleset_body=.*rules_api_request GET/);
  assert.match(source, /\.source\.files/);
  for (const required of [
    "function jobDescriptionExecutiveDirector()",
    "match /pcuTenants/{tenantId}",
    'collectionName in ["nodes","mandates","jobDescriptions"]&&jobDescriptionExecutiveDirector()',
    '"PCU_JOB_DESCRIPTION_APPROVED","PCU_JOB_DESCRIPTION_RETURNED"',
    'request.resource.data.get("executiveDirectorReview",{}).get("actorUid","")==request.auth.uid',
    'request.resource.data.get("executiveDirectorReview",{}).get("actorCapacity","")=="Executive Director"',
    'request.resource.data.get("executiveDirectorReview",{}).get("note","").size()>0',
    'request.resource.data.diff(resource.data).affectedKeys().hasOnly(["status","executiveDirectorReview","updatedAt"])'
  ]) assert.ok(source.includes(required), "production publisher must read back " + required);
});


test("rules-only production publisher is manual, owner-approved, rollback-captured, and never deploys indexes", () => {
  const source = readWorkflow(".github/workflows/firestore-rules-only-manual.yml");
  assert.match(source, /^  workflow_dispatch:/m);
  assert.doesNotMatch(source, /^  (?:push|pull_request|pull_request_target|schedule):/m);
  assert.match(source, /approval_pr_number/);
  assert.match(source, /firestore-rules-approved/);
  assert.match(source, /firestore-rules-approval/);
  assert.match(source, /environment: production/);
  assert.match(source, /PUBLISH RULES/);
  assert.match(source, /merge-base --is-ancestor/);
  assert.match(source, /pulls\/\$APPROVAL_PR_NUMBER\/files/);
  assert.match(source, /later_rules_commits/);
  assert.match(source, /Capture and verify the previous live ruleset for rollback/);
  assert.match(source, /actions\/upload-artifact@v4/);
  assert.match(source, /previous_ruleset_sha256/);
  assert.match(source, /current_live_ruleset/);
  assert.match(source, /latest_main/);
  assert.match(source, /Restore the captured previous ruleset if publication or readback fails/);
  assert.match(source, /ROLLBACK_VERIFIED/);
  assert.match(source, /firebaserules\.googleapis\.com/);
  assert.match(source, /rulesets/);
  assert.match(source, /releases\/cloud\.firestore/);
  assert.doesNotMatch(source, /firestore:indexes|gcloud firestore indexes|firebase deploy|firebase-tools deploy/);
  assert.match(source, /This workflow does not deploy Firestore indexes/);
});
