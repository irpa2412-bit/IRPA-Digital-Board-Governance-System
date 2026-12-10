import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: ["signature-coordinate-leave.spec.mjs"],
  timeout: 30000,
  expect: { timeout: 10000 },
  reporter: [["list"]],
  use: {
    browserName: "chromium",
    serviceWorkers: "block"
  }
});
