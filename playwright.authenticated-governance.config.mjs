import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  // TEMP-DIAGNOSTIC: narrowed to the stamp/directory regression only; revert before merge.
  testMatch: ["admin-stamp-directory-mocked-ui-state.spec.mjs", "startup-crash-authenticated.spec.mjs"],
  // TEMP-DIAGNOSTIC: 20-second per-test cap; revert before merge.
  timeout: 20000,
  expect: { timeout: 30000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["json", { outputFile: "test-results/results.json" }]
  ],
  use: {
    baseURL: "http://127.0.0.1:4174",
    browserName: "chromium",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: {
    command: "npm run build && npm run preview -- --host 127.0.0.1 --port 4174 --strictPort",
    url: "http://127.0.0.1:4174/",
    env: { VITE_USE_FIREBASE_EMULATORS: "true", VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS: "true" },
    reuseExistingServer: false,
    timeout: 180000
  }
});
