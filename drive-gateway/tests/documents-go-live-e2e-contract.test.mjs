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

test("production E2E runs once per relevant push, waits for matching changed-component deployments and uploads role-menu evidence",async()=>{
 const source=await readFile(workflow,"utf8");
 assert.match(source,/on:\s+push:/);
 assert.ok(source.includes("workflow_dispatch:"));
 assert.doesNotMatch(source,/workflow_run:/);
 assert.ok(source.includes("Deploy IRPA Gateway to Cloudflare Production (No Secret Sync)"));
 assert.ok(source.includes("Deploy IRPA Governance Frontend to Cloudflare Workers"));
 assert.ok(source.includes("Wait for matching production deployments for changed components"));
 assert.ok(source.includes("needs_frontend=true"));
 assert.ok(source.includes("needs_gateway=true"));
 assert.ok(source.includes("wait_for_workflow"));
 assert.ok(source.includes('if [ "$needs_frontend" = true ]'));
 assert.ok(source.includes('if [ "$needs_gateway" = true ]'));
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

test("production E2E limits cleanup to explicit canary document IDs",async()=>{
 const source=await readFile(suite,"utf8");
 assert.match(source,/DOC-GOLIVE-CANARY-/);
 assert.match(source,/cleanup-fixture/);
 assert.match(source,/only DOC-\*-CANARY-\* production fixtures/);
 assert.match(source,/encodeQrMatrix/);
 assert.match(source,/amountInWords/);
});

test("service-worker cache key is derived from the Vite asset build ID, never a fixed release string",async()=>{
 const swText=await readFile(new URL("../../public/sw.js",import.meta.url),"utf8");
 const viteText=await readFile(new URL("../../vite.config.js",import.meta.url),"utf8");
 assert.match(swText,/const BUILD_KEY="__IRPA_BUILD_COMMIT__";/);
 assert.doesNotMatch(swText,/const BUILD_KEY="(?!__IRPA_BUILD_COMMIT__)[^"]{6,}";/);
 assert.match(viteText,/const assetBuildId = String\(process\.env\.GITHUB_SHA/);
 assert.match(viteText,/irpa-commit-keyed-service-worker/);
 assert.match(viteText,/BUILD_KEY=.*assetBuildId/);
});
