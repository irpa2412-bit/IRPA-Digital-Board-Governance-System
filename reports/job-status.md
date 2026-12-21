# IRPA-DBGS Job Status

Updated: 2026-12-21

## Phase 1 — Publish the standard
- Status: in progress / merge blocked by check evidence.
- PR: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1481
- Files: `docs/standards/TEST-FAILURE-REGISTER.md`, `AGENTS.md`.
- Content is the supplied eight-section standard and an agent-instructions pointer.
- The observed PR run has 30 check entries, all skipped; no required check has been observed passing. Do not merge until the applicable required checks have actually passed.
- Register count before: unknown (no canonical register on main). Register count after: not yet generated.

## Phase 2 — Consolidated Test Failure Register
- Status: blocked before implementation merge; PR #1468's candidate-proof guard is failing.
- Existing PR: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1468
- Existing collector: `.github/workflows/ci-failure-highlighter.yml`; `scripts/ci-failure-highlighter.mjs`.
- The collector already redacts logs, emits annotations, posts an edited-in-place PR comment, and performs limited same-SHA reruns. It does not execute all suites in one continue-on-error orchestration run or write the canonical register.
- Candidate-proof run: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50738196977
- Candidate-proof job failed when pushing the exact-head proof tag: GitHub rejected the push with a message that the `workflows` scope may be required. No repository settings, secrets, accounts, permissions, or guards were changed.
- Register count before: unknown. Register count after: not yet generated.

## Phase 3 — CI backlog and merge chain
- Status: blocked pending candidate-proof guard resolution and real consolidated register.
- PR #1478 is already merged: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1478
- PRs #1476, #1477 and #1475 remain open; #1476/#1477 show skipped checks, while #1475 has observed failing browser, Gateway, signature, integrity and verification checks.
- No merge, branch-protection change, check bypass, or guard modification was performed.
- PR #1479 and #1480 were inspected for scope overlap; no conflicting changed-file paths were found between the signature repair and Documents storage-manager work.
- Register count before: unknown. Register count after: not yet generated.

## Phase 4 — Documents Portal Storage Manager
- Status: existing PR #1480 inspected; not merged or deployed.
- PR: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1480
- Its six changed files are confined to Documents Portal lifecycle/storage-manager code, tests, and UI. The feature gate returns enabled only when `DOCUMENTS_STORAGE_MANAGER_ENABLED` is exactly `true`, so default is OFF.
- The implementation attempts Drive `files.delete`, verifies the file returns 404 (including Trash), then tombstones metadata and records audit events. Owner, protected-record, retention, and ED/DIO authorization checks are present in the inspected code. Full acceptance coverage and PR checks remain unverified.
- No Drive deletion or production flag change was performed.
- Register count before: unknown. Register count after: not yet generated.

## Phase 5 — Deploy and prove
- Status: blocked. No deploy or production TRIAL deletion was performed.
- Required before release: all applicable required checks green; consolidated register with no UNKNOWN/unexplained entries; safe PR merges; proof that feature flag remains OFF until the authorized production trial; access to the repository's existing approved deployment workflow.
- Register count before: unknown. Register count after: not yet generated.

## Owner action required
A protection-guard dependency blocks the CI chain: GitHub rejected the existing candidate-proof tag push because the workflow token lacks (or GitHub could not verify) the `workflows` scope. This job did not and must not change GitHub settings, secrets, accounts, or protection controls.

If the owner wants this specific guard proof operation to proceed, provide written, single-purpose authorization for **using an already-approved repository-scoped GitHub Actions/GitHub App credential with the minimum `workflows:write` capability solely to create the candidate-proof tag for the exact PR head SHA**. This does not authorize changing branch protection, repository settings, secrets, or accounts. Alternatively, the owner may resolve the existing token-scope issue outside this scoped job and instruct continuation.
