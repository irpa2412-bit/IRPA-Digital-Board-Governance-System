const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");

const read = path => fs.readFileSync(path, "utf8");
const finance = read("src/pages/FinancePortfolio.jsx");
const donor = read("src/components/DonorFunderRelations.jsx");
const engine = read("src/components/FinanceAccountingEngine.jsx");
const cockpit = read("src/components/FinanceDonorControlCockpit.jsx");
const worker = read("drive-gateway/src/financialApprovalRoutes.mjs");
const rules = read("firestore.rules");
const html = read("index.html");
const meetingFixtureIsolationGuard = read("scripts/meeting-portal-fixture-isolation-guard.sh");

test("DFA Finance portal renders the donor, control cockpit and accounting workspaces", () => {
  assert.match(finance, /<FinanceDonorControlCockpit\s*\/>/);
  assert.match(finance, /<DonorFunderRelations\s*\/>/);
  assert.match(finance, /<FinanceAccountingEngine\s*\/>/);
  assert.match(finance, /Finance data could not be fully loaded/);
  assert.match(finance, /createdByUid:actorUid,initiatorUid:actorUid/);
});

test("Funder Registry and Reporting Deadlines are present and submit through ED approval", () => {
  assert.match(donor, />Funder Registry<\/button>/);
  assert.match(donor, />Reporting Deadlines<\/button>/);
  assert.match(donor, /COLLECTIONS\.donorFunders/);
  assert.match(donor, /COLLECTIONS\.grantReportingObligations/);
  assert.match(donor, /docType:"DONOR_FUNDER_CHANGE",decision:"submit"/);
  assert.match(donor, /docType:"REPORTING_DEADLINE_EXCEPTION",decision:"submit"/);
  assert.match(donor, /setError\(e\.message\|\|"Unable to load donor\/funder relations\."\)/);
});

test("Donor tab and Finance Control Centre surface register read failures", () => {
  assert.match(cockpit, /setError\("Finance control data could not be fully loaded\./);
  assert.match(cockpit, /\{error&&<div className="error-message/);
  assert.match(donor, /\{error&&<div className="error-message/);
});

test("Control Centre, Chart of Accounts and Journal Workspace are available", () => {
  assert.match(engine, /\[\["control","Control Centre"\],\["accounts","Chart of Accounts"\],\["journal","Journal Workspace"\]\]/);
  assert.match(engine, /docType:"ACCOUNTING_CONTROL_CHANGE",decision:"submit"/);
  assert.match(engine, /docType:"FINANCE_JOURNAL",decision:"submit"/);
});

test("Journal drafts persist the real journal schema and authenticated initiator attribution", () => {
  for (const field of ["reference:", "date:", "description:", "lines:", "totalDebit:", "totalCredit:", 'status:"Draft"', 'workflowStage:"Draft"', 'postingStatus:"Unposted"', "createdByUid:actorUid", "initiatorUid:actorUid", "submittedByUid:null"]) {
    assert.ok(engine.includes(field), "journal creation must write " + field);
  }
  assert.match(engine, /submitFinanceApproval\(\{collection:COLLECTIONS\.financeJournalBatches,recordId:savedJournalId,docType:"FINANCE_JOURNAL",decision:"submit"\}\)/);
});

test("Worker and Firestore rules include the controlled Finance approval collections", () => {
  for (const collection of ["financeJournalBatches", "financeTransactions", "financeBudgets", "financeFunding", "donorFunders", "grantReportingObligations", "financeChartOfAccounts"]) {
    assert.ok(worker.includes(collection), "Worker must cover " + collection);
    assert.ok(rules.includes("match /" + collection + "/"), "Firestore rules must cover " + collection);
  }
  assert.match(worker, /NO_ELIGIBLE_ED_APPROVER/);
  assert.match(worker, /FINANCE_INITIATOR_MISSING/);
});

test("Production web build identity remains visible outside the React app", () => {
  assert.match(html, /name="irpa-build-version"/);
  assert.match(html, /id="irpa-build-stamp"/);
  assert.match(html, /Web build/);
});

test("Finance CI requires an exact Finance-only exception in the shared Meeting isolation guard", () => {
  assert.match(meetingFixtureIsolationGuard, /const financeApprovalPathwayRequired = \[/);
  assert.match(meetingFixtureIsolationGuard, /const financeApprovalPathwayIntegrationPaths = new Set\(\[/);
  assert.match(meetingFixtureIsolationGuard, /const financeApprovalPathwayIntegration =/);
  assert.match(meetingFixtureIsolationGuard, /changed\.length === financeApprovalPathwayIntegrationPaths\.size/);
  assert.match(meetingFixtureIsolationGuard, /changed\.every\(path => financeApprovalPathwayIntegrationPaths\.has\(path\)\)/);
  assert.match(meetingFixtureIsolationGuard, /financeApprovalPathwayIntegration && financeApprovalPathwayIntegrationPaths\.has\(path\)/);
  assert.match(meetingFixtureIsolationGuard, /!financeApprovalPathwayIntegration/);
  const financePathSetStart = meetingFixtureIsolationGuard.indexOf("const financeApprovalPathwayIntegrationPaths = new Set([");
  const financePathSetEnd = meetingFixtureIsolationGuard.indexOf("]);", financePathSetStart);
  const financePathSet = financePathSetStart >= 0 && financePathSetEnd > financePathSetStart
    ? meetingFixtureIsolationGuard.slice(financePathSetStart, financePathSetEnd)
    : "";
  assert.ok(financePathSet, "Finance exception path set must be present");
  assert.equal(financePathSet.includes('"tests/meeting-isolation-guard.test.mjs"'), false, "Meeting policy test must not be bundled into the Finance-only exception");
  for (const path of [
    ".github/workflows/cloudflare-pages-deploy.yml",
    ".github/workflows/cloudflare-production-gateway.yml",
    ".github/workflows/finance-portal-approval-ci.yml",
    ".github/workflows/firebase-deploy.yml",
    "docs/portal-protection/records/board-members-portal.json",
    "docs/portal-protection/records/communication-and-media-portal.json",
    "docs/portal-protection/records/grants-intelligence-and-funding-opportunities-portal.json",
    "docs/portal-protection/records/invitation-portal.json",
    "docs/portal-protection/records/meeting-portal.json",
    "docs/portal-protection/records/members-and-employees-portal.json",
    "docs/portal-protection/records/signature-portal.json",
    "docs/portal-protection/windows/board-members-portal.json",
    "docs/portal-protection/windows/communication-and-media-portal.json",
    "docs/portal-protection/windows/grants-intelligence-and-funding-opportunities-portal.json",
    "docs/portal-protection/windows/invitation-portal.json",
    "docs/portal-protection/windows/meeting-portal.json",
    "docs/portal-protection/windows/members-and-employees-portal.json",
    "docs/portal-protection/windows/signature-portal.json",
    "drive-gateway/src/approverAuthorisationRoutes.mjs",
    "drive-gateway/src/employeeRegisterApproverResolver.mjs",
    "drive-gateway/src/financialApprovalRoutes.mjs",
    "drive-gateway/tests/approver-authorisation-routes.test.mjs",
    "drive-gateway/tests/employee-register-approver-resolver.test.mjs",
    "drive-gateway/tests/financial-approval-routes.test.mjs",
    "drive-gateway/tests/initiator-authorisation-routes.test.mjs",
    "firestore.rules",
    "package.json",
    "src/components/DonorFunderRelations.jsx",
    "src/components/FinanceAccountingEngine.jsx",
    "src/components/FinanceDonorControlCockpit.jsx",
    "src/pages/FinancePortfolio.jsx",
    "tests/finance-dfa-acceptance.test.cjs",
    "tests/firestore.rules.test.cjs",
  ]) assert.ok(meetingFixtureIsolationGuard.includes(JSON.stringify(path)), "Finance exception must retain exact path: " + path);
});


test("Authorization portal is open to all signed-in users while Finance inbox content remains worker-scoped", () => {
  const portal = read("src/pages/AuthorizationApprovals.jsx");
  const dashboard = read("src/pages/FinancePortfolio.jsx");
  const worker = read("drive-gateway/src/financialApprovalRoutes.mjs");
  assert.match(portal, /<FinancePortfolio profile=\{profile\} employee=\{employee\} isAdmin=\{isAdmin\} view="approvals"\/>/);
  assert.doesNotMatch(portal, /financePortalAccess&&<FinancePortfolio/);
  assert.match(dashboard, /if\(view==="approvals"\)return/);
  assert.match(dashboard, /getFinanceApprovalTasks\(\)/);
  assert.match(worker, /candidates\.some\(x=>x\.uid===uid\)/);
  assert.match(worker, /resolveApprovers\(\{portal:"FINANCE"/);
});

test("Finance accounting administration UI is limited to Finance operators rather than every portal visitor or approver", () => {
  const finance = read("src/pages/FinancePortfolio.jsx");
  assert.match(finance, /financeAdministrationAccess=financeStaff\\|\\|roleCandidates\\.some/);
  assert.match(finance, /!isAdmin&&!viewerOnly&&financeAdministrationAccess&&<><ControlledDocumentUpload/);
  assert.match(finance, /RESTRICTED FINANCE ADMINISTRATION/);
});

test("Financial journals and ledger administration remain restricted to authorised Finance roles", () => {
  const rules = read("firestore.rules");
  const app = read("src/App.jsx");
  const journal = rules.match(/match \/financeJournalBatches\/\{id\}\{([\s\S]*?)\n\s*match \/financePeriods/);
  assert.ok(journal, "journal rules must remain explicitly scoped");
  assert.match(journal[1], /allow read:if financePortfolioViewer\(\)\|\|trialFinanceRead\(resource\.data\)/);
  assert.match(journal[1], /financePersonnel\(\).*request\.resource\.data\.status=="Draft"/);
  assert.match(journal[1], /request\.resource\.data\.totalDebit==request\.resource\.data\.totalCredit/);
  const ledger = rules.match(/match \/financeLedgerJournals\/\{id\}\{([\s\S]*?)\n\s*match \/financePaymentMatches/);
  assert.ok(ledger, "ledger rules must remain explicitly scoped");
  assert.match(ledger[1], /allow read:if financePortfolioViewer\(\)\|\|trialFinanceRead\(resource\.data\)/);
  assert.match(ledger[1], /allow create:if \(false\)/);
  assert.match(ledger[1], /allow update:if \(false\)/);
  assert.match(rules, /function financePortfolioViewer\(\)\{return !admin\(\)&&\(financeRoleClaim/);
  assert.match(rules, /function financeRegisterStaffRole\\(\\)\\{return \\(activeMember\\(\\)&&financeRegisterRecordRole/);
  assert.match(rules, /function financePersonnel\\(\\)\\{return !admin\\(\\)&&\\(financeDirector\\(\\)\\|\\|financeDepartmentMember\\(\\)\\|\\|financeRegisterStaffRole\\(\\)\\)/);
  assert.match(finance, /FINANCE_STAFF_ROLE_KEYS/);
  assert.match(finance, /roleAssignments/);
  assert.match(app, /function financeRegisterRoles\(record\)/);
});


test("Finance register roles are recognised consistently in the shell, portal, Gateway and data rules",()=>{
 const app=read("src/App.jsx"),finance=read("src/pages/FinancePortfolio.jsx"),gateway=read("drive-gateway/src/index.js"),rules=read("firestore.rules");
 assert.match(app,/function financeRegisterRoles\(record\)/);
 assert.match(app,/roleAssignments/);
 assert.match(finance,/FINANCE_STAFF_ROLE_KEYS/);
 assert.match(finance,/roleAssignments/);
 assert.match(gateway,/expected==="finance"&&hasFinanceRegisterRole\(member,employee\)/);
 assert.match(rules,/function financeRegisterStaffRole\\(\\)\\{return \\(activeMember\\(\\)&&financeRegisterRecordRole/);
});
