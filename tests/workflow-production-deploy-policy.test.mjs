// CI rerun after manual-only meeting verification regression correction.
// CI coverage refresh for production quota safeguards.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const readWorkflow = path => readFileSync(resolve(ROOT, path), "utf8");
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
  ".github/workflows/cloudflare-livekit-secrets.yml"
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
test("dedicated production Firestore workflow is the sole confirmed rules publisher", () => {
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
   assert.match(source, /allow get:if self\\(id\\).*trialDataRecord\\(resource\\.data\\)/);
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
test("isolated staging Firestore rules publisher requires manual DEPLOY RULES confirmation", () => {
  const source = readWorkflow(".github/workflows/publish-staging-firestore-rules-only.yml");
  assert.match(source, /^\s{2}workflow_dispatch:/m);
  assert.doesNotMatch(source, /^\s{2}push:/m);
  assert.match(source, /inputs\.confirm_staging_firestore_rules_deployment == 'DEPLOY RULES'/);
});
test("staging Gateway E2E rules publisher requires exact manual DEPLOY RULES confirmation", () => {
  const source = readWorkflow(".github/workflows/staging-gateway-e2e.yml");
  assert.match(source, /confirm_staging_firestore_rules_deployment:[\s\S]*?default: "no"/);
  const start = source.indexOf("- name: Deploy approved Firestore rules to isolated staging only");
  assert.ok(start >= 0);
  const next = source.indexOf("\n      - name:", start + 1);
  assert.match(source.slice(start, next < 0 ? source.length : next), /github\.event_name == 'workflow_dispatch'.*inputs\.confirm_staging_firestore_rules_deployment == 'DEPLOY RULES'/);
});
test("LiveKit staging frontend rules publisher requires exact manual DEPLOY RULES confirmation", () => {
  const source = readWorkflow(".github/workflows/cloudflare-livekit-staging-frontend.yml");
  assert.match(source, /confirm_staging_firestore_rules_deployment:[\s\S]*?default: "no"/);
  const start = source.indexOf("- name: Deploy committed Firestore rules to the isolated staging project only");
  assert.ok(start >= 0);
  const next = source.indexOf("\n      - name:", start + 1);
  assert.match(source.slice(start, next < 0 ? source.length : next), /github\.event_name == 'workflow_dispatch'.*inputs\.confirm_staging_firestore_rules_deployment == 'DEPLOY RULES'/);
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
test("grant crawler PR deployment is restricted to the isolated staging Worker", () => {
  const source = readWorkflow(".github/workflows/grant-crawler-parallel-staging.yml");
  assert.match(source, /^\s{2}pull_request:/m);
  assert.match(source, /github\.event\.pull_request\.head\.repo\.full_name\s*={2,3}\s*github\.repository/);
  assert.match(source, /feature\/grant-scanners-mainline/);
  assert.match(source, /feature\/grant-engine-provision-panel/);
  assert.match(source, /wrangler deploy --config wrangler\.toml --env staging/);
  assert.match(source, /name = "irpa-grant-crawler-staging"/);
  assert.match(source, /config\.includes\(\x27irpa-google-drive-gateway\x27\)/, "staging config rejects the production gateway target");
});
test("gateway PR workflow runs local emulator tests; deployment is opt-in and staging-only", () => {
  const source = readWorkflow(".github/workflows/staging-gateway-e2e.yml");
  assert.match(source, /^\s{2}pull_request:/m);
  assert.match(source, /github\.event_name == 'workflow_dispatch' && inputs\.deploy_staging == true/);
  assert.match(source, /environment: staging-repair/);
  assert.match(source, /irpa-google-drive-gateway-staging/);
  assert.doesNotMatch(source, /environment:\s*production/);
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
  assert.match(source,/smtpPasswordBindings = bindings\.filter\(b => b\.name === "SMTP_PASSWORD"\)/);
  assert.match(source,/smtpPasswordBindings\.length !== 1 \|\| smtpPasswordBindings\[0\]\?\.type !== "secret_text"/);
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
  assert.match(gateway, /document_pathway_v2 == 'false'/);
  assert.match(gateway, /skip-gateway-auto-deploy/);
  const legacyGateway = readWorkflow(".github/workflows/cloudflare-gateway-deploy.yml");
  assert.match(legacyGateway, /skip-legacy-gateway-deploy/);
  assert.match(gateway, /production data canary skipped/i);
});