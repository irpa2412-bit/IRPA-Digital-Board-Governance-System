import { chromium, expect } from "@playwright/test";
import { PNG } from "pngjs";
import fs from "node:fs/promises";
import path from "node:path";
import { mockLoginContext } from "./helpers/mock-access-authority-session.mjs";

const MAIN_URL = process.env.IRPA_MAIN_PREVIEW_URL || "http://127.0.0.1:4173";
const PR_URL = process.env.IRPA_PR_PREVIEW_URL || "http://127.0.0.1:4174";
const OUT = process.env.IRPA_SCREENSHOT_OUT || "test-artifacts/workspace-pane-visual-parity";
const EMAIL = "irpa-browser-fixture-admin@example.test";
const PASSWORD = "FixtureOnly-Password-2026!";
const FROZEN_TEST_TIME = new Date();

const PORTALS = [
  "Dashboard",
  "IT Operations",
  "Board Members Registration",
  "Invitations",
  "Members & Personnel",
  "Meetings",
  "Meeting Room",
  "Participants",
  "Resolutions",
  "Voting",
  "Authorization & Approvals",
  "Documents",
  "Signature Platform",
  "Induction and Orientation",
  "Induction Applications",
  "Downloads",
  "Finance Portfolio",
  "Procurement",
  "External Auditor Portal",
  "Auditors & Special Invitees",
  "Settings",
  "Add Administrator",
  "Employee Payments",
  "Actions",
  "Decisions",
  "Reports",
  "Risk Register",
  "Audit Trail",
  "Grant Intelligence & Funding Opportunities",
  "Research, Statistics and Knowledge"
];

const VIEWPORTS = [
  { name: "390", width: 390, height: 844 },
  { name: "768", width: 768, height: 1024 },
  { name: "1440", width: 1440, height: 900 }
];

const blocked = [];
const failures = [];
const panePortals = new Set();
const nonPanePortals = new Set();
const summary = { viewports: [], panePortals: [], nonPanePortals: [], captures: 0, mismatches: [] };

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function createPage(browser, url, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    colorScheme: "light",
    reducedMotion: "reduce"
  });
  const page = await context.newPage();
  await page.clock.install({ time: FROZEN_TEST_TIME });
  page.setDefaultTimeout(15000);
  await mockLoginContext(page);
  await page.route("**/*", route => {
    const target = new URL(route.request().url());
    if (["localhost", "127.0.0.1"].includes(target.hostname)) return route.fallback();
    blocked.push(target.href);
    return route.abort();
  });
  await page.goto(url + "/?adminModule=" + encodeURIComponent("Grant Intelligence & Funding Opportunities"), { waitUntil: "domcontentloaded" });
  await page.locator('.auth-card input[type="email"]').fill(EMAIL);
  await page.locator('.auth-card input[type="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  await expect(page.locator(".auth-card")).toBeHidden({ timeout: 45000 });
  await expect(page.locator(".topbar h2")).toBeVisible({ timeout: 45000 });
  return { context, page };
}

async function openPortal(page, module) {
  await page.goto(page.url().split("/").slice(0, 3).join("/") + "/?adminModule=" + encodeURIComponent(module), { waitUntil: "domcontentloaded" });
  await expect(page.locator(".topbar h2")).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".topbar h2")).not.toHaveText("");
  await expect(page.locator("[data-active-portal-content]:visible").first()).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => {
    return [...document.querySelectorAll("[data-active-portal-content]")].some(element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
    });
  });
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(250);
  const workspace = page.locator("[data-active-portal-content]:visible").first();
  return {
    workspace,
    paneCount: await workspace.locator('button[data-irpa-pane-collapse-toggle]').count(),
    title: (await page.locator(".topbar h2").innerText()).trim()
  };
}

function comparePng(mainBuffer, prBuffer) {
  const a = PNG.sync.read(mainBuffer);
  const b = PNG.sync.read(prBuffer);
  if (a.width !== b.width || a.height !== b.height) {
    return { equal: false, mismatchedPixels: Math.max(a.width * a.height, b.width * b.height), diff: null, dimensions: { main: [a.width, a.height], pr: [b.width, b.height] } };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  let mismatchedPixels = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const different = a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] ||
      a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3];
    if (different) {
      mismatchedPixels++;
      diff.data[i] = 255;
      diff.data[i + 1] = 0;
      diff.data[i + 2] = 0;
      diff.data[i + 3] = 255;
    } else {
      diff.data[i] = 0;
      diff.data[i + 1] = 0;
      diff.data[i + 2] = 0;
      diff.data[i + 3] = 0;
    }
  }
  return { equal: mismatchedPixels === 0, mismatchedPixels, diff: PNG.sync.write(diff), dimensions: { main: [a.width, a.height], pr: [b.width, b.height] } };
}

async function capturePair(mainPage, prPage, viewport, module, artifactName) {
  const mainBuffer = await mainPage.screenshot({
    animations: "disabled",
    caret: "hide",
    mask: [mainPage.locator("#irpa-build-stamp")],
    maskColor: "#526579"
  });
  const prBuffer = await prPage.screenshot({
    animations: "disabled",
    caret: "hide",
    mask: [prPage.locator("#irpa-build-stamp")],
    maskColor: "#526579"
  });
  const base = path.join(OUT, viewport.name);
  await fs.mkdir(base, { recursive: true });
  const mainPath = path.join(base, artifactName + "-main.png");
  const prPath = path.join(base, artifactName + "-pr-a.png");
  await fs.writeFile(mainPath, mainBuffer);
  await fs.writeFile(prPath, prBuffer);
  const comparison = comparePng(mainBuffer, prBuffer);
  if (comparison.diff) await fs.writeFile(path.join(base, artifactName + "-diff.png"), comparison.diff);
  const row = { viewport: viewport.width, portal: module, artifactName, ...comparison };
  summary.captures++;
  if (!comparison.equal) {
    summary.mismatches.push(row);
    failures.push(`${module} at ${viewport.width}px differs in ${comparison.mismatchedPixels} pixels.`);
  }
  return row;
}

const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of VIEWPORTS) {
    const main = await createPage(browser, MAIN_URL, viewport);
    const candidate = await createPage(browser, PR_URL, viewport);
    const pairs = [];
    const nonPaneCandidates = [];
    try {
      for (const module of PORTALS) {
        const [mainState, prState] = await Promise.all([
          openPortal(main.page, module),
          openPortal(candidate.page, module)
        ]);
        if (mainState.paneCount !== prState.paneCount) {
          failures.push(`${module} at ${viewport.width}px renders ${mainState.paneCount} pane controls in main and ${prState.paneCount} in PR-A.`);
        }
        const hasPanes = mainState.paneCount > 0;
        if (hasPanes) panePortals.add(module);
        else {
          nonPanePortals.add(module);
          nonPaneCandidates.push(module);
        }

        const mustCapture = hasPanes || module === "Board Members Registration";
        if (mustCapture) {
          if (module === "Board Members Registration" && hasPanes) {
            failures.push("Board Members Portal was expected to be a non-pane comparison portal but renders workspace pane controls.");
          }
          pairs.push(await capturePair(main.page, candidate.page, viewport, module, slug(module)));
        } else if (nonPaneCandidates.length <= 5) {
          // Select a common non-pane sample after each route is known, always including Board Members.
          pairs.push(await capturePair(main.page, candidate.page, viewport, module, slug(module)));
        }
      }
      const distinctNonPane = nonPaneCandidates.slice(0, 5);
      if (!distinctNonPane.includes("Board Members Registration")) {
        failures.push("Board Members Portal is not among the non-pane routes.");
      }
      if (distinctNonPane.length < 5) failures.push(`Only ${distinctNonPane.length} non-pane portals were found; at least five are required.`);
      summary.viewports.push({ width: viewport.width, paneCount: panePortals.size, nonPaneSample: distinctNonPane, captures: pairs.length });
    } finally {
      await main.context.close();
      await candidate.context.close();
    }
  }
  summary.panePortals = [...panePortals].sort();
  summary.nonPanePortals = [...nonPanePortals].sort();
  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, "parity-summary.json"), JSON.stringify({ summary, failures, blockedExternalRequests: [...new Set(blocked)] }, null, 2));
  if (failures.length) throw new Error("Visual parity failed:\n" + failures.join("\n"));
  if (summary.mismatches.length) throw new Error("Pixel differences were detected.");
} finally {
  await browser.close();
}
