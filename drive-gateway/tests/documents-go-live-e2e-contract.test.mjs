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

test("production E2E waits only for deployment workflows triggered by changed paths",async()=>{
 const source=await readFile(workflow,"utf8");
 assert.match(source,/on:\s+push:/);
 assert.ok(source.includes("workflow_dispatch:"));
 assert.doesNotMatch(source,/workflow_run:/);
 assert.ok(source.includes("drive-gateway/src/**"));
 assert.ok(source.includes("Deploy IRPA Google Drive Gateway"));
 assert.ok(source.includes("Deploy IRPA Gateway to Cloudflare Production (No Secret Sync)"));
 assert.ok(source.includes("Deploy IRPA Governance Frontend to Cloudflare Workers"));
 assert.ok(source.includes("Wait for matching production deployments for changed components"));
 assert.ok(source.includes("needs_frontend=true"));
 assert.ok(source.includes("needs_gateway_worker=true"));
 assert.ok(source.includes("needs_gateway_no_secret_sync=true"));
 assert.ok(!source.includes("documents-go-live-production-e2e.yml' <<< \"$changed\""));
 assert.ok(source.includes('wait_for_workflow "Deploy IRPA Google Drive Gateway"'));
 assert.ok(source.includes('wait_for_workflow "Deploy IRPA Gateway to Cloudflare Production (No Secret Sync)"'));
 assert.ok(source.includes('if [ "$needs_frontend" = true ]'));
 assert.ok(source.includes('if [ "$needs_gateway_worker" = true ]'));
 assert.ok(source.includes('if [ "$needs_gateway_no_secret_sync" = true ]'));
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

test("workflow-only Documents E2E edits do not trigger a production Gateway deployment",async()=>{
 const deploy=await readFile(fileURLToPath(new URL("../../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml",import.meta.url)),"utf8");
 assert.doesNotMatch(deploy,/\.github\/workflows\/documents-go-live-production-e2e\.yml/);
 assert.match(deploy,/Workflow-only edits must not trigger a production Worker deployment/);
 assert.match(deploy,/contains\(join\(github\.event\.head_commit\.modified, ','\), 'drive-gateway\/'\)/);
});

test("production Gateway deployments ignore Gateway test-only paths",async()=>{
 const standard=await readFile(fileURLToPath(new URL("../../.github/workflows/cloudflare-gateway-deploy.yml",import.meta.url)),"utf8");
 const noSecret=await readFile(fileURLToPath(new URL("../../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml",import.meta.url)),"utf8");
 assert.doesNotMatch(standard,/drive-gateway\\\/\\*\\*/);
 assert.match(standard,/drive-gateway\\\/src\\\/\\*\\*/);
 assert.doesNotMatch(noSecret,/drive-gateway\\\/\\*\\*/);
 assert.match(noSecret,/drive-gateway\\\/src\\\/\\*\\*/);
 assert.doesNotMatch(standard,/cloudflare-gateway-deploy\\.yml/);
 assert.doesNotMatch(noSecret,/cloudflare-production-gateway-no-secret-sync\\.yml/);
 assert.doesNotMatch(noSecret,/documents-go-live-production-e2e\\.yml/);
 assert.match(workflowTextForPathWait,/drive-gateway/);
});

test("production E2E limits cleanup to explicit canary document IDs",async()=>{
 const source=await readFile(suite,"utf8");
 assert.match(source,/DOC-GOLIVE-CANARY-/);
 assert.match(source,/cleanup-fixture/);
 assert.match(source,/only DOC-\*-CANARY-\* production fixtures/);
 assert.match(source,/encodeQrMatrix/);
 assert.match(source,/amountInWords/);
});

test("13-check accounting is 12 API issue types plus DOCUMENT_REGISTER through the UI and Worker governance scope",async()=>{
 const suiteText=await readFile(suite,"utf8");
 assert.match(suiteText,/apiIssuedTypes/);
 assert.match(suiteText,/registered:13,apiIssued:12,uiRegisterType:"DOCUMENT_REGISTER",totalChecks:13/);
 assert.match(suiteText,/Issue an IRPA Document/);
 assert.match(suiteText,/DOCUMENT_REGISTER/);
 const types=await readFile(fileURLToPath(new URL("../../src/documents/irpaDocumentTypes.mjs",import.meta.url)),"utf8");
 assert.match(types,/DOCUMENT_REGISTER:[^\n]*issueScope:"GOVERNANCE"/);
 const worker=await readFile(fileURLToPath(new URL("../src/documentLifecycle.mjs",import.meta.url)),"utf8");
 assert.match(worker,/IRPA_DOCUMENT_TYPES\[type\]/);
 assert.match(worker,/documentIssueAllowed\(identity,authoritySession,type\)/);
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
