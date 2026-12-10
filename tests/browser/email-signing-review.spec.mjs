import { test, expect } from "playwright/test";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const cases = [
  { pages: 1, signers: 1, viewport: "desktop" },
  { pages: 2, signers: 1, viewport: "desktop" },
  { pages: 1, signers: 2, viewport: "desktop" },
  { pages: 2, signers: 2, viewport: "desktop" },
  { pages: 1, signers: 1, viewport: "mobile" },
  { pages: 2, signers: 1, viewport: "mobile" },
  { pages: 1, signers: 2, viewport: "mobile" },
  { pages: 2, signers: 2, viewport: "mobile" }
];

async function makePdf(pageCount) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= pageCount; number++) {
    const page = pdf.addPage([612, 792]);
    page.drawText(`IRPA EMAIL SIGNING FIXTURE — PAGE ${number} OF ${pageCount}`, {
      x: 48, y: 720, size: 18, font, color: rgb(0.08, 0.2, 0.35)
    });
  }
  return Buffer.from(await pdf.save());
}

for (const scenario of cases) {
  test(`email signer renders, reviews, confirms and submits ${scenario.pages}p/${scenario.signers}s on ${scenario.viewport}`, async ({ page }) => {
    await page.setViewportSize(scenario.viewport === "mobile"
      ? { width: 390, height: 844 }
      : { width: 1440, height: 960 });

    const pdfBytes = await makePdf(scenario.pages);
    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];
    const gatewayCalls = [];
    page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", error => pageErrors.push({ name: error.name, message: error.message, stack: error.stack || "" }));
    page.on("requestfailed", request => failedRequests.push({
      url: request.url(), failure: request.failure()?.errorText || "unknown"
    }));

    await page.route("https://mock-gateway.irpa.test/**", async route => {
      const url = new URL(route.request().url());
      gatewayCalls.push({ path: url.pathname, method: route.request().method() });
      if (url.pathname === "/api/sign/email/open") {
        return route.fulfill({
          status: 200, contentType: "application/json",
          body: JSON.stringify({
            ok: true, title: `Browser fixture ${scenario.pages}p/${scenario.signers}s`,
            ownerName: "IRPA Test Owner", canSign: true,
            signerCount: scenario.signers,
            signer: {
              email: "fixture-signer@example.test", name: "Fixture Signer", status: "Pending",
              roleAssignments: [{ role: "Fixture signer", capacity: "Test" }]
            },
            fields: [{
              fieldId: "fixture-signature-1", type: "Signature", page: 1,
              x: 12, y: 20, width: 28, height: 10, required: true,
              roleAssignmentIndex: 0, placeholder: "Fixture signature"
            }],
            ownerDeclaredParticulars: { name: "Fixture Signer", title: "Test signer" }
          })
        });
      }
      if (url.pathname === "/api/sign/email/pdf" || url.pathname === "/api/sign/pdf") {
        return route.fulfill({ status: 200, contentType: "application/pdf", body: pdfBytes });
      }
      if (url.pathname === "/api/sign/email/session") {
        return route.fulfill({
          status: 200, contentType: "application/json",
          body: JSON.stringify({ ok: true, sessionToken: "fixture-session-token" })
        });
      }
      if (url.pathname === "/api/sign/submit") {
        return route.fulfill({
          status: 200, contentType: "application/json",
          body: JSON.stringify({ ok: true, completed: true, status: "Completed", distribution: { complete: true } })
        });
      }
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ ok: false }) });
    });

    await page.goto("/?emailSignToken=fixture-token");
    const root = page.getByTestId("email-signing-root");
    await expect(root).toHaveAttribute("data-page-count", String(scenario.pages), { timeout: 20000 });

    const diagnostics = async () => ({
      scenario,
      closed: page.isClosed(),
      state: page.isClosed() ? null : await root.evaluate(node => ({
        pageCount: node.dataset.pageCount,
        pageNumber: node.dataset.pageNumber,
        sessionActive: node.dataset.sessionActive,
        signaturePadOpen: node.dataset.signaturePadOpen
      })).catch(() => null),
      controls: page.isClosed() ? [] : await page.getByRole("button").evaluateAll(nodes => nodes
        .filter(node => /Submit|Signature|Confirm/i.test(node.textContent || node.getAttribute("aria-label") || ""))
        .map(node => ({
          text: (node.textContent || "").trim(),
          disabled: node.disabled,
          ariaDisabled: node.getAttribute("aria-disabled"),
          visible: Boolean(node.getClientRects().length)
        }))).catch(() => []),
      consoleErrors, pageErrors, failedRequests, gatewayCalls
    });

    try {
      await expect(page.getByRole("button", { name: "Review complete document and signature placement" })).toHaveCount(0);
      await page.getByRole("button", { name: "Open document to sign" }).click();
      await expect(root).toHaveAttribute("data-session-active", "true");
      const submit = page.getByRole("button", { name: "Submit", exact: true });
      await expect(submit).toBeDisabled();

      if (scenario.pages === 2) {
        await page.getByRole("button", { name: "Next page" }).click();
        await expect(root).toHaveAttribute("data-page-number", "2");
        await expect(root).toHaveAttribute("data-page-rendered", "true", { timeout: 15000 });
        await page.getByRole("button", { name: "Previous page" }).click();
        await expect(root).toHaveAttribute("data-page-number", "1");
        await expect(root).toHaveAttribute("data-page-rendered", "true", { timeout: 15000 });
      }

      await page.locator('[data-signing-field-id="fixture-signature-1"]').click();
      const pad = page.getByRole("dialog", { name: "Confirm signature" });
      await expect(pad).toBeVisible();
      const canvas = pad.getByLabel("Draw signature");
      const rect = await canvas.boundingBox();
      if (!rect) throw new Error("Signature canvas has no measurable bounds.");
      await page.mouse.move(rect.x + rect.width * 0.2, rect.y + rect.height * 0.55);
      await page.mouse.down();
      await page.mouse.move(rect.x + rect.width * 0.45, rect.y + rect.height * 0.35, { steps: 5 });
      await page.mouse.move(rect.x + rect.width * 0.75, rect.y + rect.height * 0.6, { steps: 5 });
      await page.mouse.up();
      await pad.getByRole("button", { name: "Confirm Signature" }).click();
      await expect(root).toHaveAttribute("data-signature-pad-open", "false");
      await expect(submit).toBeDisabled();

      await page.getByPlaceholder("Enter your name (titles and middle-name variations are accepted)").fill("Fixture Signer");
      await expect(submit).toBeDisabled();
      await page.getByLabel(/I consent to use electronic signatures/).check();
      await expect(submit).toBeEnabled();
      const submitBox = await submit.boundingBox();
      if (!submitBox) throw new Error("Submit button has no measurable bounds.");
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent?.trim() || "", {
        x: submitBox.x + submitBox.width / 2, y: submitBox.y + submitBox.height / 2
      });
      expect(hit).toMatch(/Submit/);
      await submit.click();
      await expect(page.getByText("Submission completed. The final signed PDF is displayed below.")).toBeVisible({ timeout: 20000 });
      expect(gatewayCalls.map(call => call.path)).toContain("/api/sign/submit");
      expect(pageErrors, JSON.stringify(await diagnostics(), null, 2)).toEqual([]);
    } catch (error) {
      console.error("EMAIL_SIGNING_BROWSER_DIAGNOSTICS", JSON.stringify(await diagnostics(), null, 2));
      throw error;
    }
  });
}
