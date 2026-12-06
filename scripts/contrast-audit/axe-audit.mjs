import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import axe from "axe-core";

const outDir = "docs/contrast-baseline";
const shotDir = path.join(outDir, "screenshots");
fs.mkdirSync(shotDir, { recursive: true });
const baseUrl = process.env.CONTRAST_AUDIT_URL || "http://127.0.0.1:4173";
const appSource = fs.readFileSync("src/App.jsx", "utf8");
const navBlock = appSource.match(/const NAV=\{([\s\S]*?)\};const PORTAL_CHILDREN=/);
const groupBlock = appSource.match(/const PORTAL_ROLLER_GROUPS=(\[[\s\S]*?\]);\s*function sortNavigationItems/);
const configuredBlock = appSource.match(/const CONFIGURED_MODULES=\[([^\]]*)\]/);
if (!navBlock || !groupBlock || !configuredBlock) throw new Error("Could not parse authoritative SPA navigation registries in src/App.jsx.");
const modules = new Set();
for (const group of navBlock[1].matchAll(/[A-Z]+:\[([^\]]*)\]/g)) for (const item of group[1].matchAll(/"([^"]+)"/g)) modules.add(item[1]);
for (const item of groupBlock[1].matchAll(/"([^"]+)"/g)) modules.add(item[1]);
for (const item of configuredBlock[1].matchAll(/"([^"]+)"/g)) modules.add(item[1]);
const portalModules = [...modules].filter(Boolean);

const report = {
  generatedAt: new Date().toISOString(), baseUrl,
  routeModel: "SPA modules parsed from src/App.jsx NAV, PORTAL_ROLLER_GROUPS and CONFIGURED_MODULES; no guessed URL paths or API endpoints.",
  authStub: {
    attempted: true,
    identity: "irpa2412@gmail.com (synthetic test identity; no credential sign-in)",
    role: "Administrator",
    method: "Dedicated test-only Vite plugin replaces observeAuthState and rewrites direct app-module auth.currentUser reads to the synthetic user. The Firebase SDK auth object and production source files remain unchanged. Firestore, Storage, and gateway responses are synthetic browser fixtures.",
    patchApplied: false,
    sourceAuthConsumersPatched: false
  },
  portalModules, screensReached: [], screensNotReached: [], violations: [], errors: [], navigationRecoveries: [], navigationDiagnostics: [],
  notMeasured: [
    "Department Portal Builder instances are Firestore-record-defined; the audit supplies an empty synthetic portalDefinitions collection, so dynamically registered department portals are not represented.",
    "Manual review of images, gradients, overlays, alpha compositing, focus/hover states, dynamic data and PDF previews is not performed by axe."
  ]
};
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function runAxe(page, screen) {
  if (!await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ content: axe.source });
  const result = await page.evaluate(async tagList => window.axe.run(document, { runOnly: { type: "tag", values: tagList } }), tags);
  for (const v of result.violations) report.violations.push({
    screen, id: v.id, impact: v.impact, description: v.description, help: v.help, nodes: v.nodes.length,
    targets: v.nodes.slice(0, 50).map(n => ({ target: n.target, summary: n.failureSummary }))
  });
}
async function mockGateway(page) {
  await page.route(url => String(url).includes("irpa-google-drive-gateway"), async route => {
    const requestHeaders = route.request().headers();
    const headers = {
      "access-control-allow-origin": "http://127.0.0.1:4173",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "access-control-allow-headers": requestHeaders["access-control-request-headers"] || "authorization,content-type",
      "access-control-expose-headers": "content-type",
      "access-control-max-age": "86400",
      "vary": "Origin"
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers, body: "" });
    } else {
      const health = new URL(route.request().url()).pathname.endsWith("/health");
      const body = health
        ? { ok: true, status: "ok", environment: "TRIAL", fixture: true }
        : { ok: true, data: [], items: [], records: [], result: [], environment: "TRIAL", fixture: true };
      await route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(body) });
    }
  });
}let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const loginContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const loginPage = await loginContext.newPage();
  await mockGateway(loginPage);
  await loginPage.addInitScript(() => { window.__IRPA_CONTRAST_AUDIT__ = { enabled: true, fixtureOnly: true }; });
  await loginPage.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
  let signInReady = false;
  try {
    await loginPage.locator(".auth-screen").waitFor({ state: "visible", timeout: 10000 });
    signInReady = true;
  } catch {}
  if (signInReady) {
    await loginPage.screenshot({ path: path.join(shotDir, "00-sign-in.png"), fullPage: false, timeout: 15000 });
    report.screensReached.push({ screen: "Sign-in entry", route: "/", screenshot: "screenshots/00-sign-in.png", mode: "unauthenticated" });
    await runAxe(loginPage, "/");
  } else {
    const rootText = (await loginPage.locator("#root").innerText({ timeout: 3000 }).catch(() => "")).trim();
    report.screensNotReached.push({ screen: "Sign-in entry", route: "/", reason: "Unauthenticated entry did not render a visible .auth-screen within 10 seconds. Root text: " + rootText.slice(0, 350) });
  }
  await loginContext.close();

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await mockGateway(page);
  page.on("framenavigated", frame => {
    if (frame === page.mainFrame()) report.navigationDiagnostics.push({ type: "main-frame-navigation", url: frame.url() });
  });
  page.on("pageerror", error => report.navigationDiagnostics.push({ type: "page-error", message: String(error.message || error).slice(0, 500) }));
  page.on("crash", () => report.navigationDiagnostics.push({ type: "page-crash", url: page.url() }));
  page.on("console", message => {
    if (message.type() === "error") report.navigationDiagnostics.push({ type: "console-error", message: message.text().slice(0, 400) });
  });
  await page.addInitScript(({ portalNames }) => {
    const now = new Date().toISOString();
    const user = {
      uid: "contrast-audit-user", email: "irpa2412@gmail.com", emailVerified: true,
      displayName: "IRPA Contrast Audit Fixture", isAnonymous: false, providerData: [],
      getIdToken: async () => "contrast-audit-token",
      getIdTokenResult: async () => ({
        claims: { admin: true, role: "Administrator", irpaRoles: ["Administrator"], email: "irpa2412@gmail.com" },
        token: "contrast-audit-token", expirationTime: new Date(Date.now() + 3600000).toISOString(),
        issuedAtTime: now, authTime: now, signInProvider: "custom"
      })
    };
    const verification = {};
    for (const portal of portalNames) verification[portal] = { dataType: "governance", environment: "TRIAL", portal, verifiedAt: now };
    try {
      sessionStorage.setItem("irpaPortalDataEntryVerifications", JSON.stringify(verification));
      sessionStorage.setItem("irpaDataEnvironment", "TRIAL");
      sessionStorage.setItem("irpaIdentityDataEnvironment", "ACTUAL");
      sessionStorage.setItem("irpaDataEnvironmentTarget", "Dashboard");
      sessionStorage.setItem("irpaDataTypeVerified", "governance");
      sessionStorage.setItem("irpaDataEnvironmentSelectedAt", now);
      sessionStorage.setItem("irpaActiveAccessAuthority", "ADMINISTRATOR");
    } catch {}
    window.__IRPA_CONTRAST_AUDIT__ = { enabled: true, fixtureOnly: true, user };
  }, { portalNames: portalModules });

  await page.route(/firestore\.googleapis\.com/, async route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
    if (pathname.includes(":batchGet")) {
      const adminDoc = {
        name: "projects/irpa-digital-board-governance/databases/(default)/documents/adminProfiles/contrast-audit-user",
        fields: {
          uid: { stringValue: "contrast-audit-user" }, email: { stringValue: "irpa2412@gmail.com" },
          name: { stringValue: "IRPA Contrast Audit Fixture" }, role: { stringValue: "Administrator" },
          roles: { arrayValue: { values: [{ stringValue: "Administrator" }] } },
          active: { booleanValue: true }, status: { stringValue: "Active" },
          fixture: { booleanValue: true }, environment: { stringValue: "TRIAL" }
        },
        createTime: new Date().toISOString(), updateTime: new Date().toISOString()
      };
      const requested = route.request().postDataJSON()?.documents || [];
      const response = requested.map(name => name.endsWith("/adminProfiles/contrast-audit-user")
        ? { found: adminDoc, readTime: new Date().toISOString() }
        : { missing: name, readTime: new Date().toISOString() });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(response) });
    } else if (pathname.endsWith("/documents/adminProfiles/contrast-audit-user")) {
      const doc = {
        name: "projects/irpa-digital-board-governance/databases/(default)/documents/adminProfiles/contrast-audit-user",
        fields: {
          uid: { stringValue: "contrast-audit-user" }, email: { stringValue: "irpa2412@gmail.com" },
          name: { stringValue: "IRPA Contrast Audit Fixture" }, role: { stringValue: "Administrator" },
          roles: { arrayValue: { values: [{ stringValue: "Administrator" }] } },
          active: { booleanValue: true }, status: { stringValue: "Active" },
          fixture: { booleanValue: true }, environment: { stringValue: "TRIAL" }
        },
        createTime: new Date().toISOString(), updateTime: new Date().toISOString()
      };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(doc) });
    } else if (pathname.includes(":runQuery")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    } else if (/\/documents\/[^/]+\/[^/]+$/.test(pathname)) {
      await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: 5, status: "NOT_FOUND", message: "Synthetic audit fixture has no such document." } }) });
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ documents: [], nextPageToken: "" }) });
    }
  });
  await page.route(/firebasestorage\.googleapis\.com/, route => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: 404, message: "No synthetic audit fixture object." } }) }));
  await page.route(/cloudfunctions\.net|cloudfunctions\.googleapis\.com/, route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: null }) }));

  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
  report.authStub.patchApplied = await page.evaluate(() => window.__IRPA_CONTRAST_AUTH_OBSERVER__ === true);
  report.authStub.sourceAuthConsumersPatched = await page.evaluate(() => window.__IRPA_CONTRAST_AUTH_CONSUMERS__ === true);
  try {
    await page.locator(".app-shell").waitFor({ state: "visible", timeout: 20000 });
  } catch {
    const body = (await page.locator("#root").innerText({ timeout: 3000 }).catch(() => "")).trim();
    const reason = report.authStub.patchApplied
      ? "Test-only auth observer was substituted, but the app shell did not render. Root text: " + body.slice(0, 500)
      : "Test-only Vite plugin did not mark the loaded auth module; observeAuthState was not substituted.";
    report.errors.push(reason);
    for (const module of portalModules) report.screensNotReached.push({ screen: module, route: "portal:" + module, reason });
    await context.close();
    throw new Error(reason);
  }
  if (!report.authStub.patchApplied) report.errors.push("App shell rendered without the expected Vite auth-observer marker.");
  await page.screenshot({ path: path.join(shotDir, "001-Dashboard.png"), fullPage: false, timeout: 12000 });
  report.screensReached.push({ screen: "Dashboard", route: "portal:Dashboard", screenshot: "screenshots/001-Dashboard.png", mode: "synthetic-admin" });
  await runAxe(page, "Dashboard");

  const dispatchModule = async module => page.evaluate(name =>
    window.dispatchEvent(new CustomEvent("irpa:navigate", { detail: { module: name } })), module);
  const waitForModule = async (module, timeout = 8000) => page.waitForFunction(name =>
    Array.from(document.querySelectorAll("[data-active-portal-content]"))
      .some(el => el.getAttribute("data-active-portal-content") === name),
    module, { timeout }
  );
  const recoverAndRetry = async (module, originalError) => {
    report.navigationRecoveries.push({ module, reason: String(originalError.message || originalError).slice(0, 350), fromUrl: page.url() });
    await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.locator(".app-shell").waitFor({ state: "visible", timeout: 20000 });
    const patched = await page.evaluate(() => window.__IRPA_CONTRAST_AUTH_OBSERVER__ === true);
    if (!patched) throw new Error("After page reload, the test-only auth observer marker was absent.");
    await dispatchModule(module);
    await waitForModule(module, 10000);
  };

  let index = 1;
  for (const module of portalModules) {
    if (module === "Dashboard") continue;
    index++;
    try {
      try {
        await dispatchModule(module);
        await waitForModule(module, 8000);
      } catch (firstError) {
        const message = String(firstError.message || firstError);
        if (/Execution context was destroyed|frame was detached|Target closed|crash/i.test(message)) {
          await recoverAndRetry(module, firstError);
        } else if (/Timeout/i.test(message)) {
          await page.waitForTimeout(300);
          await dispatchModule(module);
          await waitForModule(module, 6000);
        } else {
          throw firstError;
        }
      }
      await page.waitForTimeout(350);
      if (await page.locator("[data-irpa-field-gate]").count()) {
        report.screensNotReached.push({ screen: module, route: "portal:" + module, reason: "FieldEntryDataGate remained visible with the synthetic TRIAL verification fixture." });
        continue;
      }
      const safe = module.replace(/[^a-z0-9_-]+/gi, "-").slice(0, 64) || "portal";
      const filename = String(index).padStart(3, "0") + "-" + safe + ".png";
      const shot = "screenshots/" + filename;
      await page.screenshot({ path: path.join(shotDir, filename), fullPage: false, timeout: 12000 })
        .catch(e => report.errors.push("Screenshot " + module + ": " + e.message));
      report.screensReached.push({ screen: module, route: "portal:" + module, screenshot: shot, mode: "synthetic-admin" });
      await runAxe(page, module);
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    } catch (e) {
      const livePortal = await page.locator("[data-active-portal-content]").first().getAttribute("data-active-portal-content").catch(() => "");
      const diagnostic = report.navigationDiagnostics.slice(-6).map(x => x.type + ": " + (x.message || x.url || "")).join("; ");
      report.screensNotReached.push({
        screen: module, route: "portal:" + module,
        reason: "SPA navigation/render failed after retry. " + String(e.message || e).slice(0, 350)
          + (livePortal ? " Active portal remained " + livePortal + "." : "")
          + (diagnostic ? " Recent browser diagnostics: " + diagnostic : "")
      });
    }
  }
  await context.close();
} catch (e) {
  if (!report.errors.some(x => x === String(e.message || e))) report.errors.push("Browser audit failed: " + String(e.message || e));
} finally {
  if (browser) await browser.close().catch(() => {});
}

const reachedModules = report.screensReached.filter(s => s.route.startsWith("portal:"));
const missedModules = report.screensNotReached.filter(s => s.route.startsWith("portal:"));
const byRule = new Map(), byPortal = new Map();
for (const v of report.violations) {
  const rule = byRule.get(v.id) || { rule: v.id, violations: 0, portalsAffected: new Set(), nodes: 0 };
  rule.violations++; rule.portalsAffected.add(v.screen); rule.nodes += v.nodes; byRule.set(v.id, rule);
  const portal = byPortal.get(v.screen) || { portal: v.screen, violations: 0, nodes: 0, colorContrastViolations: 0, colorContrastNodes: 0 };
  portal.violations++; portal.nodes += v.nodes;
  if (v.id === "color-contrast") { portal.colorContrastViolations++; portal.colorContrastNodes += v.nodes; }
  byPortal.set(v.screen, portal);
}
report.violationsByRule = [...byRule.values()].map(v => ({ ...v, portalsAffected: v.portalsAffected.size })).sort((a, b) => b.nodes - a.nodes);
report.violationsByPortal = [...byPortal.values()].sort((a, b) => b.colorContrastNodes - a.colorContrastNodes || b.nodes - a.nodes);
report.fiveWorstPortalsByColorContrast = report.violationsByPortal.filter(v => v.colorContrastNodes > 0).slice(0, 5);
report.colorContrastViolationCount = report.violations.filter(v => v.id === "color-contrast").length;
report.colorContrastNodeCount = report.violations.filter(v => v.id === "color-contrast").reduce((n, v) => n + v.nodes, 0);
report.reachedModuleCount = reachedModules.length;
report.missedModuleCount = missedModules.length;
report.candidateModuleCount = portalModules.length;
report.screensReachedCount = report.screensReached.length;
report.screensNotReachedCount = report.screensNotReached.length;
report.violationCount = report.violations.length;
report.axeNodeCount = report.violations.reduce((n, v) => n + v.nodes, 0);
report.failureList = [...report.screensNotReached.map(s => s.screen + " — " + s.reason), ...report.errors];

const reachedRows = report.screensReached.map(s => "| " + s.screen + " | " + s.route + " | reached | " + (s.screenshot || "—") + " |");
const missedRows = report.screensNotReached.map(s => "| " + s.screen + " | " + s.route + " | " + s.reason.replace(/\|/g, "\\|") + " |");
const ruleRows = report.violationsByRule.map(v => "| " + v.rule + " | " + v.violations + " | " + v.portalsAffected + " | " + v.nodes + " |");
const portalRows = report.violationsByPortal.map(v => "| " + v.portal + " | " + v.violations + " | " + v.nodes + " | " + v.colorContrastViolations + " | " + v.colorContrastNodes + " |");
const worstRows = report.fiveWorstPortalsByColorContrast.map((v, i) => "| " + (i + 1) + " | " + v.portal + " | " + v.colorContrastViolations + " | " + v.colorContrastNodes + " |");
const detailRows = report.violations.map(v => "| " + v.screen + " | " + v.id + " | " + (v.impact || "unknown") + " | " + v.nodes + " | " + v.help.replace(/\|/g, "\\|") + " |");
const md = [
  "# Playwright + axe-core contrast baseline", "", "Generated: " + report.generatedAt, "",
  "- SPA modules in authoritative registry: **" + portalModules.length + "**",
  "- SPA modules reached: **" + report.reachedModuleCount + "**",
  "- SPA modules not reached: **" + report.missedModuleCount + "**",
  "- Screens reached (including sign-in): **" + report.screensReachedCount + "**",
  "- Screens not reached: **" + report.screensNotReachedCount + "**",
  "- axe violations: **" + report.violationCount + "**",
  "- axe affected nodes: **" + report.axeNodeCount + "**",
  "- color-contrast violation instances: **" + report.colorContrastViolationCount + "**",
  "- color-contrast affected nodes: **" + report.colorContrastNodeCount + "**",
  "- Test-only auth observer substituted: **" + report.authStub.patchApplied + "**",
  "- Direct app-module auth.currentUser reads use the synthetic user: **" + report.authStub.sourceAuthConsumersPatched + "**",
  "", "## Fixture and route model", "", report.authStub.method, "", report.routeModel, "",
  "The synthetic administrator uses a test-only identity and one synthetic active adminProfiles document. All other Firestore and Storage responses are empty/absent fixtures. No real credentials or production records are used.",
  "", "## Screens reached", "", "| Screen | SPA route | Result | Screenshot |", "|---|---|---|---|", ...reachedRows,
  "", "## Screens not reached", "", "| Screen | SPA route | Reason |", "|---|---|---|", ...missedRows,
  "", "## axe violations by rule", "", "| Rule | Violation instances | Portals affected | Nodes |", "|---|---:|---:|---:|", ...ruleRows,
  "", "## axe violations by portal", "",
  "| Portal/screen | All violations | All nodes | color-contrast instances | color-contrast nodes |",
  "|---|---:|---:|---:|---:|", ...portalRows,
  "", "## Five worst portals by colour-contrast nodes", "",
  "| Rank | Portal | color-contrast instances | Affected nodes |", "|---:|---|---:|---:|", ...worstRows,
  "", "## Consolidated failure list", "",
  ...(report.failureList.length ? report.failureList.map(x => "- " + x) : ["- No SPA navigation failures recorded."]),
  "", "## Not measured / limitations", "", ...report.notMeasured.map(x => "- " + x),
  "", "## Detailed axe findings", "", "| Screen | Rule | Impact | Nodes | Help |", "|---|---|---|---:|---|", ...detailRows, ""
].join("\n");
fs.writeFileSync(path.join(outDir, "axe-audit.json"), JSON.stringify(report, null, 2) + "\n");
fs.writeFileSync(path.join(outDir, "axe-audit.md"), md);
console.log("Axe audit: modules " + report.reachedModuleCount + "/" + report.candidateModuleCount + " reached; " + report.missedModuleCount + " missed; color-contrast " + report.colorContrastViolationCount + " instances / " + report.colorContrastNodeCount + " nodes; auth fixture " + report.authStub.patchApplied + ".");
