import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir:"./tests/production",
  testMatch:"documents-go-live-production.spec.mjs",
  timeout:15*60*1000,
  expect:{timeout:30000},
  fullyParallel:false,
  workers:1,
  retries:0,
  reporter:[["list"],["json",{outputFile:"test-results/documents-go-live-results.json"}]],
  outputDir:"test-results/playwright",
  use:{
    baseURL:"https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev",
    browserName:"chromium",
    headless:true,
    actionTimeout:15*1000,
    navigationTimeout:30*1000,
    trace:"retain-on-failure",
    screenshot:"only-on-failure",
    video:"retain-on-failure"
  }
});
