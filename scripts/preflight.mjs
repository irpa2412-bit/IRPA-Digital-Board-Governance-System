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
run("Full-repository ESLint (including tests and scripts)", "npx", ["--yes", "--package", "eslint@8.57.1", "eslint", "--no-ignore", "--ext", ".js,.mjs,.cjs,.jsx", "src", "drive-gateway", "functions", "tests", "scripts"]);
for (const file of testFiles) run(`Node syntax check: ${file}`, "node", ["--check", file]);
run("Unit tests: complete root suite", "npm", ["run", "test:all"]);
run("Unit tests: PCU engine", "npm", ["run", "test:pcu-engine"]);
const packageScripts = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts || {};
for (const name of Object.keys(packageScripts).filter((item) => item.startsWith("test:") && item !== "test:all" && item !== "test:pcu-engine")) {
  if (["test:meeting-category", "test:finance-policy", "test:security-rules"].includes(name)) {
    run(`Unit tests: ${name} (Firestore emulator)`, "npx", ["firebase", "emulators:exec", "--only", "firestore", "--project", "demo-irpa-dgbs", `npm run ${name}`]);
  } else {
    run(`Unit tests: ${name}`, "npm", ["run", name]);
  }
}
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
