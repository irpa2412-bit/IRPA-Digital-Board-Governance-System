import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  // Payment-sheet flows use their own Auth + Gateway fixture on ports 4175/4176.
  // They are run separately with playwright.payment-sheet.config.mjs, not skipped.
  testIgnore: ["**/payment-sheet-signing-mobile.spec.mjs", "**/structured-payment-sheet-real-routes.spec.mjs", "**/signature-type-palette-gate.spec.mjs"],
  timeout: 90000,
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
    command: "npm run build && node --test tests/authority-selection-bundle-symbol.test.mjs && npm run preview -- --host 127.0.0.1 --port 4174 --strictPort",
    url: "http://127.0.0.1:4174/",
    env: {
      VITE_USE_FIREBASE_EMULATORS: "true",
      VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS: "true",
      VITE_GOOGLE_DRIVE_GATEWAY_URL: "http://127.0.0.1:4174/__irpa_gateway",
      VITE_DIAGNOSTIC_UNMINIFIED: "true"
    },
    reuseExistingServer: false,
    timeout: 180000
  }
});
