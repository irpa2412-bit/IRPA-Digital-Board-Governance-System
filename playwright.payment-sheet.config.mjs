import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: ["payment-sheet-signing-mobile.spec.mjs"],
  timeout: 90000,
  expect: { timeout: 15000 },
  reporter: [["list"]],
  use: {
    browserName: "chromium",
    baseURL: "http://127.0.0.1:4175",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: [
    {
      command: "npx firebase emulators:start --only auth --project demo-irpa-dgbs --non-interactive",
      url: "http://127.0.0.1:9099",
      reuseExistingServer: false,
      timeout: 120000
    },
    {
      command: "node tests/fixtures/payment-sheet-gateway-server.mjs",
      url: "http://127.0.0.1:4176/health",
      reuseExistingServer: false,
      timeout: 30000
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 4175 --strictPort",
      url: "http://127.0.0.1:4175/",
      env: {
        VITE_USE_FIREBASE_EMULATORS: "true",
        VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS: "true",
        VITE_GOOGLE_DRIVE_GATEWAY_URL: "http://127.0.0.1:4176"
      },
      reuseExistingServer: false,
      timeout: 180000
    }
  ]
});
