import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
 
// The fixture-only probe verifies the query contract; the paired source-contract
// test verifies that the real attendance helper emits this authenticated route.


const isolationGuard = fs.readFileSync(new URL("../scripts/meeting-portal-fixture-isolation-guard.sh", import.meta.url), "utf8");
const protectionRecord = JSON.parse(fs.readFileSync(new URL("../docs/portal-protection/records/meeting-portal.json", import.meta.url), "utf8"));
const repairWindow = JSON.parse(fs.readFileSync(new URL("../docs/portal-protection/windows/meeting-portal.json", import.meta.url), "utf8"));
for (const filePath of ["drive-gateway/tests/meeting-services-router.test.mjs", "src/pages/Resolutions.jsx"]) {
  assert.ok(isolationGuard.includes(`"${filePath}"`), `isolated allowlist must include ${filePath}`);
  assert.ok(protectionRecord.declaration.files.includes(filePath), `Change Record must declare ${filePath}`);
  assert.ok(repairWindow.scope.includes(filePath), `repair window must include ${filePath}`);
}

const url = "http://127.0.0.1:4179/tests/fixtures/meeting-portal-fixture.html";
const widths = [360, 412, 768, 1280];
const storeKey = "irpa-meeting-fixture-v1";
const createdTitle = "TEST — Full Meeting Portal workflow";

const browser = await chromium.launch({ headless: true });
let failures = 0;
try {
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 960 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    try {
      const response = await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
      assert.equal(response?.status(), 200, "isolated fixture must return HTTP 200");
      await page.getByRole("heading", { name: "Meeting Centre" }).waitFor();
      await page.getByText(/TEST ENVIRONMENT — isolated browser fixture/).waitFor();
      await page.getByRole("button", { name: "TEST: simulate authenticated owner Gateway handoff" }).click();
      const ownerHandoff = await page.evaluate(() => {
        const params = new URLSearchParams(window.location.search);
        return { gatewayToken: params.get("gatewayToken"), emailSignToken: params.get("emailSignToken") };
      });
      assert.deepEqual(ownerHandoff, {
        gatewayToken: "TEST_OWNER_SIGNING_TOKEN",
        emailSignToken: null
      }, "authenticated attendance owner handoff must use the Gateway route, not the external guest route");
      await page.evaluate(() => {
        const url = new URL(window.location.href);
        url.searchParams.delete("gatewayToken");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      });
      await page.getByRole("button", { name: "Refresh Meeting Register" }).click();
      await page.getByRole("button", { name: "+ Register Meeting" }).click();

      const picker = page.getByRole("group", { name: "Select Board Members for this meeting" });
      await picker.getByText("TEST Active Board Member", { exact: true }).waitFor();
      assert.equal(await picker.getByText("TEST Inactive Board Member", { exact: true }).count(), 0,
        "inactive Board Members must not be offered");
      assert.equal(await picker.getByText("TEST Ordinary Member", { exact: true }).count(), 0,
        "ordinary members must not be offered as Board Members");

      await page.locator('input[name="title"]').fill(createdTitle);
      await page.locator('input[name="date"]').fill("2027-02-18");
      await page.locator('input[name="startTime"]').fill("10:00");
      await page.locator('input[name="endTime"]').fill("11:00");
      await page.locator('select[name="meetingPlatform"]').selectOption({ label: "Physical Venue" });
      await page.locator('input[name="venue"]').fill("TEST Longido Meeting Room");
      await page.locator('input[name="chairperson"]').fill("TEST Fixture Chairperson");
      // Formal proceedings need all three meeting-specific permanent appointments.
      // The Board Member chairs; the registered Board Secretary is explicitly appointed as Secretary and technical Administrator.
      await page.locator('select[name="meetingChairpersonUid"]').selectOption("fixture-board-member-auth-uid");
      await page.locator('select[name="meetingSecretaryUid"]').selectOption("fixture-board-secretary-uid");
      await page.locator('select[name="meetingAdministratorUid"]').selectOption("fixture-board-secretary-uid");
      await page.locator('textarea[name="agenda"]').fill("1. Confirm the agenda\n2. Review the work plan");
      await picker.locator("label").filter({ hasText: "TEST Active Board Member" }).locator('input[type="checkbox"]').check();
      await page.getByRole("button", { name: "Schedule Meeting" }).click();
      await page.getByText(/has been saved in the Meeting Particulars & Platforms Register/).waitFor();

      const persisted = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storeKey);
      const created = persisted.meetings.find(meeting => meeting.title === createdTitle);
      assert.ok(created, "TEST meeting should be saved in isolated localStorage");
      assert.deepEqual([...created.memberUids].sort(), ["fixture-board-member-active", "fixture-board-secretary-employee"].sort(), "Board Member and explicitly appointed Board Secretary employee records must persist");
      assert.deepEqual([...created.participantUids].sort(), ["fixture-board-member-auth-uid", "fixture-board-secretary-uid"].sort(), "authenticated Board Member and explicitly appointed Board Secretary participant UIDs must persist regardless of insertion order");
      assert.deepEqual([...created.participantEmails].sort(), ["board-member@example.test", "board-secretary@example.test"].sort(), "participant emails must persist regardless of insertion order");
      assert.equal(created.venue, "TEST Longido Meeting Room");
      assert.equal(created.meetingChairpersonUid, "fixture-board-member-auth-uid", "formal proceedings require the permanent meeting Chairperson");
      assert.equal(created.meetingSecretaryUid, "fixture-board-secretary-uid", "formal proceedings require the permanent meeting Secretary");
      assert.equal(created.meetingAdministratorUid, "fixture-board-secretary-uid", "the Meeting Administrator appointment is recorded independently");
      assert.equal(created.startTime, "10:00");
      assert.equal(created.endTime, "11:00");
      assert.equal(created.date, "2027-02-18");

      await page.getByRole("button", { name: "Refresh Meeting Register" }).click();
      await page.getByText(createdTitle, { exact: true }).waitFor();
      let createdRow = page.locator("tr").filter({ hasText: createdTitle });
      await createdRow.getByRole("button", { name: "Open Workspace" }).click();
      await page.getByRole("button", { name: "Resolutions", exact: true }).first().click();
      await page.getByRole("heading", { name: "Resolutions" }).waitFor();
      await page.getByRole("button", { name: "+ New Resolution" }).click();
      await page.locator('select[name="meetingId"]').selectOption(created.id);
      await page.locator('textarea[name="matterPresented"]').fill("TEST matter: approval of the annual work plan.");
      await page.locator('textarea[name="proposedResolution"]').fill("TEST resolution: the Board approves the annual work plan subject to quarterly reporting.");
      await page.locator('input[name="mover"]').fill("TEST Board Member");
      await page.locator('input[name="seconder"]').fill("TEST Board Secretary");
      await page.locator('input[name="votingRequired"]').check();
      await page.getByRole("button", { name: "Create Resolution" }).click();
      await page.getByText("Resolution created and linked to its originating meeting.", { exact: true }).waitFor();
      const resolutionRow = page.locator("tr").filter({ hasText: "TEST matter: approval of the annual work plan." });
      await resolutionRow.waitFor();
      // The register is intentionally horizontally scrollable on phones; reveal its Voting column
      // before clicking, rather than treating an off-screen table cell as a broken control.
      const votingButton = resolutionRow.getByRole("button", { name: "Open Anonymous Voting" });
      await votingButton.evaluate(button => {
        button.scrollIntoView({ block: "center", inline: "center" });
        let parent = button.parentElement;
        while (parent) {
          if (parent.scrollWidth > parent.clientWidth) {
            const buttonRect = button.getBoundingClientRect();
            const parentRect = parent.getBoundingClientRect();
            if (buttonRect.right > parentRect.right) parent.scrollLeft += buttonRect.right - parentRect.right;
            if (buttonRect.left < parentRect.left) parent.scrollLeft -= parentRect.left - buttonRect.left;
          }
          parent = parent.parentElement;
        }
      });
      await votingButton.evaluate(button => button.click());
      await resolutionRow.locator("span.status-badge").filter({ hasText: "Voting Open" }).waitFor();
      const resolutionState = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storeKey);
      assert.equal(resolutionState.resolutions.length, 1, "resolution should be saved against the created meeting");
      assert.equal(resolutionState.resolutions[0].meetingId, created.id);
      assert.ok(resolutionState.resolutions[0].votingIssueId, "resolution voting should link to a vote issue");
      await page.getByRole("button", { name: "TEST: return to Meeting Centre" }).click();
      await page.getByRole("heading", { name: "Meeting Centre" }).waitFor();
      await page.getByRole("button", { name: "Refresh Meeting Register" }).click();
      createdRow = page.locator("tr").filter({ hasText: createdTitle });
      await createdRow.getByRole("button", { name: "Open Workspace" }).click();
      await page.getByRole("button", { name: "Meeting Room", exact: true }).first().click();
      await page.getByRole("heading", { name: "Meeting Room" }).waitFor();

      const meetingPicker = page.locator("select").first();
      await meetingPicker.selectOption(created.id);
      await page.locator("#irpa-meeting-quorum").getByText("TEST Guest — Position 1", { exact: true }).waitFor();
      await page.locator("#irpa-meeting-quorum").getByText("TEST Guest — Position 2", { exact: true }).waitFor();
      await page.locator("#irpa-meeting-quorum").getByText("TEST Guest — Position 3", { exact: true }).waitFor();
      await page.locator("#irpa-meeting-quorum").getByText("TEST Active Board Member", { exact: true }).waitFor();
      await page.getByText("5/5 Present", { exact: true }).waitFor();
      await page.waitForFunction(id => (window.__irpaFixtureActions || []).some(action => action.type === "quorum-assess" && action.meetingId === id), created.id);

      await page.getByRole("button", { name: /1\. Confirm the agenda/ }).click();
      await page.locator(".form-field").filter({ hasText: /^Motion$/ }).locator("textarea").fill("TEST motion: approve the work plan.");
      await page.locator(".form-field").filter({ hasText: /^Moved By$/ }).locator("input").fill("TEST Board Member");
      await page.locator(".form-field").filter({ hasText: /^Seconded By$/ }).locator("input").fill("TEST Secretary");
      await page.getByRole("button", { name: "Record Motion" }).click();
      await page.getByRole("button", { name: "Open Anonymous Vote" }).click();
      await page.locator(".form-field").filter({ hasText: /^Decision$/ }).locator("textarea").fill("TEST decision: approve the work plan subject to quarterly review.");
      await page.getByRole("button", { name: "Record Decision" }).click();
      await page.locator(".form-field").filter({ hasText: /^Action$/ }).locator("input").fill("TEST action: prepare quarterly implementation report.");
      await page.locator(".form-field").filter({ hasText: /^Responsible$/ }).locator("input").fill("TEST Programme Officer");
      await page.locator(".form-field").filter({ hasText: /^Deadline$/ }).locator('input[type="date"]').fill("2027-03-31");
      await page.getByRole("button", { name: "Record Action" }).click();

      const workflowRecords = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storeKey);
      assert.equal(workflowRecords.votes.length, 2, "resolution and agenda votes should be opened in the TEST store");
      assert.equal(workflowRecords.decisions.length, 1, "decision should be recorded in the TEST store");
      assert.equal(workflowRecords.resolutions.length, 1, "resolution should remain in the TEST store");
      assert.equal(workflowRecords.actions.length, 1, "action should be recorded in the TEST store");

      await page.getByRole("button", { name: "Dispatch Signing Requests" }).click();
      await page.getByText(/Signing requests dispatched through the Signature Portal email-link workflow/).waitFor();
      const signing = await page.evaluate(() => (window.__irpaFixtureActions || []).findLast(x => x.type === "attendance-signing-mock"));
      assert.ok(signing, "attendance signing must use the Signature Portal mock");
      assert.equal(signing.assignments.length, 5, "both appointed institutional participants and three guest positions must each receive a signer");
      assert.equal(signing.sameEmailCount, 3, "three guest positions sharing one email must remain separate signers");
      assert.equal(signing.emailSent, false, "the fixture must never send real email");
      const allMockActions = await page.evaluate(() => window.__irpaFixtureActions || []);
      assert.ok(allMockActions.every(action => action.emailSent === false), "no fixture action may send real email");
      assert.equal(new Set(signing.assignments.map(x => x.signerId)).size, 5, "each participant position must have its own signer ID");

      await page.getByPlaceholder(/The AI Assistant transcript appears here automatically/).fill("TEST minutes source: the Board reviewed and approved the work plan.");
      await page.getByRole("button", { name: "Save Transcript Now" }).click();
      await page.getByRole("button", { name: "Capture Draft Minutes" }).click();
      await page.getByText(`Draft Minutes — ${createdTitle}`, { exact: true }).waitFor();
      await page.getByRole("button", { name: "Sign a Document" }).click();
      const signingNavigation = await page.evaluate(() => (window.__irpaNavigationCalls || []).findLast(x => x.module === "Signature Platform") || null);
      assert.equal(signingNavigation?.context?.meetingId, created.id, "minutes signing navigation must retain meeting identity");
      assert.equal(signingNavigation?.context?.meetingReference, created.reference || created.title,
        "minutes signing navigation must retain the canonical meeting reference");

      await page.getByRole("button", { name: "TEST: switch to outsider" }).click();
      await page.getByRole("heading", { name: "Meeting Room" }).waitFor();
      await page.getByText(createdTitle, { exact: true }).waitFor({ state: "detached" });
      const outsiderMeetingOptions = await page.locator("select").first().locator("option").allTextContents();
      assert.deepEqual(outsiderMeetingOptions, ["Select meeting"], "outsider must not receive any meeting records");
      assert.equal(await page.getByRole("button", { name: "Record Action" }).count(), 0,
        "outsider must not see meeting governance controls");
      assert.equal(await page.getByRole("button", { name: "Dispatch Signing Requests" }).count(), 0,
        "outsider must not see attendance signing controls");

      const layout = await page.evaluate(() => ({
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
        viewportMeta: document.querySelector('meta[name="viewport"]')?.content || ""
      }));
      assert.ok(layout.documentWidth <= layout.viewportWidth,
        `document overflows viewport at ${width}px: ${JSON.stringify(layout)}`);
      assert.ok(layout.viewportMeta.includes("width=device-width"), "responsive viewport meta must be present");
      assert.deepEqual(pageErrors, [], "no uncaught browser errors should occur");
      console.log(JSON.stringify({ test: "meeting-portal-full-workflow-fixture", width, result: "PASS", layout }));
    } catch (error) {
      failures++;
      console.error(JSON.stringify({ test: "meeting-portal-full-workflow-fixture", width, result: "FAIL", error: error.message, pageErrors }));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
if (failures) process.exit(1);
console.log("PASS: four viewport sizes covered meeting scheduling, participant identities, agenda, voting, decisions, actions, outsider denial, TEST attendance signing, and minutes-to-Signature-Portal navigation. No real records or emails were created.");
