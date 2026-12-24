import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Risk Register remains available to Internal Oversight without a global portal entry", async () => {
  const app = await read("../src/App.jsx");
  assert.match(app, /"Internal Oversight":\["Risk Register","Reports","Audit Trail","Decisions","Actions"\]/);
  assert.doesNotMatch(app, /GOVERNANCE:\[[^\]]*"Risk Register"/);
  assert.match(app, /"Risk Register":\{collection:"risks"/);
});

test("Downloads is delivered as an app-entry prompt and preserves the official download page", async () => {
  const app = await read("../src/App.jsx");
  assert.match(app, /function DownloadInstallPrompt\(\)/);
  assert.match(app, /<DownloadInstallPrompt\/>/);
  assert.doesNotMatch(app, /SYSTEM:\["Downloads"/);
  assert.match(app, /href="\/downloads\//);
  const page = await read("../public/downloads/index.html");
  assert.match(page, /iPhone and iPad/);
  assert.match(page, /SHA-256 checksums/);
  assert.match(page, /Android APK/);
});

test("ED and DIO Finance supervisory access is read-only and can load permitted records", async () => {
  const app = await read("../src/App.jsx");
  const finance = await read("../src/pages/FinancePortfolio.jsx");
  const rules = await read("../firestore.rules");
  assert.match(app, /readOnlyAccess=\{\["Executive Director","Director Internal Oversight","Internal Oversight Director"\]\.includes\(selectedAuthority\)\}/);
  assert.match(finance, /viewerOnly=Boolean\(readOnlyAccess\)/);
  assert.match(finance, /viewerOnly&&!readOnlyAccess\?\[\]:trialMode/);
  assert.match(finance, /viewerOnly\?\<div className="action-feedback"/);
  assert.match(rules, /match \/staffPaymentRequests\/\{id\}\{allow read:if financePortfolioViewer\(\)/);
  assert.match(rules, /allow create,update,delete:if false/);
});
