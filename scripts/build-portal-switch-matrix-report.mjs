import fs from "node:fs";
import path from "node:path";

const repo = process.env.GITHUB_REPOSITORY || "irpa2412-bit/IRPA-Digital-Board-Governance-System";
const server = process.env.GITHUB_SERVER_URL || "https://github.com";
const runId = process.env.GITHUB_RUN_ID || "unknown";
const sha = process.env.GITHUB_SHA || "unknown";
const runUrl = `${server}/${repo}/actions/runs/${runId}`;
const commitUrl = `${server}/${repo}/commit/${sha}`;
const prUrl = `${server}/${repo}/pull/1336`;
const baselineRunUrl = `${server}/${repo}/actions/runs/50036180734`;
const baselineArtifactUrl = `${baselineRunUrl}/artifacts/17108325040`;
const currentArtifactUrl = `${runUrl}/artifacts`;

const readJson = file => {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return null; }
};
const baseline = readJson("reports/portal-switch-matrix-before.json") || { failures: [] };
const failures = Array.isArray(baseline.failures) ? baseline.failures : [];
const startup = [];
const navigationAuthNetwork = [];
const harness = [];

const isStartup = item => /WORKSPACE_STARTUP_CRASH|IRPA_PORTAL_OUTLET_CRASH|The workspace encountered a startup error/i.test(String(item.error || ""));
const isHarness = item => {
  const error = String(item.error || "");
  return item.status === "DOM" ||
    (item.status === "network-error" && /ERR_ABORTED/.test(error)) ||
    (item.status === "exception" && /Source portal not selectable|Rapid switch target unavailable/.test(error)) ||
    (item.status === "view" && /strict mode violation/.test(error));
};
for (const item of failures) {
  if (isStartup(item)) startup.push(item);
  else if (isHarness(item)) harness.push(item);
  else navigationAuthNetwork.push(item);
}

const md = value => String(value ?? "—").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim();
const firstLine = value => String(value || "—").split("\n")[0].slice(0, 280);
const evidence = `[baseline trace artifact](${baselineArtifactUrl})`;
const table = (items, fields) => {
  if (!items.length) return "_No matching records in the captured baseline._\n";
  const head = "| " + fields.join(" | ") + " |";
  const sep = "| " + fields.map(() => "---").join(" | ") + " |";
  const rows = items.map(item => "| " + fields.map(field => {
    if (field === "Evidence") return item.evidenceUrl ? `[current run artifact](${item.evidenceUrl})` : evidence;
    if (field === "Error") return md(firstLine(item.error));
    if (field === "Captured stack / component stack") {
      const match = String(item.error || "").match(/(?:WORKSPACE_STARTUP_CRASH|IRPA_PORTAL_OUTLET_CRASH)\s+(\{[\s\S]*\})/);
      if (!match) return md(item.error || "No captured crash stack");
      try {
        const details = JSON.parse(match[1]);
        let nested = {};
        if (typeof details.details === "string") { try { nested = JSON.parse(details.details); } catch {} }
        return md([details.stack || nested.stack, details.componentStack || nested.componentStack].filter(Boolean).join(" | ") || "No stack captured");
      } catch { return md(item.error); }
    }
    if (field === "File:line") {
      const match = String(item.error || "").match(/(?:at |\()([^\s()]+:\d+:\d+)/);
      return md(match?.[1] || "Not captured");
    }
    if (field === "Route") return md(item.route || "Not captured");
    if (field === "Status") {
      const error = String(item.error || "");
      const code = error.match(/(?:status|responded with a status of)\s+(401|403|404|409|429|500|502|503)/i);
      return md(code?.[1] || item.status || "Not captured");
    }
    const property = ({ "Account": "account", "From portal": "from", "To portal": "to" })[field] || field.toLowerCase();
    return md(item[property] ?? item[field] ?? "—");
  }).join(" | ") + " |");
  return [head, sep, ...rows].join("\n") + "\n";
};

function flattenSuites(suites, output = []) {
  for (const suite of suites || []) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        for (const result of test.results || []) {
          output.push({ title: [suite.title, spec.title, test.title].filter(Boolean).join(" › "), ...result });
        }
      }
    }
    flattenSuites(suite.suites, output);
  }
  return output;
}
const browserJson = readJson("test-results/results.json");
const browserResults = browserJson ? flattenSuites(browserJson.suites) : [];
const counts = browserResults.reduce((acc, result) => {
  const status = result.status || "unknown";
  acc[status] = (acc[status] || 0) + 1;
  return acc;
}, {});
const currentCrashes = browserResults.filter(result => /WORKSPACE_STARTUP_CRASH|IRPA_PORTAL_OUTLET_CRASH/.test(String(result.error?.message || result.error?.stack || "")));
const currentFailures = browserResults.filter(result => ["failed", "timedOut", "interrupted"].includes(result.status));
const currentFailureRows = currentFailures.map(result => ({
  account: result.title,
  from: "see test title / trace",
  to: "see test title / trace",
  route: "see Playwright trace",
  status: result.status,
  error: result.error?.message || result.error?.stack || "No error text captured",
  evidenceUrl: currentArtifactUrl
}));

const out = [
  "# Portal-switch crash matrix evidence",
  "",
  `- **Run:** [${runId}](${runUrl})`,
  `- **Commit:** [${sha}](${commitUrl})`,
  `- **Pull request:** [#1336](${prUrl})`,
  `- **Current run artifact:** [diagnostics](${currentArtifactUrl})`,
  `- **Baseline artifact:** [run 50036180734 diagnostics](${baselineArtifactUrl})`,
  "",
  "## Current authenticated matrix",
  "",
  browserJson
    ? `- Enumerated cases: ${process.env.PLAYWRIGHT_TEST_LIST_COUNT || "see enumeration log"}\n- Results: ${browserResults.length} test results; ${counts.passed || 0} passed; ${counts.failed || 0} failed; ${counts.timedOut || 0} timed out; ${counts.skipped || 0} skipped.\n- Captured startup/outlet crashes: ${currentCrashes.length}.`
    : "- Playwright JSON result file was not generated; use the run and artifact links above for the actual step outcome.",
  "",
  "### Current-run startup crash details",
  "",
  currentCrashes.length
    ? table(currentCrashes.map(result => {
        const error = String(result.error?.message || "");
        const match = error.match(/(?:WORKSPACE_STARTUP_CRASH|IRPA_PORTAL_OUTLET_CRASH)\s+(\{[\s\S]*\})/);
        let details = {};
        if (match) { try { details = JSON.parse(match[1]); } catch {} }
        let nested = {};
        if (typeof details.details === "string") { try { nested = JSON.parse(details.details); } catch {} }
        return { account: details.account || result.title, from: details.fromPortal, to: details.toPortal, route: details.activePortalId || nested.activePortalId, status: "startup crash", error, stack: details.stack || nested.stack, componentStack: details.componentStack || nested.componentStack };
      }), ["Account", "From portal", "To portal", "Route", "Status", "Error", "Captured stack / component stack", "File:line", "Evidence"])
    : browserJson
      ? "_No startup-screen or portal-outlet crash was captured in the current Playwright JSON results._"
      : "_Current-run Playwright JSON is unavailable; startup-crash count cannot be determined from this run._",
  "",
  "### Current-run failures",
  "",
  currentFailureRows.length
    ? table(currentFailureRows, ["Account", "From portal", "To portal", "Route", "Status", "Error", "Evidence"])
    : browserJson
      ? "_No failing or timed-out test results were recorded in the current Playwright JSON results._"
      : "_Current-run Playwright JSON is unavailable; the browser matrix result must be read from the run's completed step status._",
  "",
  "## Baseline: classification of all 140 earlier failure records",
  "",
  `- Baseline source: [run 50036180734](${baselineRunUrl}) and [its diagnostics artifact](${baselineArtifactUrl}).`,
  `- Classification totals: A ${startup.length}; B ${navigationAuthNetwork.length}; C ${harness.length}; total ${failures.length}.`,
  "- Baseline console rows record the browser page URL rather than each failed request URL; the current matrix records full request URLs and HTTP statuses for relevant issuance APIs.",
  "",
  "### A. Startup-screen crashes",
  "",
  startup.length
    ? table(startup, ["Account", "From portal", "To portal", "Route", "Status", "Error", "Captured stack / component stack", "File:line", "Evidence"])
    : "_0 startup-screen crash records were captured in the earlier 140-failure baseline. The baseline therefore contains no exact crash message or component stack to attribute; current-run crash capture is enabled in the Playwright spec._",
  "",
  "### B. Navigation, authorization and network failures",
  "",
  table(navigationAuthNetwork, ["Account", "From portal", "To portal", "Route", "Status", "Error", "Evidence"]),
  "",
  "### C. Test-harness and expected-navigation errors",
  "",
  table(harness, ["Account", "From portal", "To portal", "Route", "Status", "Error", "Evidence"]),
  "",
  "## Relevant source and check links",
  "",
  `- [Issuance declaration lint configuration](${server}/${repo}/blob/fix/issuance-portal-switch-crash-20261217/eslint.config.js)`,
  `- [Portal-switch Playwright spec](${server}/${repo}/blob/fix/issuance-portal-switch-crash-20261217/tests/browser/portal-switch-matrix.spec.mjs)`,
  `- [Portal-switch workflow](${server}/${repo}/blob/fix/issuance-portal-switch-crash-20261217/.github/workflows/portal-switch-crash-matrix.yml)`,
  `- [PR #1336](${prUrl})`,
  ""
].join("\n");

fs.mkdirSync("reports", { recursive: true });
fs.writeFileSync(path.join("reports", "portal-switch-matrix.md"), out);
