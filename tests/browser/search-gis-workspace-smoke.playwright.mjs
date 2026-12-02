import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
  env: { ...process.env, VITE_USE_FIREBASE_EMULATORS: "true" },
  stdio: "ignore"
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    try {
      const response = await fetch("http://127.0.0.1:4173/");
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(1000);
  }
  assert.ok(ready, "Vite did not become ready for the browser smoke test");

  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
    await page.locator("#root").waitFor({ state: "attached" });
    await page.waitForFunction(() => {
      const root = document.querySelector("#root");
      return Boolean(root && root.textContent && root.textContent.trim().length > 0);
    }, null, { timeout: 30000 });
    const bodyText = await page.locator("#root").innerText();
    assert.ok(bodyText.trim().length > 0, "application rendered an empty root");
    assert.deepEqual(pageErrors, [], "application emitted uncaught browser exceptions");
    await page.close();
  }
  process.stdout.write("PASS: application entry point rendered without uncaught browser errors in desktop and mobile Chromium viewports using Firebase emulator configuration.\n");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
