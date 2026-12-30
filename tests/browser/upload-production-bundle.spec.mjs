import { test, expect } from "@playwright/test";

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { mockLoginContext } from "./helpers/mock-access-authority-session.mjs";

async function expandUploadWorkspace(page) {
  const uploadPanel = page.locator(".controlled-document-upload-panel");
  const pane = uploadPanel.locator("xpath=ancestor-or-self::*[@data-irpa-pane-enhanced='true'][1]");
  const toggle = pane.locator(".irpa-workspace-pane-collapse-bar > [data-irpa-pane-collapse-toggle]");
  if (await toggle.count()) {
    await expect(toggle).toBeVisible();
    if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
}

const fixtureEmail = "irpa-browser-fixture-admin@example.test";
const fixturePassword = "FixtureOnly-Password-2026!";

test("production minified bundle completes authenticated Create Drive file with a mocked Gateway", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pageErrors = [];
  const gatewayCalls = [];
  const userAuthorizationHeaders = [];
  const consoleErrors = [];
  const failedRequests = [];
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("requestfailed", request => failedRequests.push({ url: request.url(), method: request.method(), failure: request.failure()?.errorText || "unknown" }));
  page.on("pageerror", error => {
    const captured = { name: error.name, message: error.message, stack: error.stack || "" };
    pageErrors.push(captured);
    console.error("UPLOAD_PAGEERROR", JSON.stringify(captured));
  });

  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    const isLocalApplicationRequest = ["localhost", "127.0.0.1"].includes(url.hostname)
      && !url.pathname.startsWith("/__irpa_gateway/");
    // The preview server proxies /__irpa_gateway to the production Worker.
    // Never continue those requests: mock the Gateway routes below and abort
    // any unrecognised Gateway path at the final fallback.
    if (isLocalApplicationRequest) return route.continue();

    const gatewayPath = url.pathname.replace(/^\/__irpa_gateway/, "");
    const mockedGatewayPaths = new Set([
      "/api/documents/next-reference",
      "/api/upload-controlled-document",
      "/api/upload-controlled-document/register"
    ]);
    // Intercept same-origin Gateway proxy calls before allowing local Vite assets
    // through. Continuing every localhost request first bypasses the mocked API.
    if (!mockedGatewayPaths.has(gatewayPath)) {
      return route.abort();
    }
    if (gatewayPath === "/api/documents/next-reference") {
      gatewayCalls.push({ path: gatewayPath, body: route.request().postDataJSON() });
      const authorization = route.request().headers()["authorization"] || "";
      expect(authorization).toMatch(/^Bearer\s+/);
      userAuthorizationHeaders.push(authorization);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, reference: "IRPA-DIAG-2026-000001" })
      });
    }
    if (gatewayPath === "/api/upload-controlled-document") {
      const body = route.request().postDataJSON();
      gatewayCalls.push({ path: gatewayPath, body });
      const authorization = route.request().headers()["authorization"] || "";
      expect(authorization).toMatch(/^Bearer\s+/);
      userAuthorizationHeaders.push(authorization);
      expect(body.base64).toBeTruthy();
      expect(body.fileName).toBe("irpa-upload-runtime-fixture.pdf");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          categoryArchive: {
            folderId: "fixture-category-folder",
            archiveUidLink: "https://drive.google.com/drive/folders/fixture-category-folder",
            archivePath: body.destinationKey,
            file: {
              fileId: "fixture-drive-file-id",
              name: body.fileName,
              webViewLink: "https://drive.google.com/file/d/fixture-drive-file-id/view"
            }
          },
          governanceArchive: {
            folderId: "fixture-governance-folder",
            archiveUidLink: "https://drive.google.com/drive/folders/fixture-governance-folder",
            archivePath: body.destinationKey,
            file: { fileId: "fixture-drive-file-id", name: body.fileName }
          }
        })
      });
    }
    if (gatewayPath === "/api/upload-controlled-document/register") {
      const body = route.request().postDataJSON();
      gatewayCalls.push({ path: gatewayPath, body });
      const authorization = route.request().headers()["authorization"] || "";
      expect(authorization).toMatch(/^Bearer\s+/);
      userAuthorizationHeaders.push(authorization);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, documentId: body.documentId, recordOrigin: "TRIAL" })
      });
    }
    return route.abort();
  });

  // This test exercises the current controlled-upload UI. Keep the fixture in
  // TRIAL so the browser test can never write to live institutional records.
  await page.addInitScript(() => {
    globalThis.sessionStorage.setItem("irpaDataEnvironment", "TRIAL");
    globalThis.sessionStorage.setItem("irpaDataEnvironmentTarget", "Authorization & Approvals");
    globalThis.sessionStorage.setItem("irpaActualDataAccessVerified", "false");
  });
  await mockLoginContext(page);
  await page.goto("/?adminModule=Authorization%20%26%20Approvals");
  await page.locator('.auth-card input[type="email"]').fill(fixtureEmail);
  await page.locator('.auth-card input[type="password"]').fill(fixturePassword);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  await expect(page.locator(".topbar h2")).toContainText("Authorization", { timeout: 45000 });
  await expandUploadWorkspace(page);
  await expect(page.getByText("CONTROLLED DOCUMENT UPLOAD")).toBeVisible({ timeout: 30000 });
  await page.getByPlaceholder("Enter document title").fill("Upload Runtime Browser Fixture");
  await page.getByLabel("Document Type").selectOption("Governance");
  await page.getByLabel("Select document file").setInputFiles({
    name: "irpa-upload-runtime-fixture.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\n")
  });
  // Dispatch the initial click as an event rather than a pointer action: the shared
  // capture-phase gate intentionally prevents it, opens its modal, and replays it
  // after the user confirms the portal's data environment.
  await page.locator(".controlled-document-upload-panel").getByRole("button", { name: "Upload Supporting Document", exact: true }).dispatchEvent("click");

  // Complete the real TRIAL confirmation; this does not grant ACTUAL-data access.
  const fieldGate = page.locator("[data-irpa-field-gate]");
  await expect(fieldGate).toBeVisible({ timeout: 15000 });
  await fieldGate.getByRole("radio", { name: /Documents, correspondence and files/ }).check();
  await fieldGate.getByRole("radio", { name: /Trial data — testing and demonstrations/ }).check();
  await fieldGate.getByRole("button", { name: "Confirm environment and continue" }).click();
  await expect(fieldGate).toHaveCount(0);

  try {
    await expect.poll(() => gatewayCalls.filter(call => call.path === "/api/upload-controlled-document").length,
      { timeout: 30000, message: "production bundle should reach the mocked Create Drive file Gateway route" }
    ).toBe(1);
  } catch (failure) {
    const visibleText = async selector => page.locator(selector).evaluateAll(nodes => nodes
      .filter(node => { const style = getComputedStyle(node); const rect = node.getBoundingClientRect(); return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0; })
      .map(node => (node.innerText || node.textContent || "").trim()).filter(Boolean));
    const diagnostics = {
      url: page.url(),
      pageErrors,
      consoleErrors,
      failedRequests,
      visibleAlerts: await visibleText('[role="alert"], .error-message, .success-message, .auth-message'),
      uploadButtonEnabled: await page.locator(".controlled-document-upload-panel").getByRole("button", { name: "Upload Document", exact: true }).isEnabled().catch(() => false),
      fields: {
        title: await page.getByPlaceholder("Enter document title").inputValue().catch(() => null),
        documentType: await page.getByLabel("Document Type").inputValue().catch(() => null),
        classification: await page.locator('.controlled-document-upload-panel select').nth(0).inputValue().catch(() => null),
        archive: await page.locator(".archive-routing-panel").innerText().catch(() => null),
        fileInput: await page.getByLabel("Select document file").evaluate(node => ({ value: node.value, files: Array.from(node.files || []).map(file => ({ name: file.name, type: file.type, size: file.size })) })).catch(() => null)
      },
      gatewayCalls
    };
    const report = "# Upload production bundle failure diagnostics\\n\\n```json\\n" + JSON.stringify(diagnostics, null, 2) + "\\n```\\n";
    mkdirSync("docs/diagnostics", { recursive: true });
    writeFileSync("docs/diagnostics/upload-production-bundle.md", report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
    console.error("UPLOAD_PRODUCTION_BUNDLE_DIAGNOSTICS", JSON.stringify(diagnostics));
    throw failure;
  }
  await expect(page.getByText(/Drive file ID: fixture-drive-file-id/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/PASS — Create Drive file/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/PASS — Assign archive destination/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/PASS — Create Firestore documents record/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/PASS — Store archive registry link/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Document uploaded successfully to Google Drive/)).toBeVisible({ timeout: 30000 });

  expect(userAuthorizationHeaders).toHaveLength(3);
  const userTokens = userAuthorizationHeaders.map(value => value.replace(/^Bearer\s+/i, ""));
  expect(new Set(userTokens).size, "all Gateway steps must use the same signed-in user's ID token").toBe(1);
  const tokenParts = userTokens[0].split(".");
  expect(tokenParts).toHaveLength(3);
  const tokenClaims = JSON.parse(Buffer.from(tokenParts[1], "base64url").toString("utf8"));
  expect(tokenClaims.sub, "Authorization must carry a Firebase user identity").toBeTruthy();
  expect(tokenClaims.iss).toMatch(/^https:\/\/securetoken\.google\.com\//);
  expect(tokenClaims.aud, "Authorization token must be scoped to a Firebase project").toBeTruthy();

  const referenceErrors = pageErrors.filter(error => error.name === "ReferenceError");
  expect(referenceErrors, "any ReferenceError in the minified production bundle must fail the browser regression").toEqual([]);
  expect(pageErrors, "capture and reject uncaught browser errors during the real upload transaction").toEqual([]);
  expect(gatewayCalls.map(call => call.path)).toEqual([
    "/api/documents/next-reference",
    "/api/upload-controlled-document",
    "/api/upload-controlled-document/register"
  ]);
});
