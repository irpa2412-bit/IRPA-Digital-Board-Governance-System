import { test, expect } from "@playwright/test";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";
import { authorityRegistry } from "../../drive-gateway/src/authorityRegistry.mjs";

const fixtures = {
  two: {
    email: "irpa-browser-fixture-two-role@example.test",
    password: "FixtureOnly-Authority-2026!",
    authorityTitles: ["Executive Director", "Board Secretary"]
  },
  multi: {
    email: "irpa-browser-fixture-multi-role@example.test",
    password: "FixtureOnly-Authority-2026!",
    authorityTitles: ["Executive Director", "Board Secretary", "Administrator"]
  },
  single: {
    email: "irpa-browser-fixture-one-role@example.test",
    password: "FixtureOnly-Authority-2026!",
    authorityTitles: ["Executive Director"]
  },
  none: {
    email: "irpa-browser-fixture-no-role@example.test",
    password: "FixtureOnly-Authority-2026!",
    authorityTitles: []
  }
};

async function signIn(page, fixture) {
  const authorities = authorityRegistry.filter(authority => fixture.authorityTitles.includes(authority.title));
  const gatewayFixture = await mockAccessAuthoritySession(page, authorities);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator('.auth-card input[type="email"]').fill(fixture.email);
  await page.locator('.auth-card input[type="password"]').fill(fixture.password);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  return gatewayFixture;
}

async function openMeetingPortalFromMobileNavigation(page) {
  await page.locator(".mobile-global-nav").getByRole("button", { name: "Portals" }).click();
  const dialog = page.getByRole("dialog", { name: "Mobile navigation" });
  await expect(dialog.locator(".mobile-nav-sheet-header strong")).toHaveText("Portals");
  await dialog.getByRole("button", { name: /Meeting Portal/ }).click();
  await expect(page.locator(".topbar h2")).toContainText(/Meeting Portal|Meetings/, { timeout: 30000 });
}

test("ED and BS authority options expose their office descriptions through aria-describedby", async ({ page }) => {
  await signIn(page, fixtures.two);
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  const ed = gate.getByRole("radio", { name: /Executive Director/ });
  const bs = gate.getByRole("radio", { name: /Board Secretary/ });
  const edDescriptionId = await ed.getAttribute("aria-describedby");
  const bsDescriptionId = await bs.getAttribute("aria-describedby");
  expect(edDescriptionId).toBeTruthy();
  expect(bsDescriptionId).toBeTruthy();
  await expect(page.locator("#" + edDescriptionId)).toHaveText("Day-to-day supervisor and accounting officer of IRPA");
  await expect(page.locator("#" + bsDescriptionId)).toHaveText("Operational officer reporting to and receiving instructions from the Board");
});

test("Gateway-verified authority switching preserves the previous authority when verification fails", async ({ page }) => {
  const gatewayFixture = await signIn(page, fixtures.multi);
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  await gate.getByRole("radio", { name: /Executive Director/ }).click();
  await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(gate).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole("button", { name: "Switch access authority" })).toBeVisible();
  await expect(page.locator(".login-category-pill")).toHaveText("Executive Director");
  const original = await page.evaluate(() => ({
    authority: sessionStorage.getItem("irpaActiveAccessAuthority"),
    sessionId: sessionStorage.getItem("irpaAccessAuthoritySessionId")
  }));
  expect(original.authority).toBe("Executive Director");
  expect(original.sessionId).toBeTruthy();

  await page.getByRole("button", { name: "Switch access authority" }).click();
  const switchGate = page.locator(".authority-capacity-gate");
  await expect(switchGate.getByRole("heading", { name: "Switch Access Authority" })).toBeVisible();
  await switchGate.getByRole("radio", { name: /Board Secretary/ }).click();
  gatewayFixture.failNextSelection("Gateway temporarily unavailable");
  await switchGate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(switchGate.getByRole("alert")).toContainText("Gateway temporarily unavailable");
  const afterFailure = await page.evaluate(() => ({
    authority: sessionStorage.getItem("irpaActiveAccessAuthority"),
    sessionId: sessionStorage.getItem("irpaAccessAuthoritySessionId")
  }));
  expect(afterFailure).toEqual(original);
  await switchGate.getByRole("button", { name: "Cancel" }).click();
  await expect(switchGate).toHaveCount(0);
  await expect(page.locator(".login-category-pill")).toHaveText("Executive Director");

  await page.getByRole("button", { name: "Switch access authority" }).click();
  const retryGate = page.locator(".authority-capacity-gate");
  await retryGate.getByRole("radio", { name: /Board Secretary/ }).click();
  await retryGate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(retryGate).toHaveCount(0);
  await expect(page.locator(".login-category-pill")).toHaveText("Board Secretary");
  const afterSuccess = await page.evaluate(() => ({
    authority: sessionStorage.getItem("irpaActiveAccessAuthority"),
    sessionId: sessionStorage.getItem("irpaAccessAuthoritySessionId")
  }));
  expect(afterSuccess.authority).toBe("Board Secretary");
  expect(afterSuccess.sessionId).not.toBe(original.sessionId);
  expect(gatewayFixture.selections).toEqual(["Executive Director", "Board Secretary", "Board Secretary"]);
});

test("exact two-role account must choose one authority and can navigate on a phone viewport", async ({ page }) => {
  await signIn(page, fixtures.two);
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  await expect(gate.locator(".authority-capacity-option")).toHaveCount(2);
  await expect(gate.getByRole("radio", { name: /Board Secretary/ })).toBeVisible();
  await expect(gate.getByRole("radio", { name: /Executive Director/ })).toBeVisible();
  await gate.getByRole("radio", { name: /Board Secretary/ }).click();
  await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(gate).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 30000 });
  await openMeetingPortalFromMobileNavigation(page);
});

test("multi-role administrator identity must explicitly choose an authority and can navigate on a phone viewport", async ({ page }) => {
  await signIn(page, fixtures.multi);
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  await expect(gate.getByRole("heading", { name: "Select Your Access Authority" })).toBeVisible();
  await expect(gate.locator(".authority-capacity-option")).toHaveCount(3);
  await expect(gate.getByRole("radio", { name: /Board Secretary/ })).toBeVisible();
  await expect(gate.getByRole("radio", { name: /Executive Director/ })).toBeVisible();
  await expect(gate.getByRole("radio", { name: /Administrator/ })).toBeVisible();
  await expect(gate.locator('[role="radio"][aria-checked="true"]')).toHaveCount(0);

  const layout = await gate.evaluate(element => {
    const card = element.querySelector(".authority-capacity-card");
    const options = element.querySelector(".authority-capacity-options");
    const confirm = element.querySelector(".authority-capacity-confirm");
    return {
      viewportWidth: window.innerWidth,
      gateWidth: element.getBoundingClientRect().width,
      cardWidth: card.getBoundingClientRect().width,
      columns: getComputedStyle(options).gridTemplateColumns,
      confirmHeight: confirm.getBoundingClientRect().height
    };
  });
  expect(layout.viewportWidth).toBe(390);
  expect(layout.gateWidth).toBeLessThanOrEqual(390);
  expect(layout.cardWidth).toBeLessThanOrEqual(390);
  expect(layout.columns.trim().split(/\s+/)).toHaveLength(1);
  expect(layout.confirmHeight).toBeGreaterThanOrEqual(48);

  await gate.getByRole("radio", { name: /Board Secretary/ }).click();
  await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(gate).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 30000 });
  await openMeetingPortalFromMobileNavigation(page);
});

test("one-role account activates its sole registered authority only after Gateway verification", async ({ page }) => {
  const gatewayFixture = await signIn(page, fixtures.single);
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 45000 });
  await expect(page.locator(".login-category-pill")).toHaveText("Executive Director");
  const session = await page.evaluate(() => ({
    authority: sessionStorage.getItem("irpaActiveAccessAuthority"),
    sessionId: sessionStorage.getItem("irpaAccessAuthoritySessionId"),
    state: sessionStorage.getItem("irpaAccessAuthoritySelectionState")
  }));
  expect(session).toEqual({ authority: "Executive Director", sessionId: expect.any(String), state: "SERVER_VERIFIED" });
  expect(gatewayFixture.selections).toEqual(["Executive Director"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openMeetingPortalFromMobileNavigation(page);
});

test("no-role member receives Meeting Portal navigation without a fabricated authority gate on a phone viewport", async ({ page }) => {
  await signIn(page, fixtures.none);
  await expect(page.locator(".authority-capacity-gate")).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 45000 });
  await openMeetingPortalFromMobileNavigation(page);
});
