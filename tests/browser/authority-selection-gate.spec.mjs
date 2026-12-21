import { test, expect } from "@playwright/test";
fix/authenticated-browser-gateway-fixtures-20261219
import { mockAccessAuthoritySession, mockEmulatorGatewayIdentity } from "./helpers/mock-access-authority-session.mjs";

import { mockAccessAuthoritySession, mockLoginContext } from "./helpers/mock-access-authority-session.mjs";
main

const fixtures = {
  two: {
    email: "irpa-browser-fixture-two-role@example.test",
    password: "FixtureOnly-Authority-2026!"
  },
  multi: {
    email: "irpa-browser-fixture-multi-role@example.test",
    password: "FixtureOnly-Authority-2026!"
  },
  single: {
    email: "irpa-browser-fixture-one-role@example.test",
    password: "FixtureOnly-Authority-2026!"
  },
  none: {
    email: "irpa-browser-fixture-no-role@example.test",
    password: "FixtureOnly-Authority-2026!"
  }
};

async function signIn(page, fixture, { mockGateway = true } = {}) {
  if (mockGateway) await mockAccessAuthoritySession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator('.auth-card input[type="email"]').fill(fixture.email);
  await page.locator('.auth-card input[type="password"]').fill(fixture.password);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
}

async function openMeetingPortalFromMobileNavigation(page) {
  await page.locator(".mobile-global-nav").getByRole("button", { name: "Portals" }).click();
  const dialog = page.getByRole("dialog", { name: "Mobile navigation" });
  await expect(dialog.locator(".mobile-nav-sheet-header strong")).toHaveText("Portals");
  await dialog.getByRole("button", { name: /Meeting Portal/ }).click();
  await expect(page.locator(".topbar h2")).toContainText(/Meeting Portal|Meetings/, { timeout: 30000 });
}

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

test("one-role account must explicitly choose its sole registered authority on a phone viewport", async ({ page }) => {
  await signIn(page, fixtures.single);
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  await expect(gate.locator(".authority-capacity-option")).toHaveCount(1);
  await gate.getByRole("radio", { name: /Executive Director/ }).click();
  await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(gate).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 30000 });
  await openMeetingPortalFromMobileNavigation(page);
});

test("no-role member receives Meeting Portal navigation without a fabricated authority gate on a phone viewport", async ({ page }) => {
  await signIn(page, fixtures.none);
  await expect(page.locator(".authority-capacity-gate")).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 45000 });
  await openMeetingPortalFromMobileNavigation(page);
});


test("designated Primary Administrator bypasses stale authority declarations and enters as Administrator only", async ({ page }) => {
  await mockAccessAuthoritySession(page);
  await page.route("**/api/auth/bootstrap-primary-administrator", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true, fixtureOnly: true })
  }));
  await page.route("**/api/auth/login-context", async route => {
    const headers = route.request().headers();
    const token = String(headers.authorization || "").replace(/^Bearer\s+/i, "");
    const claims = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8"));
    const uid = String(claims.user_id || claims.sub || "").trim();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        uid,
        email: "irpa2412@gmail.com",
        roles: ["Authenticated User", "IT Specialist"],
        authorities: [{
          id: "STALE-IRPA-AUTH-IT",
          authorityId: "STALE-IRPA-AUTH-IT",
          role: "IT Specialist",
          pathway: "Stale fixture metadata only",
          active: true
        }],
        administrator: null,
        member: null,
        employee: null,
        auditor: null,
        identityResolution: "STALE_AUTHORITY_FIXTURE"
      })
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator('.auth-card input[type="email"]').fill("irpa2412@gmail.com");
  await page.locator('.auth-card input[type="password"]').fill("FixtureOnly-Designated-Primary-Admin-2026!");
  await page.getByRole("button", { name: "Sign In Securely" }).click();

  await expect(page.locator(".app-shell")).toBeVisible({ timeout: 45000 });
  await expect(page.locator(".authority-capacity-gate")).toHaveCount(0);
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 30000 });
  await expect(page.locator(".topbar-access-category .login-category-pill")).toHaveText("ADMINISTRATOR");
});

test("authority selection refreshes a rejected Firebase ID token once before opening the selected pathway", async ({ page }) => {
  let postAttempts = 0;
  let session = null;
  await page.route("**/api/auth/access-authority-session", async route => {
    const request = route.request();
    const headers = request.headers();
    if (!String(headers.authorization || "").startsWith("Bearer ")) {
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "Authentication is required.", reasonCode: "AUTHENTICATION_REQUIRED" })
      });
    }
    if (request.method() === "POST") {
      postAttempts += 1;
      if (postAttempts === 1) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "Authentication is required.", reasonCode: "AUTHENTICATION_REQUIRED" })
        });
      }
      const authorityRole = String(request.postDataJSON()?.authorityRole || "").trim();
      const sessionId = "fixture-refreshed-session-" + authorityRole.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const token = String(headers.authorization || "").replace(/^Bearer\s+/i, "");
      const claims = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8"));
      const uid = String(claims.user_id || claims.sub || "").trim();
      if (!uid) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "Authenticated Firebase UID is missing.", reasonCode: "AUTHENTICATION_REQUIRED" })
        });
      }
      session = {
        uid,
        sessionId,
        authorityRole,
        revision: "fixture-refreshed-revision",
        selectedAt: "2026-12-16T00:00:00.000Z",
        expiresAt: "2026-12-16T23:59:59.000Z"
      };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, sessionId, session })
      });
    }
    return route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "Select your access authority first.", reasonCode: "ACCESS_AUTHORITY_REQUIRED" })
    });
  });

 fix/authenticated-browser-gateway-fixtures-20261219
  await mockEmulatorGatewayIdentity(page);

  await mockLoginContext(page);
 main
  await signIn(page, fixtures.single, { mockGateway: false });
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  await gate.getByRole("radio", { name: /Executive Director/ }).click();
  await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(gate).toHaveCount(0);
  expect(postAttempts).toBe(2);
  expect(session?.authorityRole).toBe("Executive Director");
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 30000 });
});
