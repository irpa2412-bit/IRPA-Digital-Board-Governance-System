import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const diagnosticVersion = 9;
const packages = ["", "drive-gateway", "functions"].filter(dir => fs.existsSync(path.join(root, dir, "package.json")));
const suites = [];
const results = [];
const timeoutMs = 20 * 60 * 1000;
const emulatorSuites = new Set(["test:meeting-category", "test:finance-policy", "test:security-rules"]);

for (const dir of packages) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, dir, "package.json"), "utf8"));
  for (const [name] of Object.entries(pkg.scripts || {})) {
    if ((!name.startsWith("test:") && !name.startsWith("check:")) || name === "check:staging-gateway-bundle" || name === "test:all" || name.startsWith("test:all:")) continue;
    suites.push({ name: (dir ? dir + "/" : "") + name, dir, command: ["run", name, "--silent"] });
  }
  if (dir === "drive-gateway" && pkg.scripts?.test) suites.push({ name: "drive-gateway:test (complete Gateway suite)", dir, command: ["test", "--silent"] });
  if (!dir && pkg.scripts?.build) suites.push({ name: "build:web (complete production web build)", dir, command: ["run", "build", "--silent"] });
}
suites.push({
  name: "signature-portal-routing-and-pathway-contracts",
  dir: "",
  runner: "node",
  command: ["--test", "tests/signature-workflow-policy.test.mjs", "tests/signature-pathway-contract.test.mjs", "tests/signature-email-link-unification.test.mjs"]
});

const redact = value => String(value ?? "")
  .replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,;]+/gi, "$1[REDACTED]")
  .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|private_key)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]")
  .replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g, "[REDACTED_API_KEY]")
  .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED_GITHUB_TOKEN]")
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
  .replace(/\b(?:\+?\d[\d ()-]{7,}\d)\b/g, "[REDACTED_PHONE]");

const parseFailures = (output, suite, status) => {
  const lines = output.split(/\r?\n/);
  const failures = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*not ok\s+\d+\s+-\s+/.test(lines[i])) continue;
    const context = lines.slice(i, Math.min(lines.length, i + 80));
    const joined = context.join("\n");
    const location = joined.match(/location:\s*['"]?([^\r\n'"]+\.(?:mjs|cjs|js|jsx|ts|tsx)):(\d+)(?::\d+)?/i)
      || joined.match(/(?:at\s+)?((?:tests|drive-gateway|functions|src)\/[^\s:]+\.(?:mjs|cjs|js|jsx|ts|tsx)):(\d+)(?::\d+)?/i);
    const title = lines[i].replace(/^\s*not ok\s+\d+\s+-\s+/, "").trim();
    const error = (joined.match(/error:\s*([^\n]+)/i) || [])[1] || (context.find(x => /AssertionError|Error:|ERR_/.test(x)) || "").trim() || "Assertion failed; inspect captured diagnostic context.";
    const expected = (joined.match(/expected:\s*([^\n]+)/i) || [])[1] || (joined.match(/Expected:\s*([^\n]+)/) || [])[1] || "not reported";
    const actual = (joined.match(/actual:\s*([^\n]+)/i) || [])[1] || (joined.match(/Actual:\s*([^\n]+)/) || [])[1] || (joined.match(/Received:\s*([^\n]+)/) || [])[1] || "not reported";
    const sourceFile = location?.[1] ? location[1].replace(root + path.sep, "") : "";
    failures.push({ suite, file: sourceFile, line: location ? Number(location[2]) : null, assertion: title, error: redact(error.trim()), expected: redact(expected.trim()), actual: redact(actual.trim()) });
  }
  if (status !== 0 && failures.length === 0) {
    const error = lines.find(x => /Error:|error|failed|failure|not found|Cannot find/i.test(x)) || "Suite exited non-zero without a parsed TAP assertion.";
    failures.push({ suite, file: "", line: null, assertion: "Suite-level failure", error: redact(error.trim()), expected: "exit code 0", actual: "exit code " + status });
  }
  return failures;
};

for (let index = 0; index < suites.length; index++) {
  const suite = suites[index];
  const started = Date.now();
  const npmArgs = [...suite.command, "--prefix", suite.dir || "."];
  const useEmulator = !suite.dir && emulatorSuites.has(suite.name);
  const run = suite.runner === "node"
    ? spawnSync("node", suite.command, {
        cwd: root, encoding: "utf8", timeout: timeoutMs, maxBuffer: 40 * 1024 * 1024, env: { ...process.env, CI: "true" }
      })
    : useEmulator
      ? spawnSync("npx", ["firebase", "emulators:exec", "--config", "firebase.emulator.test.json", "--only", "auth,firestore", "--project", "demo-irpa-dgbs", "npm " + npmArgs.join(" ")], {
          cwd: root, encoding: "utf8", timeout: timeoutMs, maxBuffer: 40 * 1024 * 1024, env: { ...process.env, CI: "true" }
        })
      : spawnSync("npm", npmArgs, {
          cwd: root, encoding: "utf8", timeout: timeoutMs, maxBuffer: 40 * 1024 * 1024, env: { ...process.env, CI: "true" }
        });
  const output = (run.stdout || "") + "\n" + (run.stderr || "");
  const status = run.error ? (run.error.code === "ETIMEDOUT" ? 124 : 1) : (run.status ?? 1);
  let failures = parseFailures(output, suite.name, status);
  if (suite.name === "check:meeting-media" && status !== 0) {
    const detailPath = path.join(root, "reports", "meeting-media-governance-verification.json");
    const sourcePath = path.join(root, "scripts", "check-meeting-media-governance.mjs");
    if (fs.existsSync(detailPath) && fs.existsSync(sourcePath)) {
      const detail = JSON.parse(fs.readFileSync(detailPath, "utf8"));
      const sourceLines = fs.readFileSync(sourcePath, "utf8").split(/\\r?\\n/);
      const detailed = (detail.checks || []).filter(check => check.status === "FAIL").map(check => {
        const line = sourceLines.findIndex(sourceLine => sourceLine.includes(JSON.stringify(check.name))) + 1;
        return { suite: suite.name, file: "scripts/check-meeting-media-governance.mjs", line: line || null, assertion: (sourceLines[line - 1] || check.name).trim(), error: "Pre-existing meeting-media governance source assertion failed.", expected: "PASS", actual: "FAIL" };
      });
      if (detailed.length) failures = detailed;
    }
  }
  results.push({ name: suite.name, status, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), failures });
  process.stdout.write("[" + (index + 1) + "/" + suites.length + "] " + suite.name + ": " + (status === 0 ? "PASS" : "FAIL") + " (" + failures.length + " reported)\n");
}

const failureRows = results.flatMap(result => result.failures);
const lines = [
  "# PR #1478 consolidated diagnostic report",
  "",
  "- Branch: `chore/retire-staging-assertions-20261221`",
  "- Commit: " + (process.env.GITHUB_SHA || "unknown"),
  "- Diagnostic version: " + diagnosticVersion,
  "- Generated: " + new Date().toISOString(),
  "- Suites attempted: " + suites.length,
  "- Suites passed: " + results.filter(x => x.status === 0).length,
  "- Suites failed: " + results.filter(x => x.status !== 0).length,
  "- Failure count (assertions or suite-level failures): **" + failureRows.length + "**",
  "",
  "## Failure details",
  "",
  "| Suite | Test file:line | Assertion | Error | Expected | Actual |",
  "|---|---|---|---|---|---|"
];
for (const failure of failureRows) {
  const cell = value => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").slice(0, 300);
  lines.push("| " + [failure.suite, failure.file + (failure.line ? ":" + failure.line : ""), failure.assertion, failure.error, failure.expected, failure.actual].map(cell).join(" | ") + " |");
}
if (!failureRows.length) lines.push("| — | — | No failing assertions or suite-level failures | — | — | — |");
lines.push("", "## Suite results", "", "| Suite | Result | Seconds | Reported failures |", "|---|---:|---:|---:|");
for (const result of results) lines.push("| " + result.name.replace(/\|/g, "/") + " | " + (result.status === 0 ? "PASS" : "FAIL") + " | " + result.seconds + " | " + result.failures.length + " |");
lines.push("", "## Excluded checks", "", "- `check:staging-gateway-bundle`: intentionally excluded from this test diagnostic because it is a staging-only isolation check; staging is retired, and its guard/isolation logic must not be altered.", "", "A PASS is recorded only when the command returned exit code 0. The runner executes each discovered `test:*` and non-staging `check:*` script independently, the complete Gateway package test script, the production web build, and the signature pathway contract tests. It does not change workflow protection or isolation rules.");
const reportPath = path.join(root, "diagnostics", "pr-1478-failure-report.md");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, lines.join("\n") + "\n");
fs.writeFileSync(path.join(path.dirname(reportPath), "pr-1478-failure-report.json"), JSON.stringify({ suites: results, failureCount: failureRows.length }, null, 2) + "\n");
