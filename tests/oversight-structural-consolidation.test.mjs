import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Risk Register remains DIO-owned while preserving shared institutional outlets", async () => {
  const app = await read("../src/App.jsx");
  const workspace = await read("../src/pages/GovernanceWorkspaces.jsx");
  assert.match(app, /"Internal Oversight":\["Risk Register","Reports","Audit Trail","Decisions","Actions"\]/);
  assert.doesNotMatch(app, /GOVERNANCE:\[[^\]]*"Risk Register"/);
  assert.match(workspace, /"Risk Register":\{collection:"risks"/);
  assert.match(workspace, /riskAnalysis=useMemo/);
  for (const outlet of ["Reports","Decisions","Actions","Documents","Audit Trail"]) {
    assert.ok(workspace.includes(`["${outlet}"`), `missing risk sharing outlet: ${outlet}`);
  }
});

test("Downloads are administered from Administrator Settings without an app-start modal", async () => {
  const app = await read("../src/App.jsx");
  const settings = await read("../src/pages/Settings.jsx");
  const page = await read("../public/downloads/index.html");
  assert.doesNotMatch(app, /function DownloadInstallPrompt/);
  assert.doesNotMatch(app, /<DownloadInstallPrompt\/>/);
  assert.match(settings, /APPLICATION DISTRIBUTION/);
  assert.match(settings, /Application Downloads & Installation/);
  assert.match(settings, /href="\/downloads\//);
  assert.match(settings, /IRPA-DBGS-Setup-1\.0\.0\.exe/);
  assert.match(settings, /IRPA-DBGS-Android-debug\.apk/);
  assert.match(settings, /iPhone \/ iPad/);
  assert.match(settings, /927c26dd712a13f409339ef063141af08ca89b8dd376dabfaddd6f202a80f8a8/);
  assert.match(settings, /0a24d9483cb37eaa2f9a442ec052868c0950e530d4201c91f91723304bac464a/);
  for (const item of ["Windows installer","Android APK","iPhone and iPad","SHA-256 checksums","Add to Home Screen"]) assert.ok(page.includes(item));
});

test("ED and DIO use existing Finance read authority and have no operational controls", async () => {
  const app = await read("../src/App.jsx");
  const finance = await read("../src/pages/FinancePortfolio.jsx");
  const rules = await read("../firestore.rules");
  assert.match(app, /readOnlyAccess=\{\["Executive Director","Director Internal Oversight","Internal Oversight Director"\]\.includes\(selectedAuthority\)\}/);
  assert.match(finance, /viewerOnly=Boolean\(readOnlyAccess\)/);
  assert.match(finance, /canApprove=!viewerOnly/);
  assert.match(finance, /!viewerOnly&&<IrpaDocumentIssueWorkspace/);
  assert.match(finance, /viewerOnly\?<div className="action-feedback"/);
  assert.match(finance, /trialMode\|\|viewerOnly\?\[\]:await getFinanceApprovalTasks/);
  assert.match(finance, /if\(viewerOnly\)\{/);
  assert.match(rules, /function financePortfolioViewer\(\).*"Executive Director".*"Director Internal Oversight"/);
  assert.match(rules, /match \/staffPaymentRequests\/\{id\}\{allow read:if financePortfolioViewer\(\)/);
  assert.match(rules, /allow create,update,delete:if false/);
  const financePersonnel = rules.match(/function financePersonnel\(\)\{[^}]*\}/)?.[0] || "";
  assert.doesNotMatch(financePersonnel, /Executive Director|Director Internal Oversight/);
});
