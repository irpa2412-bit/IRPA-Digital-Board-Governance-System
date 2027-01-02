import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const suite=fileURLToPath(new URL("../../tests/production/documents-go-live-production.spec.mjs",import.meta.url));
const workflow=fileURLToPath(new URL("../../.github/workflows/documents-go-live-production-e2e.yml",import.meta.url));
const config=fileURLToPath(new URL("../../playwright.documents-go-live.config.mjs",import.meta.url));

test("production document E2E suite has valid JavaScript syntax",()=>{
 const result=spawnSync(process.execPath,["--check",suite],{encoding:"utf8"});
 assert.equal(result.status,0,result.stderr||result.stdout);
});

test("production E2E waits only for production deployments triggered by changed paths",async()=>{
 const source=await readFile(workflow,"utf8");
 assert.match(source,/on:\s+push:/);
 assert.ok(source.includes("workflow_dispatch:"));
 assert.doesNotMatch(source,/workflow_run:/);
 assert.ok(source.includes("drive-gateway/src/**"));
 assert.ok(source.includes("Deploy IRPA Gateway to Cloudflare Production (No Secret Sync)"));
 assert.ok(source.includes("Deploy IRPA Governance Frontend to Cloudflare Workers"));
 assert.ok(source.includes("Wait for matching production deployments for changed components"));
 assert.ok(source.includes("needs_frontend=true"));
 assert.ok(source.includes("needs_gateway_no_secret_sync=true"));
 assert.ok(!source.includes("needs_gateway_worker"));
 assert.ok(!source.includes("Deploy IRPA Google Drive Gateway"));
 assert.ok(!source.includes("documents-go-live-production-e2e.yml' <<< \"$changed\""));
 assert.ok(source.includes('wait_for_workflow "Deploy IRPA Gateway to Cloudflare Production (No Secret Sync)"'));
 assert.ok(source.includes('if [ "$needs_frontend" = true ]'));
 assert.ok(source.includes('if [ "$needs_gateway_no_secret_sync" = true ]'));
 assert.ok(source.includes("gateway_runtime_changed"));
 assert.ok(source.includes("drive-gateway/(src/|wrangler[.]toml$|package(-lock)?[.]json$)"));
 assert.ok(source.includes("config/documents-pathway-release.json"));
 assert.ok(source.includes("test-results/"));
 const suiteText=await readFile(suite,"utf8");
 assert.match(suiteText,/role-menus/);
 assert.match(source,/FIREBASE_SERVICE_ACCOUNT_IRPA_DIGITAL_BOARD_GOVERNANCE/);
 assert.match(source,/production-document-e2e-fixtures\.cjs setup/);
 assert.match(source,/production-document-e2e-fixtures\.cjs cleanup/);
 assert.doesNotMatch(source,/secrets\.IRPA_E2E_ED_EMAIL/);
 const configText=await readFile(config,"utf8");
 assert.match(configText,/tests\/production/);
});

test("Gateway production deploys are limited to Worker runtime/config changes",async()=>{
 const standard=await readFile(fileURLToPath(new URL("../../.github/workflows/cloudflare-gateway-deploy.yml",import.meta.url)),"utf8");
 const noSecret=await readFile(fileURLToPath(new URL("../../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml",import.meta.url)),"utf8");
 const e2e=await readFile(workflow,"utf8");
 for(const source of [standard,noSecret]){
  assert.ok(source.includes("drive-gateway/src/**"));
  assert.ok(source.includes("drive-gateway/wrangler.toml"));
  assert.ok(source.includes("drive-gateway/package.json"));
  assert.ok(source.includes("drive-gateway/package-lock.json"));
  assert.ok(!source.includes("drive-gateway/**"));
  assert.ok(!source.includes("drive-gateway/tests"));
  assert.ok(!source.includes("drive-gateway/test"));
 }
 assert.ok(standard.includes("config/documents-pathway-release.json"));
 assert.ok(noSecret.includes("config/documents-pathway-release.json"));
 assert.ok(!standard.includes(".github/workflows/cloudflare-gateway-deploy.yml"));
 assert.ok(!noSecret.includes(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml"));
 assert.ok(!noSecret.includes("contains(join(github.event.head_commit.modified, ','), 'drive-gateway/'"));
 assert.ok(noSecret.includes(".github/workflows/stamp-production-canary.yml"));
 assert.ok(noSecret.includes(".github/workflows/cloudflare-pages-deploy.yml"));
 assert.ok(e2e.includes("drive-gateway/(src/|wrangler[.]toml$|package(-lock)?[.]json$)"));
 assert.ok(!e2e.includes("grep -Eq '^drive-gateway/'"));
 assert.ok(e2e.includes("gateway_runtime_changed"));
 assert.ok(!e2e.includes("needs_gateway_worker"));
 assert.ok(!e2e.includes('wait_for_workflow "Deploy IRPA Google Drive Gateway"'));
 assert.ok(noSecret.includes("Verify live production health reports the disabled pathway state"));
 assert.ok(noSecret.includes("Verify and record active Gateway version and exact live commit"));
 assert.ok(!noSecret.includes("withFirestoreQuotaRetry"));
 assert.ok(!noSecret.includes("profileRef.get()"));
 assert.ok(!noSecret.includes("profileRef.create({"));
 assert.ok(!noSecret.includes("firebase-admin/firestore"));
 assert.ok(!noSecret.includes("Create additive TRIAL fixture and run production data canary"));
});

test("production E2E form locators match rendered controls and fail fast",async()=>{
 const suiteText=await readFile(suite,"utf8");
 const ui=await readFile(fileURLToPath(new URL("../../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url)),"utf8");
 const configText=await readFile(config,"utf8");
 assert.match(ui,/const multiField=new Set\(\["items","travelDates","inspection","otherIncomeExplanation"\]\)/);
 assert.match(suiteText,/const descriptionControl=uiFields\.nth\(5\)\.locator\("input,textarea"\)/);
 assert.doesNotMatch(suiteText,/uiFields\.nth\(5\)\.locator\("textarea"\)/);
 assert.match(suiteText,/descriptionControl\.fill\([^;]+\{timeout:15000\}\)/);
 assert.match(configText,/actionTimeout:15\*1000/);
 assert.match(configText,/navigationTimeout:30\*1000/);
 assert.ok(suiteText.includes("const stampTargets=[invoiceTzsId]"));
 assert.ok(suiteText.includes("documentId:invoiceTzsId,reason:\"Automated production canary cleanup validation.\""));
});

test("letterhead SVG decoding uses browser Image.decode and API cleanup has a separate request timeout",async()=>{
 const ui=await readFile(fileURLToPath(new URL("../../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url)),"utf8");
 const suiteText=await readFile(suite,"utf8");
 assert.match(ui,/const image=new Image\(\)/);
 assert.match(ui,/await image\.decode\(\)/);
 assert.match(ui,/URL\.revokeObjectURL\(imageUrl\)/);
 assert.doesNotMatch(ui,/createImageBitmap\(/);
 assert.match(suiteText,/timeout:90_000/);
});

test("production E2E limits cleanup to explicit canary document IDs",async()=>{
 const source=await readFile(suite,"utf8");
 assert.match(source,/DOC-GOLIVE-CANARY-/);
 assert.match(source,/cleanup-fixture/);
 assert.match(source,/fixture!==true/);
 assert.match(source,/void-issued/);
 assert.match(source,/Automated production document E2E canary cleanup/);
 assert.match(source,/encodeQrMatrix/);
 assert.match(source,/amountInWords/);
});

test("15-document production accounting covers 14 API issue types, 14 authenticated live canaries including QR-verified unstamped Cash Receipt, and DOCUMENT_REGISTER",async()=>{
 const suiteText=await readFile(suite,"utf8");
 assert.match(suiteText,/apiIssuedTypes/);
  assert.match(suiteText,/const types=apiIssuedTypes;/);
  assert.match(suiteText,/officialStampApplied\)\.toBeUndefined\(\)/);
  assert.match(suiteText,/workbookBase64/);
  assert.match(suiteText,/IRPA_BANK_PARTICULARS/);
  assert.match(suiteText,/CASH_RECEIPT\"\)\)sheet\.drawText\(\"TIN:/);
 assert.match(suiteText,/registered:16,apiIssued:14,liveIssueCanaries:14,uiRegisterType:"DOCUMENT_REGISTER",totalChecks:15/);
 assert.match(suiteText,/Issue an IRPA Document/);
 assert.match(suiteText,/DOCUMENT_REGISTER/);
 const types=await readFile(fileURLToPath(new URL("../../src/documents/irpaDocumentTypes.mjs",import.meta.url)),"utf8");
 assert.match(types,/CASH_RECEIPT:[^\n]*fields:\["date","payer","amount","currency","paymentMethod","sourceReference"\]/);
 assert.match(types,/DOCUMENT_REGISTER:[^\n]*issueScope:"GOVERNANCE"/);
 const worker=await readFile(fileURLToPath(new URL("../src/documentLifecycle.mjs",import.meta.url)),"utf8");
 assert.doesNotMatch(worker,/CASH_RECEIPT_EVIDENCE_REQUIRED/);
 assert.match(worker,/IRPA_DOCUMENT_TYPES\[type\]/);
 assert.match(worker,/documentIssueAllowed\(identity,authoritySession,type\)/);
 assert.match(worker,/type==="PURCHASE_ORDER"\s*\?purchaseOrderReleaseAllowed\(identity,authoritySession\):documentIssueAllowed\(identity,authoritySession,type\)/);
 assert.match(worker,/Only an authority permitted to issue this document type may issue DOC-\*-CANARY-\* records/);
 assert.match(worker,/type==="DOCUMENT_REGISTER"\|\|spec\.registration===false/);
 assert.match(worker,/requireDocumentAuthority\(expectedRole,"GOVERNANCE_REGISTER","DOCUMENT_REGISTER"\)/);
 assert.match(worker,/DOCUMENT_REGISTER/);
});

test("source service worker has exactly the build placeholder and preserves immediate activation and old-cache deletion",async()=>{
 const sw=await readFile(fileURLToPath(new URL("../../public/sw.js",import.meta.url)),"utf8");
 const vite=await readFile(fileURLToPath(new URL("../../vite.config.js",import.meta.url)),"utf8");
 assert.match(sw,/const BUILD_KEY="__IRPA_BUILD_COMMIT__";/);
 assert.equal((sw.match(/const BUILD_KEY=/g)||[]).length,1);
 assert.doesNotMatch(sw,/const BUILD_KEY="(?!__IRPA_BUILD_COMMIT__")[^"]+";/);
 assert.doesNotMatch(sw,/20261126-refresh-pwa-1/);
 assert.match(sw,/self\.skipWaiting\(\)/);
 assert.match(sw,/self\.clients\.claim\(\)/);
 assert.match(sw,/key!==CACHE_NAME/);
 assert.match(vite,/irpa-commit-keyed-service-worker/);
 assert.match(vite,/source\.replaceAll\("__IRPA_BUILD_COMMIT__", assetBuildId\)/);
});
