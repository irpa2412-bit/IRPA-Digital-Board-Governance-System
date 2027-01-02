import test from "node:test";
import assert from "node:assert/strict";
import { parseOwnerRenewalCommand, resolveOnePortalForFiles } from "../scripts/portal-repair-window-renewal.mjs";
import fs from "node:fs";
const registry = JSON.parse(fs.readFileSync(new URL("../docs/portal-protection/portal-register.json", import.meta.url), "utf8"));
const names = Object.keys(registry.portals);


test("blanket owner authorization resolves every explicitly listed PR and rejects malformed lists", () => {
  const body = [
    "BLANKET OWNER AUTHORIZATION — 72-HOUR IRPA-DBGS PORTAL REPAIR WINDOW",
    "",
    "This authorization applies to PRs #1734, #1735 and #1745, including affected portals."
  ].join("\\n");
  assert.deepEqual(parseOwnerRenewalCommand(body, names), {
    kind: "blanket",
    prNumbers: [1734, 1735, 1745],
    reason: "Owner-authorized 72-hour repair window for the listed in-progress IRPA-DBGS PRs."
  });
  assert.equal(parseOwnerRenewalCommand("BLANKET OWNER AUTHORIZATION\\nThis authorization applies to PRs #1734 only.", names), null);
  assert.equal(parseOwnerRenewalCommand("BLANKET OWNER AUTHORIZATION\\nThis authorization applies to PRs #1734 and #1734.", names), null);
});

test("APPROVE command binds the exact PR number and preserves the full reason", () => {
  assert.deepEqual(parseOwnerRenewalCommand("APPROVE 845 renew the Meeting Portal window", names), {
    kind: "approve", prNumber: 845, reason: "renew the Meeting Portal window"
  });
});
test("RENEW command resolves one exact portal name and reason", () => {
  assert.deepEqual(parseOwnerRenewalCommand("RENEW Meeting Portal continue the approved repair", names), {
    kind: "renew", portal: "Meeting Portal", reason: "continue the approved repair"
  });
});
test("unknown portal, missing reason, and ambiguous command fail closed", () => {
  assert.equal(parseOwnerRenewalCommand("RENEW Unknown Portal reason", names), null);
  assert.equal(parseOwnerRenewalCommand("RENEW Meeting Portal", names), null);
  assert.equal(parseOwnerRenewalCommand("APPROVE 845", names), null);
});
test("PR file resolution returns one portal when isolated record and portal files agree", () => {
  assert.equal(resolveOnePortalForFiles([
    "src/pages/Meetings.jsx",
    "docs/portal-protection/records/meeting-portal.json"
  ], registry), "Meeting Portal");
});
test("shared dependencies and cross-portal PRs cannot be renewed", () => {
  assert.equal(resolveOnePortalForFiles(["src/App.jsx"], registry), null);
  assert.equal(resolveOnePortalForFiles(["src/pages/Meetings.jsx", "src/pages/SignaturePlatform.jsx"], registry), null);
});



test("renewal workflow is owner-only, PR-scoped, 72 hours and records the exact quotation", () => {
  const workflow = fs.readFileSync(new URL("../.github/workflows/portal-repair-window-renewal.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("author_association == 'OWNER'"));
  assert.ok(workflow.includes("comment.user.login !== repoInfo.data.owner.login"));
  assert.ok(workflow.includes("72 * 60 * 60 * 1000"));
  assert.ok(workflow.includes("quotedApproval: quote"));
  assert.ok(workflow.includes("record.renewals"));
  assert.ok(workflow.includes("docs/approvals.md"));
  assert.ok(workflow.includes("multi-portal PRs cannot be renewed"));
  assert.ok(workflow.includes("Apply blanket owner authorization to each affected portal on each listed PR"));
  assert.ok(workflow.includes("BLANKET OWNER AUTHORIZATION"));
  assert.ok(workflow.includes("Renewal commands must be posted on a pull request"));
  const template = fs.readFileSync(new URL("../.github/pull_request_template.md", import.meta.url), "utf8");
  assert.ok(template.includes("Adapter-only boundary"));
  assert.ok(template.includes("Feature flag (default OFF)"));
  assert.ok(template.includes("Kill switch"));
});
