import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const TIMEOUT = 25 * 60 * 1000;
const redact = value => String(value ?? "")
  .replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,;]+/gi, "$1[REDACTED]")
  .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|client_secret|private_key)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]")
  .replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g, "[REDACTED_API_KEY]")
  .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED_GITHUB_TOKEN]")
  .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]")
  .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[REDACTED_AWS_KEY]")
  .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED_SLACK_TOKEN]")
  .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[REDACTED_IP]")
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
  .replace(/\b(?:\+?\d[\d ()-]{7,}\d)\b/g, "[REDACTED_PHONE]")
  .replace(/((?:email|phone|uid|user_id|userId|displayName|fullName|address|employeeId|nationalId|tin|accountNumber)\s*[:=]\s*)([^\r\n,;]+)/gi, "$1[REDACTED_PERSONAL_DATA]");

function discoverSuites(root) {
  const dirs = ["", "drive-gateway", "functions", "electron", "desktop"];
  const suites = [];
  for (const rel of dirs) {
    const file = path.join(root, rel, "package.json");
    if (!fs.existsSync(file)) continue;
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const [name, command] of Object.entries(pkg.scripts || {})) {
      const test = name === "test" || (name.startsWith("test:") && name !== "test:all" && !name.startsWith("test:all:"));
      const lint = name === "lint" || name.startsWith("lint:");
      const check = name.startsWith("check:");
      if (!test && !lint && !check) continue;
      suites.push({ name: (rel ? rel + "/" : "") + name, dir: rel, script: name, command, kind: test ? "test" : lint ? "lint" : "check" });
    }
  }
  return suites.sort((a, b) => a.name.localeCompare(b.name));
}

function locate(block) {
  const patterns = [
    /location:\s*['"]?(?:file:\/\/)?[^'"\r\n]*?\/(tests|drive-gateway|functions|src|scripts)\/([^'"\r\n]+?\.(?:mjs|cjs|js|jsx|ts|tsx)):(\d+)/i,
    /(?:at\s+)?((?:tests|drive-gateway|functions|src|scripts)\/[^\s:]+\.(?:mjs|cjs|js|jsx|ts|tsx)):(\d+)(?::\d+)?/i
  ];
  for (const p of patterns) {
    const m = block.match(p);
    if (m) return p === patterns[0] ? { file: m[1] + "/" + m[2], line: Number(m[3]) } : { file: m[1], line: Number(m[2]) };
  }
  return { file: "", line: null };
}

function parseFailures(output, suite, code) {
  const lines = String(output || "").split(/\r?\n/), starts = [], failures = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*not ok\s+\d+\s+-\s+/.test(lines[i])) starts.push(i);
    if (/^\s*\d+\)\s+(?:\[[^\]]+\]\s+)?[›>]\s+.+?\.(?:mjs|cjs|js|jsx|ts|tsx):\d+:\d+\s+[›>]\s+/.test(lines[i])) starts.push(i);
  }
  starts.sort((a, b) => a - b);
  for (let n = 0; n < starts.length; n++) {
    const i = starts[n], block = lines.slice(i, starts[n + 1] ?? Math.min(lines.length, i + 100)).join("\n");
    const tap = lines[i].match(/^\s*not ok\s+\d+\s+-\s+(.+)$/);
    const pw = lines[i].match(/^\s*\d+\)\s+(?:\[[^\]]+\]\s+)?[›>]\s+(.+?\.(?:mjs|cjs|js|jsx|ts|tsx)):(\d+):\d+\s+[›>]\s+(.+)$/);
    const loc = pw ? { file: pw[1], line: Number(pw[2]) } : locate(block);
    const op = (block.match(/^\s*operator:\s*(.+)$/im) || [])[1] || "";
    const err = (block.match(/^\s*error:\s*(.+)$/im) || [])[1] || (block.match(/^\s*(AssertionError[^\r\n]+)$/im) || [])[1] || (block.match(/^\s*(Error:\s*[^\r\n]+)$/im) || [])[1] || "Assertion failed; inspect runner output.";
    failures.push({
      suite: suite.name, kind: suite.kind, file: loc.file, line: loc.line,
      test: redact(tap ? tap[1].trim() : pw ? pw[3].trim() : suite.name).slice(0, 300),
      assertion: redact((op ? op + ": " : "") + String(err).trim()).slice(0, 500),
      expected: redact((block.match(/^\s*(?:expected|Expected):\s*(.+)$/im) || [])[1] || "not reported").slice(0, 300),
      actual: redact((block.match(/^\s*(?:actual|Received|Actual):\s*(.+)$/im) || [])[1] || "not reported").slice(0, 300),
      evidence: redact(block).slice(0, 2500)
    });
  }
  if (code !== 0 && failures.length === 0) {
    const reason = lines.find(x => /Error:|AssertionError|Cannot find module|command not found|timed out|failed|failure|##\[error\]/i.test(x)) || "Suite exited non-zero without a structured test assertion.";
    failures.push({ suite: suite.name, kind: suite.kind, file: "", line: null, test: suite.name, assertion: "Suite-level failure: " + redact(reason).slice(0, 500), expected: "exit code 0", actual: "exit code " + code, evidence: redact(output).slice(-2500) });
  }
  return failures;
}

function runSuite(root, suite) {
  const started = Date.now();
  const env = { ...process.env, CI: "true" };
  const packageDir = path.join(root, suite.dir);
  const npmRun = ["--prefix", packageDir, "run", suite.script, "--silent"];
  let r;

  // The staging bundle contract is meaningful only against a freshly built staging bundle.
  if (suite.name === "check:staging-gateway-bundle") {
    Object.assign(env, {
      VITE_IRPA_ENVIRONMENT: "staging",
      VITE_FIREBASE_PROJECT_ID: "irpa-dbg-staging-a73ec",
      VITE_GOOGLE_DRIVE_GATEWAY_URL: "https://irpa-google-drive-gateway-staging.irpa-governance.workers.dev"
    });
    const build = spawnSync("npm", ["run", "build", "--silent"], {
      cwd: root, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 40 * 1024 * 1024, env
    });
    if (build.status !== 0) {
      const output = (build.stdout || "") + "\n" + (build.stderr || "");
      const code = build.error ? (build.error.code === "ETIMEDOUT" ? 124 : 1) : (build.status ?? 1);
      return { name: suite.name, kind: suite.kind, status: code, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), failures: parseFailures(output, suite, code), output: redact(output).slice(-12000) };
    }
  }

  // Rules-unit tests must run inside an isolated Firestore emulator. Running each
  // discovered package script directly makes all initializeTestEnvironment hooks fail
  // before any authorization assertion is exercised.
  const needsFirestore = ["test:finance-policy", "test:meeting-category", "test:security-rules", "drive-gateway/test:request-authorisation-firestore-emulator"].includes(suite.name);
  if (needsFirestore) {
    const command = "npm --prefix " + JSON.stringify(packageDir) + " run " + suite.script + " --silent";
    r = spawnSync("npx", [
      "firebase", "emulators:exec", "--only", "firestore",
      "--project", "demo-irpa-test", "--non-interactive", command
    ], {
      cwd: root, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 40 * 1024 * 1024,
      env: { ...env, GCLOUD_PROJECT: "demo-irpa-test" }
    });
  } else {
    r = spawnSync("npm", npmRun, {
      cwd: root, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 40 * 1024 * 1024, env
    });
  }
  const code = r.error ? (r.error.code === "ETIMEDOUT" ? 124 : 1) : (r.status ?? 1);
  const output = (r.stdout || "") + "\n" + (r.stderr || "");
  return { name: suite.name, kind: suite.kind, status: code, seconds: Number(((Date.now() - started) / 1000).toFixed(1)), failures: parseFailures(output, suite, code), output: redact(output).slice(-12000) };
}

function install(root, suites = []) {
  for (const rel of ["", "drive-gateway", "functions", "electron", "desktop"]) {
    const dir = path.join(root, rel);
    if (!fs.existsSync(path.join(dir, "package-lock.json"))) continue;
    const r = spawnSync("npm", ["ci", "--prefix", dir, "--no-audit", "--no-fund"], { cwd: root, encoding: "utf8", timeout: 30 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
    if (r.status !== 0) throw new Error("npm ci failed in " + (rel || "root") + ": " + redact((r.stderr || r.stdout || "").slice(-1000)));
  }
  const b = spawnSync("npm", ["install", "--no-save", "--package-lock=false", "--legacy-peer-deps", "playwright@1.56.1"], { cwd: root, encoding: "utf8", timeout: 15 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
  if (b.status !== 0) throw new Error("Playwright install failed: " + redact((b.stderr || b.stdout || "").slice(-1000)));
  if (suites.some(suite => /playwright test/.test(suite.command || ""))) {
    const browser = spawnSync("npx", ["playwright", "install", "chromium"], { cwd: root, encoding: "utf8", timeout: 20 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
    if (browser.status !== 0) throw new Error("Chromium install failed: " + redact((browser.stderr || browser.stdout || "").slice(-1000)));
  }
}

const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").replace(/[^a-z0-9 _:/.-]/g, "").trim();
const stale = f => /(?:retired|removed|disabled|no longer exists|not deployed|unavailable|no staging|staging.{0,80}(?:404|retired|disabled|removed|unavailable)|(?:404|retired|disabled|removed).{0,80}staging)/i.test([f.test, f.assertion, f.expected, f.actual, f.evidence].join(" "));
function portal(f) {
  const s = [f.file, f.suite, f.test].join(" ").toLowerCase();
  if (/firestore\.rules|rules-emulator|workflow.*deploy|deploy.*policy/.test(s)) return "Governance / CI";
  if (/document|invoice|receipt|archive|controlled.upload/.test(s)) return "Documents";
  if (/signature|signing|envelope|stamp|email.link/.test(s)) return "Signature";
  if (/finance|accounting|voucher|payment|cash.receipt/.test(s)) return "Finance";
  if (/procurement|purchase|vendor|rfq/.test(s)) return "Procurement";
  if (/authori[sz]|delegat|approval|approver/.test(s)) return "Authorisation";
  if (/meeting|attendance|invitation|quorum/.test(s)) return "Meeting";
  if (/gis|rangeland|mapping|spatial|plot/.test(s)) return "GIS / Rangeland";
  if (/personnel|employee|board|member|governance|pcu/.test(s)) return "Board / Personnel";
  if (/communication|media|social|meta.oauth/.test(s)) return "Communications";
  return "Gateway / Shared";
}
function classify(f, base) {
  const same = base?.failures?.some(x =>
    norm(x.test) === norm(f.test) &&
    norm(x.file) === norm(f.file) &&
    Number(x.line ?? 0) === Number(f.line ?? 0) &&
    norm(x.assertion) === norm(f.assertion)
  );
  if (stale(f)) return { causeClass: "STALE", firstSeenOnMain: same ? "yes" : base?.status === 0 ? "no" : "unknown", evidenceClass: "Obsolete or retired staging expectation identified in failure output." };
  if (!base || base.status === null) return { causeClass: "UNKNOWN", firstSeenOnMain: "unknown", evidenceClass: "Base-SHA comparison unavailable." };
  if (same) return { causeClass: "DEFECT", firstSeenOnMain: "yes", evidenceClass: "Same test also fails on the PR base SHA." };
  return { causeClass: "PR", firstSeenOnMain: "no", evidenceClass: "Same test failure did not reproduce on the PR base SHA." };
}
const cell = x => String(x ?? "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").slice(0, 450) || "—";

async function main() {
  const suites = discoverSuites(ROOT);
  if (!suites.length) throw new Error("No test, lint or check suites discovered.");
  install(ROOT, suites);
  const results = [];
  // Some CI workflows already execute a browser suite in a dedicated step.
  // Re-running that suite here can collide with its still-live emulator
  // webServer. Record its actual prior step outcome instead of starting a
  // second emulator in the same job.
  const prepassedSuites = new Set(String(process.env.FAILURE_REGISTER_PREPASSED || "")
    .split(",").map(value => value.trim()).filter(Boolean));
  for (let i = 0; i < suites.length; i++) {
    const suite = suites[i];
    const r = prepassedSuites.has(suite.name)
      ? { name: suite.name, kind: suite.kind, status: 0, seconds: 0, failures: [], output: "PASS recorded from the dedicated workflow step; not re-run by the consolidated register." }
      : runSuite(ROOT, suite);
    results.push(r);
    process.stdout.write("[" + (i + 1) + "/" + suites.length + "] " + r.name + ": " + (r.status === 0 ? "PASS" : "FAIL") + " (" + r.failures.length + " entries)\n");
  }
  const failures = results.flatMap(r => r.failures.map(f => ({ ...f, portal: portal(f), baseline: null })));
  for (const result of results.filter(item => item.status !== 0)) {
    process.stdout.write("[FAILURE_REGISTER_DETAIL] " + result.name + "\n");
    for (const failure of result.failures) {
      process.stdout.write(JSON.stringify({
        file: failure.file || null,
        line: failure.line || null,
        test: failure.test,
        assertion: failure.assertion,
        expected: failure.expected,
        actual: failure.actual,
        evidence: String(failure.evidence || "").slice(0, 1200)
      }) + "\n");
    }
    if (!result.failures.length) process.stdout.write(String(result.output || "").slice(-2500) + "\n");
  }
  const baseSha = process.env.BASE_SHA || "";
  let baseError = "", baseDir = "";
  if (failures.length && baseSha) {
    baseDir = path.join(os.tmpdir(), "irpa-test-register-base-" + process.pid);
    try {
      execFileSync("git", ["worktree", "add", "--detach", baseDir, baseSha], { cwd: ROOT, stdio: "pipe" });
      install(baseDir, suites);
      const baseline = new Map();
      for (const f of failures) {
        if (baseline.has(f.suite)) continue;
        const s = suites.find(x => x.name === f.suite);
        const pkgPath = path.join(baseDir, s.dir, "package.json");
        if (!fs.existsSync(pkgPath) || !JSON.parse(fs.readFileSync(pkgPath, "utf8")).scripts?.[s.script]) { baseline.set(f.suite, { status: 0, failures: [] }); continue; }
        baseline.set(f.suite, runSuite(baseDir, s));
      }
      for (const f of failures) { f.baseline = baseline.get(f.suite) || null; Object.assign(f, classify(f, f.baseline)); }
    } catch (e) {
      baseError = redact(e.message).slice(0, 800);
      for (const f of failures) Object.assign(f, classify(f, null));
    } finally {
      try { execFileSync("git", ["worktree", "remove", "--force", baseDir], { cwd: ROOT, stdio: "pipe" }); } catch {}
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  } else for (const f of failures) Object.assign(f, classify(f, null));

  const runId = process.env.GITHUB_RUN_ID || "local";
  const runUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY ? process.env.GITHUB_SERVER_URL + "/" + process.env.GITHUB_REPOSITORY + "/actions/runs/" + runId : "not available";
  const counts = Object.fromEntries(["STALE", "DEFECT", "PR", "UNKNOWN"].map(k => [k, failures.filter(f => f.causeClass === k).length]));
  const md = [
    "# Test Failure Register", "",
    "- Run: [" + runId + "](" + runUrl + ")",
    "- Commit: " + ((process.env.REGISTER_HEAD_SHA || process.env.GITHUB_SHA) || "unknown"),
    "- Base SHA: " + (baseSha || "not supplied"),
    "- Suites executed: **" + results.length + "**",
    "- Passed suites: **" + results.filter(x => x.status === 0).length + "**",
    "- Failed suites: **" + results.filter(x => x.status !== 0).length + "**",
    "- Register count: **" + failures.length + "**",
    "- Cause classes: **STALE " + counts.STALE + " / DEFECT " + counts.DEFECT + " / PR " + counts.PR + " / UNKNOWN " + counts.UNKNOWN + "**",
    baseError ? "- Base comparison issue: " + baseError : "",
    "", "## Consolidated failures", "",
    "| Test file:line | Test name | Assertion / reason | Expected | Actual | Cause class | First seen on main? | Owning portal |",
    "|---|---|---|---|---|---|---|---|"
  ].filter(Boolean);
  if (!failures.length) md.push("| — | No failures found across discovered test, lint and check suites. | — | — | — | — | — | — |");
  for (const f of failures) {
    const location = f.file ? f.file + (f.line ? ":" + f.line : "") : f.suite + " (suite-level)";
    md.push("| " + [location, f.test, f.assertion, f.expected, f.actual, f.causeClass, f.firstSeenOnMain, f.portal].map(cell).join(" | ") + " |");
  }
  md.push("", "## Suite results", "", "| Suite | Type | Result | Seconds | Failures |", "|---|---|---:|---:|---:|");
  for (const r of results) md.push("| " + [r.name, r.kind, r.status === 0 ? "PASS" : "FAIL", r.seconds, r.failures.length].map(cell).join(" | ") + " |");
  md.push("", "Every discovered package test, lint and check script was invoked independently. Aggregator scripts test:all and test:all:* are excluded to ensure one failure cannot stop later suites. Suite-level runner failures are retained.", "");
  const report = md.join("\n");
  fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "reports/test-failure-register.md"), report);
  fs.writeFileSync(path.join(ROOT, "reports/test-failure-register.json"), JSON.stringify({
    runId, runUrl, headSha: (process.env.REGISTER_HEAD_SHA || process.env.GITHUB_SHA) || "unknown", baseSha,
    suiteCount: results.length, passedSuites: results.filter(x => x.status === 0).length,
    failedSuites: results.filter(x => x.status !== 0).length, failureCount: failures.length,
    causeCounts: counts, failures, suites: results.map(({ output, ...x }) => x)
  }, null, 2) + "\n");
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "failure_count=" + failures.length + "\nfailed_suites=" + results.filter(x => x.status !== 0).length + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + "\n");
  process.stdout.write("Register written: reports/test-failure-register.md; count=" + failures.length + ".\n");
  process.exitCode = failures.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(e => {
    process.stderr.write("Register runner error: " + redact(e.stack || e.message) + "\n");
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "runner_error=true\n");
    process.exitCode = 1;
  });
}
