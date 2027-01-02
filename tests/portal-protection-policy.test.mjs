import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePolicy, parseActivityTimestamps, parseGitHubJobEvidence, newPortalWarningUntil, portalPolicyPaths, resolvePortalPolicyPaths, classifyProtectionOnlyChange, MAINTENANCE_APPROVAL_QUOTE, findOwnerMaintenanceApprovalForEvent, installLockTestDependencies, isProtectionFile } from "../scripts/portal-protection-check.mjs";
import fs from "node:fs";

const protectionCheckerSource = fs.readFileSync(new URL("../scripts/portal-protection-check.mjs", import.meta.url), "utf8");

test("meeting fixture isolation guard remains non-protection source but is registered as a shared integration dependency", () => {
  const guard = "scripts/meeting-portal-fixture-isolation-guard.sh";
  assert.equal(isProtectionFile(guard), false);
  assert.ok(registry.portals["Meeting Portal"].paths.includes(guard));
  const shared = registry.shared.find(entry => entry.path === guard);
  assert.ok(shared, "cross-portal guard integration must be registered as shared");
  const sevenGuardOwners = Object.keys(registry.portals).filter(name => name !== "GIS Mapping").sort();
  assert.deepEqual([...shared.portals].sort(), sevenGuardOwners);
  const gisWindow = JSON.parse(fs.readFileSync(new URL("../docs/portal-protection/windows/gis-mapping.json", import.meta.url), "utf8"));
  assert.deepEqual(
    registry.shared.filter(entry => entry.portals.includes("GIS Mapping")).map(entry => entry.path).sort(),
    ["src/App.jsx", "src/firebase/auth.js", "src/styles/tokens.css"]
  );
  assert.equal(gisWindow.scope.includes(guard), false, "GIS Mapping must not own or authorize edits to the Meeting Portal guard");
});
test("PR base fetch preserves ancestry for the three-dot changed-file comparison", () => {
  assert.ok(protectionCheckerSource.includes('execFileSync("git", ["fetch", "origin", base], { stdio: "inherit" });'));
  assert.equal(protectionCheckerSource.includes('execFileSync("git", ["fetch", "origin", base, "--depth=1"]'), false);
});
const registry = JSON.parse(fs.readFileSync(new URL("../docs/portal-protection/portal-register.json", import.meta.url), "utf8"));

const portal = "Signature Portal";
const now = Date.parse("2026-11-19T20:00:00Z");
const file = "src/pages/GatewaySigningPortal.jsx";
const valid = {
  status: "complete",
  declaration: { affectedPortals: [portal], files: [file], reason: "controlled portal repair", expectedEffect: "preserve protected behavior", prohibitedChanges: ["no unrelated portal source"], baseline: { commit: "433727282012c75cdaebca21dcdadcb28dba59fb", rollbackCommit: "433727282012c75cdaebca21dcdadcb28dba59fb" } },
  baseline: { commit: "433727282012c75cdaebca21dcdadcb28dba59fb", rollbackCommit: "433727282012c75cdaebca21dcdadcb28dba59fb" },
  validation: {
    baselineSmoke: "PASS",
    fullRegression: "PASS",
    portalSmoke: { [portal]: "PASS" },
    evidence: [
      "Baseline smoke PASS for 433727282012c75cdaebca21dcdadcb28dba59fb https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/1/job/11",
      "Full regression PASS for 433727282012c75cdaebca21dcdadcb28dba59fb https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/1/job/12",
      "Signature Portal portal smoke PASS for 433727282012c75cdaebca21dcdadcb28dba59fb https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/1/job/13"
    ],
    behaviourDifferences: []
  }
};
const windowState = { status: "open", openedAt: "2026-11-19T18:00:00Z", expiresAt: "2026-11-22T18:00:00Z", durationHours: 72, scope: [file] };
const run = (changedFiles, record = valid, win = windowState, activity = "2026-11-19T19:59:00Z") =>
  evaluatePolicy({ changedFiles, registry, record, windowState: win, latestActivityAt: activity, now });

test("protected change without Change Record fails", () => assert.equal(run([file], null).ok, false));
test("valid record and active scoped window pass", () => assert.equal(run([file]).ok, true));
test("active amendment file declarations extend the original change record", () => {
  const amended = { ...valid, declaration: { ...valid.declaration, files: [] }, activeAmendment: { files: [file] } };
  assert.equal(run([file], amended).ok, true);
});
test("72-hour inactivity closes the window", () => assert.equal(run([file], valid, windowState, "2026-11-18T19:59:00Z").ok, false));
test("out-of-scope protected change fails", () => assert.equal(run([file], valid, { ...windowState, scope: ["src/pages/Invitations.jsx"] }).ok, false));
const sharedPath = "src/pages/SignaturePlatform.jsx";
const sharedOwners = ["Meeting Portal", "Signature Portal"];
const sharedOwnerPolicies = () => Object.fromEntries(sharedOwners.map((owner, index) => {
  const baselineCommit = "433727282012c75cdaebca21dcdadcb28dba59fb";
  const record = {
    status: "complete",
    declaration: {
      affectedPortals: [owner], files: [sharedPath],
      reason: "shared dependency maintenance",
      expectedEffect: "preserve both owning portals",
      prohibitedChanges: ["no portal-specific source changes"]
    },
    baseline: { commit: baselineCommit, rollbackCommit: baselineCommit },
    validation: {
      baselineSmoke: "PASS", fullRegression: "PASS",
      portalSmoke: { [owner]: "PASS" },
      evidence: [
        `Baseline smoke PASS for ${baselineCommit} https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/1/job/11`,
        `Full regression PASS for ${baselineCommit} https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/1/job/12`,
        `${owner} portal smoke PASS for ${baselineCommit} https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/1/job/${13 + index}`
      ],
      behaviourDifferences: []
    }
  };
  return [owner, {
    record,
    windowState: {
      status: "open", openedAt: "2026-11-19T18:00:00Z",
      expiresAt: "2026-11-22T18:00:00Z", durationHours: 72,
      scope: [sharedPath]
    },
    activityTimestamps: ["2026-11-19T19:59:00Z"]
  }];
}));

test("shared file is classified once and requires each owning portal's independent protection", () => {
  const result = evaluatePolicy({
    changedFiles: [sharedPath],
    registry,
    ownerPolicies: sharedOwnerPolicies(),
    now
  });
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.affected, sharedOwners);
  assert.deepEqual(result.sharedFiles, [sharedPath]);
  assert.equal(result.ownerResults.length, 2);
  assert.ok(result.ownerResults.every(owner => owner.lockTests.length > 0));
});

test("registered shared paths default to all portal owners when owner metadata is absent", () => {
  const fallbackRegistry = {
    ...registry,
    shared: registry.shared.map(entry => entry.path === sharedPath ? { ...entry, portals: [] } : entry)
  };
  const result = evaluatePolicy({ changedFiles: [sharedPath], registry: fallbackRegistry, now });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.needsOwnerPolicies, true);
  assert.deepEqual(result.affected, Object.keys(registry.portals).sort());
  assert.deepEqual(result.sharedFiles, [sharedPath]);
});

test("shared-file change fails when one owner's window or baseline evidence is missing", () => {
  const missingWindow = sharedOwnerPolicies();
  delete missingWindow["Meeting Portal"].windowState;
  const windowResult = evaluatePolicy({ changedFiles: [sharedPath], registry, ownerPolicies: missingWindow, now });
  assert.equal(windowResult.ok, false);
  assert.match(windowResult.reason, /Meeting Portal/);

  const missingEvidence = sharedOwnerPolicies();
  missingEvidence["Meeting Portal"].record.validation.evidence =
    missingEvidence["Meeting Portal"].record.validation.evidence.filter(item => !item.includes("Meeting Portal portal smoke"));
  const evidenceResult = evaluatePolicy({ changedFiles: [sharedPath], registry, ownerPolicies: missingEvidence, now });
  assert.equal(evidenceResult.ok, false);
  assert.match(evidenceResult.reason, /Meeting Portal/);
});

test("shared-file cycle may include independent windows and Change Records for each exact owner", () => {
  const result = evaluatePolicy({
    changedFiles: [
      sharedPath,
      "docs/portal-protection/windows/meeting-portal.json",
      "docs/portal-protection/records/meeting-portal.json",
      "docs/portal-protection/windows/signature-portal.json",
      "docs/portal-protection/records/signature-portal.json"
    ],
    registry,
    ownerPolicies: sharedOwnerPolicies(),
    now
  });
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.affected, sharedOwners);
  assert.deepEqual(result.sharedFiles, [sharedPath]);
});

test("shared-file cycle rejects Change Records for a portal outside the shared dependency owner set", () => {
  const result = evaluatePolicy({
    changedFiles: [sharedPath, "docs/portal-protection/records/invitation-portal.json"],
    registry,
    ownerPolicies: sharedOwnerPolicies(),
    now
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /unrelated portal owners/);
});

test("shared-file change cannot include portal-specific source from another owner", () => {
  const result = evaluatePolicy({
    changedFiles: [sharedPath, "src/pages/Meetings.jsx"],
    registry,
    ownerPolicies: sharedOwnerPolicies(),
    now
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /cannot be combined with portal-specific source changes/);
});
test("unrelated change passes without a repair window", () => assert.equal(run(["README.md"], null, null).ok, true));

test("a new commit cannot silently reopen a window after a 24-hour gap", () => {
  const result = evaluatePolicy({ changedFiles: [file], registry, record: valid, windowState, activityTimestamps: ["2026-11-19T18:30:00Z", "2026-11-22T19:00:00Z"], now: Date.parse("2026-11-22T19:01:00Z") });
  assert.equal(result.ok, false);
});
test("a fresh declaration reopens after an earlier closure", () => {
  const reopened = { ...windowState, openedAt: "2026-11-20T18:00:00Z", expiresAt: "2026-11-23T18:00:00Z" };
  const result = evaluatePolicy({ changedFiles: [file], registry, record: valid, windowState: reopened, activityTimestamps: ["2026-11-19T19:00:00Z", "2026-11-20T18:30:00Z"], now: Date.parse("2026-11-20T18:31:00Z") });
  assert.equal(result.ok, true);
});


test("Git activity history is parsed into individual timestamps", () => {
  assert.deepEqual(parseActivityTimestamps("2026-11-19T21:10:19Z\n2026-11-19T21:11:00Z\n"), ["2026-11-19T21:10:19Z","2026-11-19T21:11:00Z"]);
});

test("single-portal changes resolve to isolated per-portal records", () => {
  assert.deepEqual(portalPolicyPaths(["Meeting Portal"]), {
    windowPath: "docs/portal-protection/windows/meeting-portal.json",
    recordPath: "docs/portal-protection/records/meeting-portal.json"
  });
});
test("shared or multi-portal changes are rejected rather than selecting a shared record", () => {
  assert.equal(portalPolicyPaths(["Meeting Portal", "Signature Portal"]), null);
  assert.equal(portalPolicyPaths([]), null);
});

test("a single portal requires both its own repair window and its own Change Record", () => {
  const selected = resolvePortalPolicyPaths(["Meeting Portal"], () => true);
  assert.equal(selected.ok, true);
  assert.equal(selected.windowPath, "docs/portal-protection/windows/meeting-portal.json");
  assert.equal(selected.recordPath, "docs/portal-protection/records/meeting-portal.json");
  const missing = resolvePortalPolicyPaths(["Meeting Portal"], path => path.endsWith("windows/meeting-portal.json"));
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /shared records cannot substitute/);
});

test("a multi-portal change cannot select or fall back to any shared record", () => {
  const selected = resolvePortalPolicyPaths(["Meeting Portal", "Signature Portal"], () => true);
  assert.equal(selected.ok, false);
  assert.match(selected.reason, /one-portal PRs/);
});

test("PASS labels without real-run links for the exact baseline cannot pass", () => {
  const noEvidence = { ...valid, validation: { ...valid.validation, evidence: [] } };
  const result = run([file], noEvidence);
  assert.equal(result.ok, false);
  assert.match(result.reason, /real-run links/);
});

test("portal smoke PASS requires portal-specific real-run evidence", () => {
  const missingPortalLink = {
    ...valid,
    validation: {
      ...valid.validation,
      evidence: valid.validation.evidence.filter(item => !item.includes("Signature Portal"))
    }
  };
  const result = run([file], missingPortalLink);
  assert.equal(result.ok, false);
  assert.match(result.reason, /portal-specific real-run smoke links/);
});

test("72-hour expiry is mandatory and an expired window fails", () => {
  const expired = { ...windowState, expiresAt: "2026-11-22T17:59:59Z" };
  const result = evaluatePolicy({ changedFiles: [file], registry, record: valid, windowState: expired, latestActivityAt: "2026-11-22T17:00:00Z", now: Date.parse("2026-11-22T18:00:00Z") });
  assert.equal(result.ok, false);
  assert.match(result.reason, /72-hour/);
});

test("warning is emitted below 12 hours remaining without bypassing other checks", () => {
  const result = evaluatePolicy({ changedFiles: [file], registry, record: valid, windowState, latestActivityAt: "2026-11-22T06:00:00Z", now: Date.parse("2026-11-22T07:00:00Z") });
  assert.equal(result.ok, true);
  assert.match(result.warning, /less than 12 hours/);
});

test("break-glass expires after 24 hours even though repair windows last 72 hours", () => {
  const emergency = { ...windowState, emergency: true, emergencyExpiresAt: "2026-11-20T18:00:00Z" };
  const result = evaluatePolicy({ changedFiles: [file], registry, record: valid, windowState: emergency, latestActivityAt: "2026-11-20T17:00:00Z", now: Date.parse("2026-11-20T18:00:01Z") });
  assert.equal(result.ok, false);
  assert.match(result.reason, /24-hour break-glass/);
});

test("a portal's per-portal record paths are unique and cannot approve another portal", () => {
  const names = Object.keys(registry.portals);
  const paths = names.map(name => portalPolicyPaths([name]));
  assert.equal(new Set(paths.map(value => value.windowPath)).size, names.length);
  assert.equal(new Set(paths.map(value => value.recordPath)).size, names.length);
  const meeting = portalPolicyPaths(["Meeting Portal"]);
  const signature = portalPolicyPaths(["Signature Portal"]);
  assert.notEqual(meeting.windowPath, signature.windowPath);
  assert.notEqual(meeting.recordPath, signature.recordPath);
});

test("new portals receive a seven-day warning period and then require full protection files", () => {
  const entry = { guardMode: "warning", registeredAt: "2026-11-22T00:00:00Z" };
  const until = newPortalWarningUntil(entry);
  assert.equal(until, Date.parse("2026-11-29T00:00:00Z"));
  assert.equal(newPortalWarningUntil({ guardMode: "protected", registeredAt: entry.registeredAt }), null);
  assert.equal(until - Date.parse(entry.registeredAt), 7 * 24 * 60 * 60 * 1000);
});

test("real evidence URLs must identify an exact repository, run and job", () => {
  assert.deepEqual(parseGitHubJobEvidence("Baseline smoke PASS https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/44952176019/job/136992981056"), {
    repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System", runId: 44952176019, jobId: 136992981056
  });
  assert.equal(parseGitHubJobEvidence("https://example.com/not-a-run"), null);
});

const ownerApproval = {
  authorLogin: "irpa2412-bit",
  ownerLogin: "irpa2412-bit",
  body: MAINTENANCE_APPROVAL_QUOTE
};
const sevenPortalProtectionFiles = Object.keys(registry.portals).map(name => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `docs/portal-protection/windows/${slug}.json`;
});

test("shared register entries carry the explicit shared class", () => {
  assert.ok(registry.shared.length > 0);
  assert.ok(registry.shared.every(entry => entry.class === "shared"));
  assert.ok(registry.shared.some(entry =>
    entry.path === "src/pages/SignaturePlatform.jsx" &&
    entry.portals.includes("Signature Portal") &&
    entry.portals.includes("Meeting Portal")
  ));
});

test("seven-portal protection-only maintenance passes classification with quoted owner approval", () => {
  const result = classifyProtectionOnlyChange(sevenPortalProtectionFiles, ownerApproval);
  assert.equal(result.eligible, true);
  assert.equal(result.ownerApproved, true);
  assert.equal(result.ok, true);
});

test("the same seven-portal protection-only maintenance fails without owner approval", () => {
  const result = classifyProtectionOnlyChange(sevenPortalProtectionFiles, null);
  assert.equal(result.eligible, true);
  assert.equal(result.ownerApproved, false);
  assert.equal(result.ok, false);
  assert.match(result.reason, /repository owner account/);
});

test("shared Meeting guard maintenance requires the exact paired test and owner approval", () => {
  const changed = [
    "scripts/meeting-portal-fixture-isolation-guard.sh",
    "tests/meeting-isolation-guard.test.mjs"
  ];
  assert.equal(classifyProtectionOnlyChange(changed, ownerApproval).ok, true);

  const withoutApproval = classifyProtectionOnlyChange(changed, null);
  assert.equal(withoutApproval.eligible, true);
  assert.equal(withoutApproval.ok, false);
  assert.match(withoutApproval.reason, /repository owner account/);
});

test("shared Meeting guard maintenance rejects extra portal source changes", () => {
  const changed = [
    "scripts/meeting-portal-fixture-isolation-guard.sh",
    "tests/meeting-isolation-guard.test.mjs",
    "src/pages/Meetings.jsx"
  ];
  const result = classifyProtectionOnlyChange(changed, ownerApproval);
  assert.equal(result.eligible, false);
  assert.equal(result.ok, false);
});

test("two portals' source files fail even when the owner approval is present", () => {
  const changed = ["src/pages/Invitations.jsx", "src/pages/GrantIntelligencePortal.jsx"];
  const classification = classifyProtectionOnlyChange(changed, ownerApproval);
  assert.equal(classification.eligible, false);
  const result = evaluatePolicy({ changedFiles: changed, registry, record: valid, windowState });
  assert.equal(result.ok, false);
  assert.match(result.reason, /multi-portal changes are blocked/);
});

test("a protection file for one portal mixed with another portal's source fails even with approval", () => {
  const changed = [
    "docs/portal-protection/windows/invitation-portal.json",
    "src/pages/GrantIntelligencePortal.jsx"
  ];
  const classification = classifyProtectionOnlyChange(changed, ownerApproval);
  assert.equal(classification.eligible, false);
  const result = evaluatePolicy({ changedFiles: changed, registry, record: valid, windowState });
  assert.equal(result.ok, false);
  assert.match(result.reason, /multi-portal changes are blocked/);
});

test("shared owner lock tests install Gateway-only dependencies before importing Gateway modules", () => {
  const calls = [];
  const installed = installLockTestDependencies([
    "tests/signature-field-assignment-setup.test.mjs",
    "drive-gateway/tests/signature-field-assignment-regression.test.mjs"
  ], (...args) => calls.push(args));
  assert.equal(installed, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "npm");
  assert.deepEqual(calls[0][1], ["ci"]);
  assert.equal(calls[0][2].cwd, undefined);
  assert.equal(calls[0][2].stdio, "inherit");
  assert.equal(calls[1][0], "npm");
  assert.deepEqual(calls[1][1], ["ci"]);
  assert.equal(calls[1][2].cwd, "drive-gateway");
  assert.equal(calls[1][2].stdio, "inherit");
});

test("root-only owner lock tests do not install unnecessary Gateway dependencies", () => {
  const calls = [];
  const installed = installLockTestDependencies(["tests/meeting-portal-protection.test.mjs"], (...args) => calls.push(args));
  assert.equal(installed, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "npm");
  assert.deepEqual(calls[0][1], ["ci"]);
  assert.equal(calls[0][2].cwd, undefined);
  assert.equal(calls[0][2].stdio, "inherit");
});

// Regression coverage keeps Meeting Portal fixture guard classification portal-scoped.

test("merged PR baseline evidence is revalidated when GitHub omits historical pull_requests metadata", () => {
  assert.ok(protectionCheckerSource.includes("record.baseline.evidencePullRequest"));
  assert.ok(protectionCheckerSource.includes("pull.merged === true"));
  assert.ok(protectionCheckerSource.includes("pull.base?.sha === record.baseline.commit"));
  assert.ok(protectionCheckerSource.includes("commits.some(commit => commit.sha === run.head_sha)"));
});


const pushHead = "a".repeat(40);
const pushEvent = { ref: "refs/heads/main", after: pushHead };
function githubJson(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}
function approvalFetch({ comments = [{ user: { login: "irpa2412-bit" }, body: MAINTENANCE_APPROVAL_QUOTE }],
                         associatedPulls = [{ number: 853 }],
                         pull = { number: 853, merged_at: "2026-12-08T00:00:00Z", base: { ref: "main" } } } = {}) {
  return async url => {
    if (url.endsWith("/repos/irpa2412-bit/IRPA-Digital-Board-Governance-System")) {
      return githubJson({ owner: { login: "irpa2412-bit" } });
    }
    if (url.includes("/commits/") && url.endsWith("/pulls?per_page=100")) return githubJson(associatedPulls);
    if (url.endsWith("/pulls/853")) return githubJson(pull);
    if (url.endsWith("/issues/853/comments?per_page=100")) return githubJson(comments);
    throw new Error("Unexpected GitHub API request: " + url);
  };
}

test("main push resolves its merged PR and passes with exact repository-owner approval", async () => {
  const approval = await findOwnerMaintenanceApprovalForEvent({
    event: pushEvent, repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token", fetchImpl: approvalFetch()
  });
  assert.equal(approval?.authorLogin, "irpa2412-bit");
  assert.equal(approval?.ownerLogin, "irpa2412-bit");
  const result = classifyProtectionOnlyChange(sevenPortalProtectionFiles, approval);
  assert.equal(result.ok, true);
});

test("main push fails when its merged PR has no exact owner approval comment", async () => {
  const approval = await findOwnerMaintenanceApprovalForEvent({
    event: pushEvent, repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token", fetchImpl: approvalFetch({ comments: [] })
  });
  assert.equal(approval, null);
  assert.equal(classifyProtectionOnlyChange(sevenPortalProtectionFiles, approval).ok, false);
});

test("main push fails when the exact approval quotation is posted by a non-owner", async () => {
  const approval = await findOwnerMaintenanceApprovalForEvent({
    event: pushEvent, repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token",
    fetchImpl: approvalFetch({ comments: [{ user: { login: "another-account" }, body: MAINTENANCE_APPROVAL_QUOTE }] })
  });
  assert.equal(approval, null);
  assert.equal(classifyProtectionOnlyChange(sevenPortalProtectionFiles, approval).ok, false);
});

test("main push with a portal SOURCE file fails even when the merged PR has owner approval", async () => {
  const approval = await findOwnerMaintenanceApprovalForEvent({
    event: pushEvent, repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token", fetchImpl: approvalFetch()
  });
  const changed = ["docs/portal-protection/windows/signature-portal.json", "src/pages/GatewaySigningPortal.jsx"];
  const result = classifyProtectionOnlyChange(changed, approval);
  assert.equal(result.eligible, false);
  assert.equal(result.ok, false);
});

test("direct push with no merged PR associated with its commit fails closed", async () => {
  const approval = await findOwnerMaintenanceApprovalForEvent({
    event: pushEvent, repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token", fetchImpl: approvalFetch({ associatedPulls: [] })
  });
  assert.equal(approval, null);
  assert.equal(classifyProtectionOnlyChange(sevenPortalProtectionFiles, approval).ok, false);
});

test("linked blanket authorization is verified against the repository owner's original GitHub comment", async () => {
  const commentUrl = "https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8310565326";
  const ownerBody = "BLANKET OWNER AUTHORIZATION — 72-HOUR IRPA-DBGS PORTAL REPAIR WINDOW\\n\\nThis authorization applies to PRs #1734, #1735 and #1745, including affected portals.";
  const calls = [];
  const approval = await findOwnerMaintenanceApprovalForEvent({
    event: { pull_request: { number: 1800, body: "Owner authorization reference: " + commentUrl } },
    repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token",
    fetchImpl: async url => {
      calls.push(String(url));
      if (String(url).endsWith("/repos/irpa2412-bit/IRPA-Digital-Board-Governance-System")) {
        return new Response(JSON.stringify({ owner: { login: "irpa2412-bit" } }), { status: 200 });
      }
      if (String(url).endsWith("/issues/comments/8310565326")) {
        return new Response(JSON.stringify({ user: { login: "irpa2412-bit" }, body: ownerBody }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }
  });
  assert.equal(approval.blanketAuthorization, true);
  assert.equal(approval.authorLogin, "irpa2412-bit");
  assert.ok(calls.some(url => url.endsWith("/issues/comments/8310565326")));
  assert.equal(classifyProtectionOnlyChange([
    ".github/workflows/portal-repair-window-renewal.yml",
    "scripts/portal-repair-window-renewal.mjs",
    "tests/portal-repair-window-renewal.test.mjs",
    "docs/portal-protection/README.md"
  ], approval).ok, true);
});

test("linked blanket authorization fails closed for a non-owner comment or foreign repository URL", async () => {
  const commentUrl = "https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8310565326";
  const ownerBody = "BLANKET OWNER AUTHORIZATION\\nThis authorization applies to PRs #1734, #1735 and #1745.";
  const run = async (login, url) => findOwnerMaintenanceApprovalForEvent({
    event: { pull_request: { number: 1800, body: "Owner authorization reference: " + url } },
    repository: "irpa2412-bit/IRPA-Digital-Board-Governance-System",
    token: "test-token",
    fetchImpl: async requestUrl => {
      if (String(requestUrl).endsWith("/repos/irpa2412-bit/IRPA-Digital-Board-Governance-System")) {
        return new Response(JSON.stringify({ owner: { login: "irpa2412-bit" } }), { status: 200 });
      }
      if (String(requestUrl).endsWith("/issues/comments/8310565326")) {
        return new Response(JSON.stringify({ user: { login }, body: ownerBody }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }
  });
  assert.equal(await run("not-owner", commentUrl), null);
  assert.equal(await run("irpa2412-bit", commentUrl.replace("github.com/irpa2412-bit", "github.com/other-owner")), null);
});

