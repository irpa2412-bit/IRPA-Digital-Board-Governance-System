import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: ["payment-sheet-signing-mobile.spec.mjs", "payment-sheet-bearer-links.spec.mjs", "structured-payment-sheet-real-routes.spec.mjs", "signature-type-palette-gate.spec.mjs"],
  timeout: 90000,
  expect: { timeout: 15000 },
  reporter: [["list"], ["json", { outputFile: "test-results/payment-browser-matrix.json" }]],
  projects: [
    { name: "phone-390x844", use: { viewport: { width: 390, height: 844 } } },
    { name: "laptop-1440x900", use: { viewport: { width: 1440, height: 900 } } }
  ],
  use: {
    browserName: "chromium",
    baseURL: "http://127.0.0.1:4175",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: {
    command: 'npx firebase emulators:exec --config firebase.payment-sheet.emulator.json --only auth,firestore --project demo-irpa-dgbs --non-interactive "node tests/payment-sheet-fixtures/gateway-server.mjs & GATEWAY_PID=$!; npm run dev -- --host 127.0.0.1 --port 4175 --strictPort; kill $GATEWAY_PID"',
    url: "http://127.0.0.1:4175/",
    env: {
      VITE_USE_FIREBASE_EMULATORS: "true",
      VITE_FIRESTORE_EMULATOR_PORT: "8082",
      VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS: "true",
      VITE_GOOGLE_DRIVE_GATEWAY_URL: "http://127.0.0.1:4176"
    },
    reuseExistingServer: false,
    timeout: 180000,
    stdout: "pipe",
    stderr: "pipe"
  }
});
