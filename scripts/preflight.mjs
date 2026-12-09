import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const results = [];
function run(label, command, args, options = {}) {
  console.log(`\n=== ${label} ===`);
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: false,
    env: process.env,
    ...options,
  });
  const code = result.status ?? 1;
  results.push({ label, code });
  if (code !== 0) console.error(`FAILED: ${label} (exit ${code})`);
}
function walk(dir, output = []) {
  if (!fs.existsSync(dir)) return output;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, output);
    else if (/\.(?:mjs|cjs|js)$/i.test(entry.name) && /(?:^|[._-])(?:test|spec)(?:[._-]|$)/i.test(entry.name)) output.push(full);
  }
  return output;
}
const testFiles = [...new Set([
  ...walk("tests"),
  ...walk("drive-gateway/tests"),
  ...walk("functions"),
])].sort();

run("Root lockfile validation (npm ci --dry-run)", "npm", ["ci", "--dry-run", "--ignore-scripts", "--no-audit", "--no-fund"]);
run("Gateway lockfile validation (npm ci --dry-run)", "npm", ["ci", "--prefix", "drive-gateway", "--dry-run", "--ignore-scripts", "--no-audit", "--no-fund"]);
run("Install root dependencies for complete checks", "npm", ["ci", "--no-audit", "--no-fund"]);
run("Install Gateway dependencies for complete checks", "npm", ["ci", "--prefix", "drive-gateway", "--no-audit", "--no-fund"]);
console.log("\n=== Full-repository ESLint (including tests and scripts) ===");
const eslintArgs = ["--yes", "--package", "eslint@8.57.1", "eslint", "--no-ignore", "--ext", ".js,.mjs,.cjs,.jsx", "--format", "json", "src", "drive-gateway", "functions", "tests", "scripts"];
const eslintResult = spawnSync("npx", eslintArgs, { encoding: "utf8", env: process.env, maxBuffer: 30 * 1024 * 1024 });
let eslintReports = [];
try { eslintReports = JSON.parse(eslintResult.stdout || "[]"); }
catch (error) { console.error(eslintResult.stderr || eslintResult.stdout || error.message); }
const eslintMessages = eslintReports.flatMap((report) => (report.messages || []).map((message) => ({ file: report.filePath, ...message })));
const firestoreNames = new Set(["doc", "collection", "query", "where", "getDoc", "getDocs", "setDoc", "updateDoc", "addDoc", "deleteDoc", "runTransaction", "serverTimestamp", "fetch"]);
const firestoreShadowing = eslintMessages.filter((message) => {
  if (message.ruleId !== "no-shadow") return false;
  const match = String(message.message || "").match(/^'([^']+)' is already declared/);
  return Boolean(match && firestoreNames.has(match[1]));
});
const lintErrors = eslintMessages.filter((message) => message.severity === 2);
console.log(`ESLint diagnostics: ${lintErrors.length} errors, ${eslintMessages.filter((message) => message.severity === 1).length} warnings; Firestore API shadowing: ${firestoreShadowing.length}.`);
for (const message of [...lintErrors, ...firestoreShadowing]) console.error(`${message.file}:${message.line}:${message.column} ${message.message} (${message.ruleId})`);
const eslintCode = (eslintResult.status ?? 1) === 0 && firestoreShadowing.length === 0 ? 0 : 1;
results.push({ label: "Full-repository ESLint and Firestore shadowing", code: eslintCode });
if (eslintCode !== 0) console.error("FAILED: Full-repository ESLint and Firestore shadowing");
for (const file of testFiles) run(`Node syntax check: ${file}`, "node", ["--check", file]);
run("Unit tests: complete root suite in Firestore emulator", "npx", ["firebase", "emulators:exec", "--only", "firestore", "--project", "demo-irpa-dgbs", "npm run test:all"]);
run("Unit tests: PCU engine", "npm", ["run", "test:pcu-engine"]);
run("Unit tests: Cloudflare Gateway", "npm", ["test", "--prefix", "drive-gateway"]);
run("Portal protection policy", "node", ["scripts/portal-protection-check.mjs"]);
run("Workflow Git identity enforcement", "node", ["scripts/check-workflow-git-identity.mjs"]);
run("Install actionlint", "go", ["install", "github.com/rhysd/actionlint/cmd/actionlint@v1.7.7"]);
const goBin = process.env.GOBIN || path.join(process.env.GOPATH || path.join(process.env.HOME || "", "go"), "bin");
const workflowFiles = fs.readdirSync(".github/workflows").filter((name) => /\\.ya?ml$/i.test(name)).map((name) => path.join(".github/workflows", name));
run("actionlint all workflows", path.join(goBin, "actionlint"), ["-color", ...workflowFiles]);
const failed = results.filter((item) => item.code !== 0);
console.log(`\nPreflight summary: ${results.length - failed.length}/${results.length} checks passed; ${failed.length} failed.`);
if (failed.length) {
  console.error(failed.map((item) => `- ${item.label}: exit ${item.code}`).join("\n"));
  process.exitCode = 1;
}
