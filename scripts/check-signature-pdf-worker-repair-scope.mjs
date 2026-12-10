import { execFileSync } from "node:child_process";

const expectedBranch = "fix/signature-pdf-worker-inline-20261210";
if (process.env.EVENT_NAME !== "pull_request" || process.env.GITHUB_HEAD_REF !== expectedBranch) {
  throw new Error("PDF_WORKER_SCOPE_CHECK_REQUIRES_THE_EXACT_AUTHORISED_PR_BRANCH");
}
const baseRef = process.env.GITHUB_BASE_REF || "main";
if (baseRef !== "main") throw new Error("PDF_WORKER_SCOPE_CHECK_REQUIRES_MAIN_BASE");

const changed = execFileSync("git", ["diff", "--name-only", `origin/${baseRef}...HEAD`], { encoding: "utf8" })
  .trim().split("\n").filter(Boolean).sort();
const statuses = execFileSync("git", ["diff", "--name-status", `origin/${baseRef}...HEAD`], { encoding: "utf8" })
  .trim().split("\n").filter(Boolean);
const expected = [
  ".github/workflows/cloudflare-pages-deploy.yml",
  ".github/workflows/meeting-portal-fixture-browser.yml",
  "docs/portal-protection/records/meeting-portal.json",
  "docs/portal-protection/windows/meeting-portal.json",
  "scripts/check-signature-pdf-worker-repair-scope.mjs",
  "src/pages/SignaturePlatform.jsx",
  "tests/browser/authenticated-governance-regression.spec.mjs",
  "tests/browser/signature-recovery-pwa.spec.mjs",
  "tests/browser/upload-production-bundle.spec.mjs",
  "tests/pdf-page-rendering-diagnostics.test.mjs"
].sort();

if (changed.length !== expected.length || changed.some((path, index) => path !== expected[index])) {
  throw new Error(JSON.stringify({ code: "PDF_WORKER_SCOPE_PATH_MISMATCH", expected, actual: changed }));
}
if (statuses.some(line => !/^[AM]\\t/.test(line))) {
  throw new Error(JSON.stringify({ code: "PDF_WORKER_SCOPE_UNEXPECTED_FILE_OPERATION", statuses }));
}
const forbidden = changed.filter(path =>
  path.startsWith("src/pages/Meetings") ||
  path.startsWith("src/firebase/meeting") ||
  path.startsWith("drive-gateway/src/meeting") ||
  path.startsWith("functions/meeting")
);
if (forbidden.length) throw new Error(JSON.stringify({ code: "MEETING_RUNTIME_SOURCE_MUST_REMAIN_UNCHANGED", forbidden }));

console.log(JSON.stringify({
  result: "PASS",
  branch: expectedBranch,
  base: baseRef,
  changedFiles: changed.length,
  meetingRuntimeSourceChanges: 0
}));
