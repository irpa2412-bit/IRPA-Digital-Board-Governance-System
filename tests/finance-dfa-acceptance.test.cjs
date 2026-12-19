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
