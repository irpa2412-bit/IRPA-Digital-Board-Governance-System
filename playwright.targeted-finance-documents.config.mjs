import { defineConfig } from "@playwright/test";
export default defineConfig({
 testDir:"./tests/production",
 testMatch:"targeted-finance-documents.spec.mjs",
 timeout:15*60*1000,
 expect:{timeout:30000},
 fullyParallel:false,
 workers:1,
 retries:0,
 reporter:[["list"],["json",{outputFile:"test-results/targeted-finance-documents-results.json"}]],
 outputDir:"test-results/targeted-finance-documents",
 use:{baseURL:"https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev",browserName:"chromium",headless:true,serviceWorkers:"block",trace:"retain-on-failure",screenshot:"only-on-failure",video:"retain-on-failure"}
});
