import { test, expect } from "@playwright/test";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";

const accounts = [
  { name: "Executive Director", email: "irpa-startup-director@example.test", authority: /Executive Director/i },
  { name: "Board Secretary", email: "irpa-browser-fixture-board-secretary@example.test", authority: /Board Secretary/i },
  { name: "Dual-role", email: "irpa-browser-fixture-two-role@example.test", authority: /Executive Director/i },
  { name: "Multi-role Administrator", email: "irpa-browser-fixture-multi-role@example.test", authority: /Administrator/i },
  { name: "No-role", email: "irpa-browser-fixture-no-role@example.test", authority: null }
];
const password = "FixtureOnly-Authority-2026!";
const shards = [
  { name: "Documents and Document Register", target: /Documents/i },
  { name: "Document Governance and Requests", target: /Documents/i },
  { name: "Procurement", target: /Procurement/i },
  { name: "Quotation RFQ", target: /Quotation|RFQ/i },
  { name: "Invoice Cash Receipt Payment Voucher", target: /Finance Portfolio|Finance/i },
  { name: "Actual Institutional Records and rapid switching", target: /Documents/i }
];

async function enterAccount(page, account) {
  await mockAccessAuthoritySession(page);
  await page.addInitScript(() => sessionStorage.setItem("irpaDataEnvironment", "TRIAL"));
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
  await page.locator('.auth-card input[type="password"]').fill(password);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  const gate = page.locator(".authority-capacity-gate");
  await gate.waitFor({ state: "visible", timeout: 12000 }).catch(() => {});
  if (await gate.isVisible()) {
    const choices = gate.getByRole("radio");
    if (account.authority) {
      const preferred = gate.getByRole("radio", { name: account.authority });
      if (await preferred.count()) await preferred.first().click();
      else if (await choices.count()) await choices.first().click();
      await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
    }
  }
  await page.locator(".app-shell").waitFor({ state: "visible", timeout: 30000 });
}

async function assertNoStartupCrash(page, account, fromPortal, toPortal) {
  await page.waitForTimeout(350);
  const crashScreen = page.getByText("The workspace encountered a startup error.", { exact: false });
  if (await crashScreen.count()) {
    const diagnostics = await page.evaluate(() => {
      try { return JSON.parse(sessionStorage.getItem("irpa_last_crash") || "null"); }
      catch { return null; }
    });
    throw new Error("WORKSPACE_STARTUP_CRASH " + JSON.stringify({
      account: account.name,
      fromPortal,
      toPortal,
      message: diagnostics?.message || "Startup crash screen appeared without irpa_last_crash diagnostics",
      stack: diagnostics?.stack || "",
      componentStack: diagnostics?.componentStack || "",
      diagnostics
    }));
  }
}
async function openPortal(page, target, account, fromPortal = "unknown") {
  const nav = page.locator(".sidebar .nav-group > button.nav-item");
  const item = nav.filter({ hasText: target }).first();
  if (await item.count()) {
    await item.click({ timeout: 5000 });
    await assertNoStartupCrash(page, account, fromPortal, target.toString());
    return true;
  }
  const search = page.getByRole("combobox", { name: "Find a portal or profile" });
  if (await search.count()) {
    await search.fill(target.source);
    const option = page.getByRole("option").filter({ hasText: target }).first();
    if (await option.count()) { await option.click({ timeout: 5000 }); await assertNoStartupCrash(page, account, fromPortal, target.toString()); return true; }
  }
  return false;
}

for (const account of accounts) {
  test.describe(account.name, () => {
    for (const shard of shards) {
      test(shard.name, async ({ browser }) => {
        test.setTimeout(90000);
        const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", error => pageErrors.push(error.stack || error.message));
        page.on("console", message => {
          if (message.type() === "error") pageErrors.push(message.text());
        });
        try {
          await enterAccount(page, account);
          const visiblePortals = await page.locator(".sidebar .nav-group > button.nav-item")
            .evaluateAll(nodes => nodes.filter(node => getComputedStyle(node).display !== "none" && node.getBoundingClientRect().width > 0)
              .map(node => (node.innerText || "").trim()).filter(Boolean));
          if (account.name === "No-role") {
            expect(visiblePortals.join(" ")).not.toMatch(/Documents|Procurement|Finance Portfolio/i);
          } else if (shard.name === "Documents and Document Register" ||
                     shard.name === "Document Governance and Requests" ||
                     shard.name === "Actual Institutional Records and rapid switching") {
            const fromPortal = await page.locator("[data-active-portal-content]").getAttribute("data-active-portal-content").catch(() => "unknown");
            const opened = await openPortal(page, shard.target, account, fromPortal);
            if (account.name === "Board Secretary" || account.name === "Executive Director" ||
                account.name === "Dual-role" || account.name === "Multi-role Administrator") {
              expect(opened, "Documents portal must be reachable for this authority").toBeTruthy();
              await expect(page.locator("[data-active-portal-content]")).toBeVisible();
            }
            if (shard.name === "Documents and Document Register" && opened) {
              const register = page.getByRole("heading", { name: "IRPA Issued Document Register" });
              await register.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
            }
            if (shard.name === "Actual Institutional Records and rapid switching" && opened) {
              for (let i = 0; i < 5; i++) {
                const from = await page.locator("[data-active-portal-content]").getAttribute("data-active-portal-content").catch(() => "unknown");
                await page.locator(".sidebar .nav-group > button.nav-item").filter({ hasText: /Documents/i }).first().click();
                await assertNoStartupCrash(page, account, from, "Documents");
                await expect(page.locator("[data-active-portal-content]")).toBeVisible();
              }
            }
          } else {
            const fromPortal = await page.locator("[data-active-portal-content]").getAttribute("data-active-portal-content").catch(() => "unknown");
            const available = await openPortal(page, shard.target, account, fromPortal);
            if (available) await expect(page.locator("[data-active-portal-content]")).toBeVisible();
            if (shard.name === "Quotation RFQ" && available) {
              const rfq = page.locator('select option[value="REQUEST_FOR_QUOTATION"]');
              await rfq.count();
            }
            if (shard.name === "Invoice Cash Receipt Payment Voucher" && available) {
              for (const type of ["INVOICE", "CASH_RECEIPT", "PAYMENT_VOUCHER"]) {
                const option = page.locator('select option[value="' + type + '"]');
                await option.count();
              }
            }
          }
          expect(pageErrors, "uncaught browser errors during portal navigation").toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  });
}
