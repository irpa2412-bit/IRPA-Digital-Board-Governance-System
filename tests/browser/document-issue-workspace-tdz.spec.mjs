/* global sessionStorage, location, Image */
import { test, expect } from "@playwright/test";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";

const fixture = {
  email: "irpa-startup-finance-director@example.test",
  password: "FixtureOnly-Authority-2026!"
};
const issued = [];
let healthRequests = 0;
let cashReceiptApprovalAttempts = 0;
const pdfBytes = Buffer.from("%PDF-1.4\nIRPA isolated fixture PDF\n%%EOF", "utf8");

async function signInAsFinanceDirector(page) {
  await mockAccessAuthoritySession(page);
  await page.route("**/api/auth/login-context", async route => {
    const authorization=route.request().headers()["authorization"]||"";
    const token=authorization.replace(/^Bearer\\s+/i,"");
    let uid="";
    try{uid=JSON.parse(Buffer.from(token.split(".")[1]||"","base64url").toString("utf8")).user_id||"";}catch{}
    const authorityId="IRPA-AUTH-FINANCE-DIRECTOR";
    return route.fulfill({
      status:200,contentType:"application/json",
      body:JSON.stringify({
        ok:true,uid,email:fixture.email,roles:["Director Finance & Administration"],
        authorities:[{id:authorityId,authorityId,role:"Director Finance & Administration",pathway:"Finance & Administration",source:"Isolated Employee Register fixture",active:true}],
        member:{id:uid,uid,email:fixture.email,role:"Director Finance & Administration",roles:["Director Finance & Administration"],status:"Active",registrationStatus:"Activated"},
        employee:{id:uid,uid,email:fixture.email,role:"Director Finance & Administration",roles:["Director Finance & Administration"],status:"Active",employmentStatus:"Active",registrationStatus:"Activated",department:"Finance & Administration",unit:"Finance Unit"},
        administrator:null,auditor:null,identityResolution:"ISOLATED_AUTH_FIXTURE"
      })
    });
  });
  await page.route("**/api/my/initiator-portals", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, portals: [], documentTypes: [] }) }));
  await page.addInitScript(() => {
    sessionStorage.setItem("irpaDataEnvironment", "TRIAL");
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.locator('.auth-card input[type="email"]').fill(fixture.email);
  await page.locator('.auth-card input[type="password"]').fill(fixture.password);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  const gate = page.locator(".authority-capacity-gate");
  await expect(gate).toBeVisible({ timeout: 45000 });
  await gate.getByRole("radio", { name: /Director Finance & Administration/ }).click();
  await gate.getByRole("button", { name: "Enter Authorized Pathway" }).click();
  await expect(gate).toHaveCount(0);
  await page.evaluate(() => {
    sessionStorage.setItem("irpaDataEnvironment", "TRIAL");
    sessionStorage.setItem("irpaDataEnvironmentTarget", "Finance Portfolio");
    sessionStorage.setItem("irpaActualDataAccessVerified", "false");
    window.dispatchEvent(new CustomEvent("irpa:data-environment-changed", { detail: { environment: "TRIAL", portal: "Finance Portfolio" } }));
  });
  await page.locator(".sidebar").getByRole("button", { name: /Finance Portal|Finance Portfolio/ }).first().click();
  await expect(page.locator(".topbar h2")).toContainText(/Finance/, { timeout: 30000 });
  await page.evaluate(() => {
    sessionStorage.setItem("irpaDataEnvironment", "TRIAL");
    sessionStorage.setItem("irpaDataEnvironmentTarget", "Finance Portfolio");
    window.dispatchEvent(new CustomEvent("irpa:data-environment-changed", { detail: { environment: "TRIAL", portal: "Finance Portfolio" } }));
  });
  await expect.poll(() => healthRequests, { timeout: 10000, message: "Document issuance health check must run in Trial/Test mode" }).toBeGreaterThan(0);
  await expect(page.getByRole("heading", { name: "Issue an IRPA Document" })).toBeVisible({ timeout: 30000 });
}


async function assertReviewLayer(review) {
  const zIndex = await review.evaluate(element => Number(getComputedStyle(element).zIndex));
  expect(zIndex).toBeGreaterThan(13010);
  await expect(review.locator('[data-irpa-no-collapse="true"]')).toBeVisible();
}

async function mockDocumentGateway(page) {
  const requests = new Map();
  let requestSequence = 0;
  cashReceiptApprovalAttempts = 0;
  await page.route("**/health", route => { healthRequests++; return route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true, documentIssuanceModuleEnabled: true, documentGovernanceEnforced: false })
  }); });
  await page.route("**/api/document-governance/my-tasks", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, tasks: [] })
  }));
  await page.route("**/api/document-governance/authorisers*", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ok: true, authorisers: [{ uid: "director-1", displayName: "Director Internal Oversight", name: "Director Internal Oversight", authorityRole: "Director of Internal Oversight", authorised: true, active: true, status: "Active" }] })
  }));
  await page.route("**/api/document-governance/my-requests", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, requests: [...requests.values()] })
  }));
  await page.route("**/api/document-governance/requests", async route => {
    if (route.request().method() !== "POST") return route.fulfill({ status: 405, body: "Method not allowed" });
    const body = route.request().postDataJSON();
    if (body.documentType === "CASH_RECEIPT") {
      cashReceiptApprovalAttempts++;
      return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, code: "DOCUMENT_AUTHORIZATION_NOT_REQUIRED", error: "Cash Receipt is direct issue only." }) });
    }
    const id = "fixture-request-" + (++requestSequence);
    const request = { id, type: body.documentType, status: "ASSIGNED", requesterUid: "ed-fixture", assigneeUid: "director-1", assigneeRole: "Director of Internal Oversight", details: body.details, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    requests.set(id, request);
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true, request }) });
  });
  await page.route("**/api/document-governance/requests/*/timeline", async route => {
    if (route.request().method() !== "GET") return route.fulfill({ status: 405, body: "Method not allowed" });
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const request = requests.get(id);
    if (!request) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Request not found" }) });
    request.status = "APPROVED";
    request.decisionByUid = "director-1";
    request.updatedAt = new Date().toISOString();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, request }) });
  });
  await page.route("**/api/document-lifecycle/issue", async route => {
    const body = route.request().postDataJSON();
    if (body.documentType === "CASH_RECEIPT") {
      expect(body.requestId || "").toBe("");
      expect(requests.size).toBe(1);
    } else {
      expect(requests.get(body.requestId)?.status).toBe("APPROVED");
    }
    const record = {
      documentId: "fixture-" + body.documentType.toLowerCase(),
      reference: "IRPA-" + (body.documentType === "INVOICE" ? "INV" : "CR") + "-2026-000001",
      verificationUrl: "https://verify.example.test/fixture",
      issuedAt: "2026-12-17T08:00:00.000Z",
      status: "PENDING"
    };
    issued.push({ type: body.documentType, fields: body.fields, requestId: body.requestId, record });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, ...record }) });
  });
  await page.route("**/api/document-lifecycle/attach-issued-pdf", async route => {
    const body = route.request().postDataJSON();
    const bytes = Buffer.from(body.base64 || "", "base64");
    expect(bytes.subarray(0, 4).toString("utf8")).toBe("%PDF");
    await route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ ok: true, fileId: "fixture-pdf-file", workbookFileId: "fixture-xlsx-file", issuanceStatus: "ISSUED" })
    });
  });
  await page.route("**/api/document-lifecycle/download", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      ok: true, base64: pdfBytes.toString("base64"), contentType: "application/pdf",
      fileName: "fixture-issued-document.pdf"
    })
  }));
  return requests;
}

test("Finance Director can render INVOICE and Cash Receipt forms and generate fixture PDFs", async ({ page }) => {
  const requests = await mockDocumentGateway(page);
  await signInAsFinanceDirector(page);

  // This fixture enters through Finance Portfolio, where the shared gate opens
  // on the first data-entry attempt (not on portal selection).
  const form = page.locator("form");
  const documentTypeSelect = form.locator("select").first();
  const expandIssue = page.getByRole("button", { name: "Expand Issue an IRPA Document" });
  if (await expandIssue.count()) await expandIssue.click();
  await expect(page.getByRole("button", { name: "Collapse Issue an IRPA Document" })).toBeVisible();
  await expect(documentTypeSelect).toBeVisible();
  await expect(page.getByRole("heading", { name: "Issue an IRPA Document" })).toBeVisible();
  await documentTypeSelect.click();
  const fieldGate = page.locator("[data-irpa-field-gate]");
  await expect(fieldGate).toBeVisible({ timeout: 15000 });
  await fieldGate.getByRole("radio", { name: /Finance, payments and accounting/ }).check();
  await fieldGate.getByRole("radio", { name: /Trial data — testing and demonstrations/ }).check();
  await fieldGate.getByRole("button", { name: "Confirm environment and continue" }).click();
  await expect(fieldGate).toHaveCount(0);
  // Choose the target document type before loading its eligible authorisers.
  await form.locator("select").first().selectOption("INVOICE");

  const authoriserSelect = form.locator("#irpa-authorising-officer");
  await expect(authoriserSelect.locator('option[value="director-1"]')).toBeAttached({ timeout: 15000 });
  await authoriserSelect.selectOption("director-1");
  await expect(authoriserSelect).toHaveValue("director-1");
  const field = label => form.locator(".form-field").filter({ hasText: label }).locator("input, select, textarea").first();
  await expect(field("Agreed funding claim amount")).toBeVisible();
  await field("Date").fill("2026-12-17");
  await field("Grantor / Funding Institution").fill("Fixture Funder");
  await field("Grantor Address").fill("Fixture Address");
  await field("Grant / Funding Agreement Reference").fill("FIXTURE-GRANT-001");
  await field("Funding Agreement Date").fill("2026-12-01");
  await field("Project").fill("Fixture Project");
  await field("Funding Period").fill("2026");
  await field("Agreed funding claim amount").fill("1250");
  await expect(page.getByText(/one thousand two hundred fifty Tanzanian shillings only/i)).toBeVisible();
  await field("Agreed funding claim amount").fill("1250.50");
  await field("Currency").selectOption("USD");
  await field("Agreed Funding Tranche / Milestone").fill("Fixture milestone");
  await field("Payment Due Date").fill("2027-01-15");
  await form.getByRole("button", { name: "Review complete form" }).click();
  const review = page.getByRole("dialog", { name: "Complete form review" });
  await expect(review).toBeVisible();
  await assertReviewLayer(review);
  await expect(review.getByRole("button", { name: "Confirm and submit for authorisation" })).toBeVisible();
  await expect(review.getByRole("button", { name: "Confirm and submit for authorisation" })).toBeEnabled();
  await expect(review.getByText("Fixture milestone", { exact: true })).toBeVisible();
  await review.getByRole("button", { name: "Confirm and submit for authorisation" }).click();
  await expect(form.getByText("ASSIGNED", { exact: true })).toBeVisible();
  await form.getByRole("button", { name: "Refresh authorisation status" }).click();
  await expect(page.getByText("Authorisation status refreshed: APPROVED.", { exact: true })).toBeVisible();
  await form.getByRole("button", { name: "Review complete form" }).click();
  await expect(review).toBeVisible();
  await assertReviewLayer(review);
  const invoiceDownload = page.waitForEvent("download");
  await review.getByRole("button", { name: "Confirm and issue approved document" }).click();
  await invoiceDownload;
  await expect(page.getByText(/matching Excel workbook and spreadsheet-layout PDF archived/i)).toBeVisible({ timeout: 30000 });

  await form.locator("select").first().selectOption("CASH_RECEIPT");
  await expect(field("Payer")).toBeVisible();
  await field("Payer").fill("Fixture Payer");
  await field("Amount").fill("500");
  await field("Payment Method").fill("Bank transfer");
  await field("Source Reference").fill("FIXTURE-RECEIPT-001");
  await expect(form.getByRole("button", { name: "Review complete form" })).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Refresh authorisation status" })).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Review complete form" })).toBeVisible();
  await form.getByRole("button", { name: "Review complete form" }).click();
  await expect(review).toBeVisible();
  await assertReviewLayer(review);
  await expect(review.getByRole("button", { name: "Confirm and submit for authorisation" })).toBeVisible();
  await expect(review.getByRole("button", { name: "Confirm and submit for authorisation" })).toBeEnabled();
  await expect(review.getByText("Fixture Payer", { exact: true })).toBeVisible();
  const receiptDownload = page.waitForEvent("download");
  await review.getByRole("button", { name: "Confirm and issue document" }).click();
  await receiptDownload;
  await expect(page.getByText(/matching Excel workbook and spreadsheet-layout PDF archived/i)).toBeVisible({ timeout: 30000 });
  expect(cashReceiptApprovalAttempts).toBe(0);
  expect(requests.size).toBe(1);

  expect(issued.map(item => item.type)).toEqual(["INVOICE", "CASH_RECEIPT"]);
  expect(Boolean(issued[0].requestId)).toBe(true);
  expect(issued[1].type).toBe("CASH_RECEIPT");
  expect(issued[1].record.documentId).toBe("fixture-cash_receipt");
  expect(issued[1].requestId).toBeUndefined();
  expect([...requests.values()].some(request => request.type === "CASH_RECEIPT")).toBe(false);
  expect(issued[0].fields.currency).toBe("USD");
  expect(issued[1].fields.payer).toBe("Fixture Payer");
});
