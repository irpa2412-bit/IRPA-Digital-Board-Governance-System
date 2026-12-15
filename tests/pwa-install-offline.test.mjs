import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("manifest defines root install scope and app icons", () => {
  const manifest = JSON.parse(read("../public/manifest.webmanifest"));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  for (const size of ["192x192", "512x512"]) assert.ok(manifest.icons.some(icon => icon.sizes === size));
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  for (const path of ["../public/icons/irpa-192.svg", "../public/icons/irpa-512.svg", "../public/icons/irpa-maskable.svg"]) assert.ok(existsSync(new URL(path, import.meta.url)));
});

test("service worker source uses only the build placeholder and excludes privileged traffic", () => {
  const source = read("../public/sw.js");
  assert.match(source, /const BUILD_KEY="__IRPA_BUILD_COMMIT__";/);
  assert.equal((source.match(/const BUILD_KEY=/g) || []).length, 1);
  assert.doesNotMatch(source, /const BUILD_KEY="(?!__IRPA_BUILD_COMMIT__")[^"]+";/);
  assert.doesNotMatch(source, /20261126-refresh-pwa-1/);
  assert.match(source, /self\.skipWaiting\(\)/);
  assert.match(source, /self\.clients\.claim\(\)/);\n  assert.match(source, /key!==CACHE_NAME/);\n  assert.match(source, /CACHE_PREFIX\\+BUILD_KEY/);
  assert.match(source, /p\.startsWith\("\/api\/"\)/);
  for (const path of ["/", "/index.html", "/offline.html", "/manifest.webmanifest", "/install.js"]) assert.ok(source.includes(path));
  assert.match(source, /signature/);
  assert.match(source, /approval/);
  assert.match(source, /SKIP_WAITING/);
});

test("built service worker replaces the placeholder with the commit-derived build key", () => {
  const built = readFileSync(resolve(process.cwd(), "dist/sw.js"), "utf8");
  const expected = String(process.env.GITHUB_SHA || process.env.VITE_BUILD_COMMIT || process.env.VITE_BUILD_STAMP || "local").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12);
  assert.doesNotMatch(built, /__IRPA_BUILD_COMMIT__/);
  assert.ok(built.includes('const BUILD_KEY="' + expected + '";'), "dist/sw.js must contain the exact build-derived BUILD_KEY " + expected);
  assert.doesNotMatch(built, /20261126-refresh-pwa-1/);
});

test("install prompt, iOS instructions and non-blocking network banner are available", () => {
  const source = read("../public/install.js");
  assert.match(source, /beforeinstallprompt/);
  assert.match(source, /iPhone or iPad/);
  assert.match(source, /navigator\.onLine/);
  assert.match(source, /serviceWorker/);
  assert.match(source, /pointer-events:none/);
  assert.match(source, /ios\.hidden=!isIOS/);
  assert.match(source, /https:\/\/irpa-digital-board-governance-frontend\.irpa-governance\.workers\.dev/);
});

test("both Firestore clients enable persistent IndexedDB cache", () => {
  const source = read("../src/firebase/config.js");
  assert.match(source, /persistentLocalCache/);
  assert.match(source, /persistentMultipleTabManager/);
  assert.equal((source.match(/initializeFirestore\(/g) || []).length, 2);
});

test("native builds use Cloudflare production origin and bundle offline fallbacks", () => {
  const config = read("../capacitor.config.ts");
  const main = read("../electron/main.cjs");
  const offline = read("../electron/offline.html");
  assert.doesNotMatch(config, /server:\s*\{\s*url:/);
  assert.match(main, /https:\/\/irpa-digital-board-governance-frontend\.irpa-governance\.workers\.dev/);
  assert.match(offline, /https:\/\/irpa-digital-board-governance-frontend\.irpa-governance\.workers\.dev/);
  assert.ok(existsSync(new URL("../electron/offline.html", import.meta.url)));
  assert.ok(existsSync(new URL("../public/offline.html", import.meta.url)));
});

test("first-party portals remain present", () => {
  for (const name of ["ITOperationsPortal", "CommunicationMediaPortal", "ExternalAuditorPortal", "GatewaySigningPortal", "GrantIntelligencePortal", "ProcurementPortal", "ResearchStatisticsKnowledgePortal"]) {
    assert.ok(existsSync(new URL("../src/pages/" + name + ".jsx", import.meta.url)), name);
  }
});
