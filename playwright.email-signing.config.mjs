import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/email-signing",
  testMatch: ["email-signing-review.spec.mjs"],
  fullyParallel: true,
  workers: 4,
  timeout: 60000,
  expect: { timeout: 20000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4175",
    browserName: "chromium",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: {
    command: "npm run build && npm run preview -- --host 127.0.0.1 --port 4175 --strictPort",
    url: "http://127.0.0.1:4175/",
    env: { VITE_GOOGLE_DRIVE_GATEWAY_URL: "https://mock-gateway.irpa.test" },
    reuseExistingServer: false,
    timeout: 180000
  }
});
