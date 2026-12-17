import { test, expect } from "@playwright/test";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";

const accounts = [
  { name: "Executive Director", email: "irpa-startup-director@example.test", authority: /Executive Director/i, password: "FixtureOnly-Authority-2026!" },
  { name: "Board Secretary", email: "irpa-browser-fixture-board-secretary@example.test", authority: /Board Secretary/i, password: "FixtureOnly-Authority-2026!" },
  { name: "Dual-role", email: "irpa-browser-fixture-two-role@example.test", authority: /Executive Director/i, password: "FixtureOnly-Authority-2026!" },
  { name: "Multi-role Administrator", email: "irpa-browser-fixture-multi-role@example.test", authority: /Administrator/i, password: "FixtureOnly-Authority-2026!" },
  { name: "No-role", email: "irpa-browser-fixture-no-role@example.test", authority: null, password: "FixtureOnly-Authority-2026!" }
];
const shards = [
  { name: "Documents and Document Register", target: /Documents/i, expected: ["IRPA Issued Document Register"] },
  { name: "Document Governance and Requests", target: /Documents/i, expected: ["Issue an IRPA Document"] },
  { name: "Procurement", target: /Procurement/i, expected: ["Procurement"] },
  { name: "Quotation RFQ", target: /Documents/i, expected: ["Issue an IRPA Document"] },
  { name: "Invoice Cash Receipt Payment Voucher", target: /Finance Portfolio|Finance/i, expected: ["Issue an IRPA Document"] },
  { name: "Actual Institutional Records and rapid switching", target: /Documents/i, expected: ["IRPA Issued Document Register"] }
];

async function enterAccount(page, account) {
  await mockAccessAuthoritySession(page);
  await page.addInitScript(() => sessionStorage.setItem("irpaDataEnvironment", "TRIAL"));
  // The dashboard weather panel is unrelated to portal switching. Keep the matrix
  // deterministic and avoid exhausting the public forecast service across 30 cases.
  await page.route("https://api.open-meteo.com/v1/forecast**", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      current: { temperature_2m: 24, relative_humidity_2m: 55, apparent_temperature: 25, weather_code: 1, wind_speed_10m: 8 },
      daily: {
        time: ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"],
        weather_code: [1, 2, 1, 3],
        temperature_2m_max: [29, 28, 30, 27],
        temperature_2m_min: [18, 19, 18, 17],
        precipitation_probability_max: [5, 10, 0, 20]
      }
    })
  }));
  await page.route("**/health", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ok: true, documentIssuanceModuleEnabled: true, documentGovernanceEnforced: false })
  }));
  await page.route("**/api/document-governance/**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, tasks: [] })
  }));
  await page.route("**/api/document-lifecycle/**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, documents: [], tasks: [], summary: {} })
  }));
  await page.route("**/api/system/actual-data-access", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, enabled: false })
  }));
  await page.goto("/");
  await page.locator('.auth-card input[type="email"]').fill(account.email);
  await page.locator('.auth-card input[type="password"]').fill(account.password);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  await page.waitForFunction(() =>
    Boolean(document.querySelector(".app-shell") || document.querySelector(".authority-capacity-gate")),
  null, { timeout: 30000 });
  const gate = page.locator(".authority-capacity-gate");
  if (await gate.isVisible()) {
    const choices = gate.getByRole("radio");
    if (account.authority) {
      const preferred = gate.getByRole("radio", { name: account.authority });
      if (await preferred.count()) await preferred.first().click();
      else {
        expect(await choices.count(), account.name + " must have a selectable authority").toBeGreaterThan(0);
        await choices.first().click();
      }
      await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
    }
  }
  await page.locator(".app-shell").waitFor({ state: "visible", timeout: 30000 });
}

async function activePortal(page) {
  const outlet = page.locator("[data-active-portal-content]").first();
  await expect(outlet, "active portal outlet must be mounted").toBeVisible();
  return outlet.getAttribute("data-active-portal-content");
}

async function assertNoStartupCrash(page, account, fromPortal, toPortal) {
  const crashScreen = page.getByText("The workspace encountered a startup error.", { exact: false });
  if (await crashScreen.count()) {
    const diagnostics = await page.evaluate(() => {
      const value = sessionStorage.getItem("irpa_last_crash");
      return value ? JSON.parse(value) : null;
    });
    throw new Error("WORKSPACE_STARTUP_CRASH " + JSON.stringify({
      account: account.name,
      fromPortal,
      toPortal,
      message: diagnostics?.message || "Startup fallback appeared without captured diagnostics",
      stack: diagnostics?.stack || "",
      componentStack: diagnostics?.componentStack || "",
      activePortalId: diagnostics?.activePortalId || "unknown",
      accountRole: diagnostics?.accountRole || account.name,
      buildStamp: diagnostics?.buildStamp || "unavailable",
      diagnostics
    }));
  }
  const portalFailure = page.getByRole("heading", { name: "Portal temporarily unavailable" });
  if (await portalFailure.count()) {
    const details = await page.locator(".panel details pre").textContent();
    throw new Error("IRPA_PORTAL_OUTLET_CRASH " + JSON.stringify({
      account: account.name, fromPortal, toPortal, details
    }));
  }
}

async function confirmTrialEnvironment(page, dataCategory) {
  const gate = page.getByRole("dialog", { name: /Confirm this portal’s data environment/i });
  if (await gate.count()) {
    await gate.getByRole("radio", { name: new RegExp(dataCategory, "i") }).check();
    await gate.getByRole("radio", { name: /Trial data — testing and demonstrations/i }).check();
    await gate.getByRole("button", { name: "Confirm environment and continue" }).click();
    await expect(gate).toHaveCount(0);
  }
}

async function openPortal(page, target, account, fromPortal) {
  const nav = page.locator(".sidebar .nav-group > button.nav-item");
  const item = nav.filter({ hasText: target }).first();
  if (await item.count()) {
    await item.click({ timeout: 10000 });
    if (/Documents/i.test(target.source)) {
      await confirmTrialEnvironment(page, "Documents, correspondence and files");
    }
    await assertNoStartupCrash(page, account, fromPortal, target.toString());
    return true;
  }
  const search = page.getByRole("combobox", { name: "Find a portal or profile" });
  if (await search.count()) {
    await search.fill(target.source);
    const option = page.getByRole("option").filter({ hasText: target }).first();
    if (await option.count()) {
      await option.click({ timeout: 10000 });
      if (/Documents/i.test(target.source)) {
        await confirmTrialEnvironment(page, "Documents, correspondence and files");
      }
      await assertNoStartupCrash(page, account, fromPortal, target.toString());
      return true;
    }
  }
  return false;
}

for (const account of accounts) {
  test.describe(account.name, () => {
    for (const shard of shards) {
      test(shard.name, async ({ page }) => {
        test.setTimeout(60000);
        const pageErrors = [];
        const networkResponses = [];
        page.on("pageerror", error => pageErrors.push(error.stack || error.message));
        page.on("console", message => {
          if (message.type() === "error") pageErrors.push(message.text());
        });
        page.on("response", response => {
          const status = response.status();
          if (status >= 400) {
            networkResponses.push({ url: response.url(), status, statusText: response.statusText() });
          }
        });

        await enterAccount(page, account);
        const visiblePortals = await page.locator(".sidebar .nav-group > button.nav-item")
          .evaluateAll(nodes => nodes.filter(node =>
            getComputedStyle(node).display !== "none" && node.getBoundingClientRect().width > 0
          ).map(node => (node.innerText || "").replace(/[›⌄]+/g, "").trim()).filter(Boolean));

        if (account.name === "No-role") {
          expect(visiblePortals.join(" ")).not.toMatch(/Documents|Procurement|Finance Portfolio/i);
        } else {
          const fromPortal = await activePortal(page);
          const opened = await openPortal(page, shard.target, account, fromPortal);
          if (["Executive Director", "Board Secretary", "Dual-role", "Multi-role Administrator"].includes(account.name) &&
              ["Documents and Document Register", "Document Governance and Requests", "Actual Institutional Records and rapid switching"].includes(shard.name)) {
            expect(opened, account.name + " must be able to open the Documents portal").toBeTruthy();
          }
          if (opened) {
            await expect(page.locator("[data-active-portal-content]").first()).toBeVisible();
            const isExecutiveDirectorAuthority = account.name === "Executive Director" || account.name === "Dual-role";
            const isBoardSecretary = account.name === "Board Secretary";
            if ((shard.name === "Documents and Document Register" || shard.name === "Actual Institutional Records and rapid switching") &&
                (isExecutiveDirectorAuthority || isBoardSecretary)) {
              await expect(page.getByRole("heading", { name: "IRPA Issued Document Register" })).toBeVisible();
            }
            if (shard.name === "Document Governance and Requests" || shard.name === "Quotation RFQ" ||
                shard.name === "Invoice Cash Receipt Payment Voucher") {
              const issueHeading = page.getByRole("heading", { name: "Issue an IRPA Document" });
              if (shard.name === "Invoice Cash Receipt Payment Voucher" && !isExecutiveDirectorAuthority) {
                if (await issueHeading.count()) {
                  const restrictedSelect = page.locator("form select").first();
                  const restrictedOptions = await restrictedSelect.locator("option").evaluateAll(nodes => nodes.map(node => node.value));
                  expect(restrictedOptions).not.toEqual(expect.arrayContaining(["INVOICE", "CASH_RECEIPT"]));
                }
              } else {
                await expect(issueHeading).toBeVisible();
                const select = page.locator("form select").first();
                await expect(select).toBeVisible();
                const options = await select.locator("option").evaluateAll(nodes => nodes.map(node => node.value));
                expect(options).not.toContain("DOCUMENT_REGISTER");
                if (shard.name === "Quotation RFQ") expect(options).toContain("REQUEST_FOR_QUOTATION");
                if (shard.name === "Invoice Cash Receipt Payment Voucher") {
                  expect(options).toEqual(expect.arrayContaining(["INVOICE", "CASH_RECEIPT"]));
                  expect(options).not.toContain("PAYMENT_VOUCHER");
                }
              }
            }
            if (shard.name === "Actual Institutional Records and rapid switching") {
              const retrieval = page.locator(".document-retrieval-access-point");
              await retrieval.getByRole("button", { name: "Retrieve Archived Documents" }).click();
              await expect(retrieval.getByText("Environment: Trial / Test")).toBeVisible();
              await expect(retrieval.getByText(/No records match this selection|authorized archive record/)).toBeVisible();
              for (let i = 0; i < 5; i++) {
                const from = await activePortal(page);
                const procurement = await openPortal(page, /Procurement/i, account, from);
                if (isExecutiveDirectorAuthority) expect(procurement, "Procurement must remain reachable during rapid switching").toBeTruthy();
                const backFrom = await activePortal(page);
                const documents = await openPortal(page, /Documents/i, account, backFrom);
                expect(documents, "Documents must remain reachable during rapid switching").toBeTruthy();
                await expect(page.locator("[data-active-portal-content]").first()).toBeVisible();
              }
            }
          }
        }
        console.log("IRPA_PORTAL_NETWORK_RESPONSES " + JSON.stringify(networkResponses));
        expect(networkResponses.filter(item => item.status === 401 || item.status >= 500),
          "unauthorized or server-error responses during portal navigation").toEqual([]);
        expect(pageErrors, "uncaught browser runtime and console errors during portal navigation").toEqual([]);
      });
    }
  });
}
