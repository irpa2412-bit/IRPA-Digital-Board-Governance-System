import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("application distribution is administered from Administrator Settings, not a startup popup", async () => {
  const app = await read("../src/App.jsx");
  const settings = await read("../src/pages/Settings.jsx");
  assert.doesNotMatch(app, /function DownloadInstallPrompt/);
  assert.doesNotMatch(app, /<DownloadInstallPrompt\/>/);
  assert.match(settings, /APPLICATION DISTRIBUTION/);
  assert.match(settings, /Application Downloads & Installation/);
  assert.match(settings, /function installApplication\(\)/);
  assert.match(settings, /function downloadDesktopShortcut\(\)/);
  assert.match(settings, /Install \/ Add to PC/);
  assert.match(settings, /Download PC Shortcut \.url/);
  assert.match(settings, /actions\/runs\/35520435278/);
  assert.match(settings, /archive\/refs\/heads\/main\.zip/);
  assert.match(settings, /Open Live Application/);
  assert.match(settings, /Return to Application/);
  assert.match(settings, /href="\/downloads\//);
  assert.match(settings, /IRPA-DBGS-Setup-1\.0\.0\.exe/);
  assert.match(settings, /IRPA-DBGS-Android-debug\.apk/);
  assert.match(settings, /iPhone \/ iPad/);
  assert.match(settings, /927c26dd712a13f409339ef063141af08ca89b8dd376dabfaddd6f202a80f8a8/);
  assert.match(settings, /0a24d9483cb37eaa2f9a442ec052868c0950e530d4201c91f91723304bac464a/);
});

test("public download catalogue remains the detailed distribution source", async () => {
  const page = await read("../public/downloads/index.html");
  assert.match(page, /Windows installer/);
  assert.match(page, /Android APK/);
  assert.match(page, /iPhone and iPad/);
  assert.match(page, /SHA-256 checksums/);
  assert.match(page, /Add to Home Screen/);
});
