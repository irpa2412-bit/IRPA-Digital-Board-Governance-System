import { test, expect } from "@playwright/test";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";
import { expandAllWorkspacePanes } from "./helpers/expand-workspace-panes.mjs";

const fixture = {
  email: "irpa-browser-fixture-multi-role@example.test",
  password: "FixtureOnly-Authority-2026!"
};

test.setTimeout(90000);

test.beforeEach(async ({ page }) => {
  await page.route("https://api.open-meteo.com/v1/forecast**", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      current: {
        temperature_2m: 27,
        relative_humidity_2m: 62,
        apparent_temperature: 30,
        weather_code: 61,
        wind_speed_10m: 9
      },
      daily: {
        time: ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"],
        weather_code: [61, 61, 61, 61],
        temperature_2m_max: [28, 29, 30, 29],
        temperature_2m_min: [20, 20, 21, 20],
        precipitation_probability_max: [95, 93, 36, 40]
      }
    })
  }));
  page.on("request", request => {
    const url = new URL(request.url());
    const path = url.pathname.replace("/__irpa_gateway", "");
    if (!path.startsWith("/api/admin-profile/")) return;
    const headers = request.headers();
    console.log("[ADMIN-PROFILE REQUEST]", request.method(), request.url(),
      "Authorization:", Boolean(headers.authorization));
  });
  page.on("response", async response => {
    const url = new URL(response.url());
    const path = url.pathname.replace("/__irpa_gateway", "");
    if (!path.startsWith("/api/admin-profile/")) return;
    const request = response.request();
    const headers = request.headers();
    let body = "";
    try { body = (await response.text()).slice(0, 300); } catch { body = "[non-text or unreadable body]"; }
    console.log("[ADMIN-PROFILE RESPONSE]", request.method(), response.url(),
      "Authorization:", Boolean(headers.authorization), "status:", response.status(), "body:", body);
  });
  page.on("console", message => {
    if (message.type() === "error") console.log("[BROWSER CONSOLE ERROR]", message.text());
  });
  page.on("pageerror", error => console.log("[BROWSER PAGEERROR]", error.stack || error.message));
});

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  try {
    const stamp = page.locator(".panel").filter({
      has: page.getByRole("heading", { name: "Executive Director electronic stamp", exact: true })
    }).first();
    console.log("[STAMP SECTION ON FAILURE]", (await stamp.innerText({ timeout: 2000 })).slice(0, 2000));
  } catch (error) {
    console.log("[STAMP SECTION ON FAILURE] unavailable:", error.message);
  }
});

const stampPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR4nGMU0Qj4z4AEmBjQAGEBAGTwAZPtEhoWAAAAAElFTkSuQmCC",
  "base64"
);

async function signInAsExecutiveDirector(page) {
  await mockAccessAuthoritySession(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.locator('.auth-card input[type="email"]').fill(fixture.email);
  await page.locator('.auth-card input[type="password"]').fill(fixture.password);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  const authority = page.locator(".authority-capacity-gate");
  // Firebase sign-in resolves before the multi-role authority dialog is mounted.
  await expect(authority).toBeVisible({ timeout: 45000 });
  await authority.getByRole("radio", { name: /Executive Director/ }).click();
  await authority.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(authority).toHaveCount(0);
  // Authority selection deliberately opens the Dashboard; follow the real portal navigation.
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible({ timeout: 45000 });
  await page.getByRole("button", { name: "Administrative Profiles & Archives", exact: true }).click();
  // The portal contains several headings with the module name; the stamp panel is the unique readiness target.
  await expect(page.getByRole("heading", { name: "Executive Director electronic stamp", exact: true })).toBeVisible({ timeout: 45000 });
  // Resolve the portal's required environment modal before any stamp or directory interaction.
  await confirmPersonnelTrialGate(page);
  await expandAllWorkspacePanes(page);
}

async function confirmPersonnelTrialGate(page) {
  // The gate's stable contract is its data attribute, not its accessible-name computation.
  // A fresh isolated browser session intentionally opens it before stamp and directory actions.
  const gate = page.locator("[data-irpa-field-gate]");
  if (await gate.count() === 0) return;
  await expect(gate).toBeVisible();
  await gate.locator('input[name="irpa-data-type"][value="personnel"]').check();
  await gate.locator('input[name="irpa-data-environment"][value="TRIAL"]').check();
  await gate.getByRole("button", { name: "Confirm environment and continue" }).click();
  await expect(gate).toHaveCount(0);
}

async function selectStampFile(page) {
  const input = page.locator('input[type="file"][accept*="image/png"]');
  const chooserPromise = page.waitForEvent("filechooser");
  await input.click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "fixture-ed-stamp.png",
    mimeType: "image/png",
    buffer: stampPng
  });
  await expect(page.getByRole("status")).toContainText("Ready to upload: fixture-ed-stamp.png");
}

test("MOCKED UI STATE ONLY: ED stamp upload progress and preview state", async ({ page }) => {
  let stored = false;
  let inkCalls = 0;
  const calls = [];
  await page.route("**/api/admin-profile/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/__irpa_gateway", "");
    calls.push({ method: request.method(), path, headers: request.headers() });
    if (url.pathname.endsWith("/stamp-image") && request.method() === "GET") {
      if (!stored) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "No stored stamp image." }) });
      return route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: { "x-irpa-stamp-enabled": "true", "access-control-expose-headers": "x-irpa-stamp-enabled" },
        body: stampPng
      });
    }
    if (path.endsWith("/set-stamp-ink") && request.method() === "POST") {
      inkCalls += 1;
      expect(request.headers().authorization).toBeTruthy();
      expect(request.headers()["content-type"]).toContain("image/png");
      expect((await request.postDataBuffer())?.length).toBeGreaterThan(0);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    if (path.endsWith("/upload-stamp-image") && request.method() === "POST") {
      expect(request.headers().authorization).toBeTruthy();
      expect(request.headers()["content-type"]).toContain("image/png");
      expect((await request.postDataBuffer())?.length).toBeGreaterThan(0);
      await new Promise(resolve => setTimeout(resolve, 500));
      stored = true;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, enabled: true }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Unexpected stamp route." }) });
  });

  await signInAsExecutiveDirector(page);
  await selectStampFile(page);
  const upload = page.getByRole("button", { name: "Upload / Replace" });
  await upload.click();
  // Upload is the first data-entry action in this sub-portal; confirm its gate
  // after the click so the gate can replay the pending upload action.
  await confirmPersonnelTrialGate(page);
  await expect(page.getByText("Uploading stamp image…", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Uploading…" })).toBeVisible();
  await expect(page.getByText("Stamp image uploaded, stored and enabled. Preview refreshed.", { exact: true })).toBeVisible({ timeout: 15000 });
  const statusField = page.getByText("Stored stamp status", { exact: true }).locator("..");
  await expect(statusField).toContainText("Enabled");
  await expect(page.getByAltText("Stored Executive Director stamp")).toBeVisible();
  expect(calls.map(call => call.method + " " + call.path)).toContain("POST /api/admin-profile/upload-stamp-image");
  expect(calls.map(call => call.method + " " + call.path)).toContain("GET /api/admin-profile/stamp-image");
  expect(inkCalls).toBe(1);
});

test("MOCKED UI STATE ONLY: ED stamp upload displays a refusal message", async ({ page }) => {
  let postCalls = 0;
  await page.route("**/api/admin-profile/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/stamp-image") && request.method() === "GET") {
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "No stored stamp image." }) });
    }
    if (url.pathname.endsWith("/upload-stamp-image") && request.method() === "POST") {
      postCalls += 1;
      expect(request.headers().authorization).toBeTruthy();
      return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "Fixture upload refused by Gateway." }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });

  await signInAsExecutiveDirector(page);
  await selectStampFile(page);
  await page.getByRole("button", { name: "Upload / Replace" }).click();
  // Confirm and replay the gated first upload action before asserting its response.
  await confirmPersonnelTrialGate(page);
  await expect(page.getByText("Stamp image request failed (HTTP 403).", { exact: true })).toBeVisible({ timeout: 15000 });
  expect(postCalls).toBe(1);
});

test("administrative directory loads searchable Employee HR and Board-member inboxes without a Firestore query error", async ({ page }) => {
  // The new inbox UI uses one category selector plus a searchable, paginated profile list.
  // Keep the ED stamp image request isolated from the directory query under test.
  await page.route("**/api/admin-profile/stamp-image", route => route.fulfill({
    status: 404,
    contentType: "application/json",
    body: JSON.stringify({ error: "No stored stamp image." })
  }));
  await signInAsExecutiveDirector(page);
  const directory = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Administrative record directory" }) });
  await expect(directory.getByText("Invalid query. You cannot use more than one '!=' filter.", { exact: false })).toHaveCount(0);
  const category = directory.locator("select").first();
  const search = directory.getByPlaceholder("Name, number, designation or email");
  await expect(category).toHaveValue("EMPLOYEE");
  await expect(directory.locator("select")).toHaveCount(1);
  await search.fill("IRPA Startup Staff Fixture");
  await expect(directory.getByText(/IRPA Startup Staff Fixture/)).toHaveCount(1);
  await expect(page.locator('[role="alert"]').filter({ hasText: /Invalid query|Missing or insufficient permissions/i })).toHaveCount(0);
  await category.selectOption("BOARD_MEMBER");
  await search.fill("IRPA Startup Board Member Fixture");
  await expect(directory.getByText(/IRPA Startup Board Member Fixture/)).toHaveCount(1);
  await expect(page.locator('[role="alert"]').filter({ hasText: /Invalid query|Missing or insufficient permissions/i })).toHaveCount(0);
});
