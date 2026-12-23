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


---

## Daily update — 23 December 2026

**Main:** `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/d0a92b9d246f98bddf6c78fc7833450f8c443bc6

| PR / work | Status | Head / merge SHA | Direct URL | Blocker / next action |
|---|---|---|---|---|
| #1543 request-authorisation policy | MERGED — policy-only | `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1543 | Operational request routes, tracking, UI and destination remain unverified. |
| #1517 old request policy branch | OPEN — SUPERSEDED | `c9ae6136d4ed1da723ef497b49384e2230c908b4` | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1517 | No repair/rebase/merge per owner; superseded comment: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1517#issuecomment-7979084541 |
| #1467 external form delivery | OPEN — FULL CHECKS RUNNING | `6db6fa5aae19f0e7d21499328c9290a4de165aad` | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1467 | Current main `d0a92b9` is merged into the PR branch (behind 0). Previous JSX parse error was repaired. Latest full check set: 4 success, 33 skipped, 14 in progress, 25 queued, 0 failures; dedicated acceptance #51246187596 queued. Flags remain OFF. |
| Meeting media governance | STALE historical failures | current main script: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/scripts/check-meeting-media-governance.mjs | historical run #51243533686: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51243533686 | Old three deployment assertions are superseded by current-main retired-workflow checks; no main defect established. |
| #1545 assurance correction | OPEN — checks running | `37b658a2b4ea39f40f744cbe0c226d7668da1b70` | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1545 | Documentation-only evidence correction; merge only after all required checks pass. |
| Gateway Worker | VERIFIED already live | `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130742 | Production /health preflight observed main SHA; safe no-op, no duplicate deployment. |
| Firebase Hosting | VERIFIED | `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130652 | HTTP 200 and expected build identity confirmed. |
| Cloudflare frontend health | HEALTH PASS; commit stamp NOT RECORDED | main-triggered run | https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130762 | Public health check passed; no commit-specific frontend stamp emitted in inspected log. |

### Preserved controls

- No production login or authenticated production E2E.
- No Firestore rules, secrets, GitHub settings, branch protection, accounts or external service settings changed.
- No check or guard weakened or skipped.
- No changes to `src/pages/EmployeePayments.jsx` or protected files outside a valid repair window.
- External delivery and reminder flags remain OFF.
- No production data or live Drive mutation.


---

## Daily update — 23 December 2026 (current main refresh)

**Main:** `710f0e598eb5fb905b2fde6cd5bfe870de582802` — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/710f0e598eb5fb905b2fde6cd5bfe870de582802

| Work | Status | Head / merge SHA | Evidence / next action |
|---|---|---|---|
| #1467 external form delivery | MERGED | `337c490ad1f19e9735b4e16302e165590da1f8eb` | PR head `6db6fa5aae19f0e7d21499328c9290a4de165aad`; 39 success, 16 conditional skips, 0 failures/pending; acceptance #51246189812 and register #51246190891 passed. Flags remain OFF. |
| #1543 request policy | MERGED | `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` | Policy only; no general Gateway/UI/destination acceptance. |
| #1546 folder/form authorisation | MERGED | `d4508e6d0496b382bae13a027a5142713d094a6e` | Dedicated suite 10/10; full PR workflow set 42 success, 16 conditional skips, 0 failures/pending. |
| #1545 assurance correction | MERGED | `710f0e598eb5fb905b2fde6cd5bfe870de582802` | Consolidated register #51251662956: 56 suites, 56 pass, 0 fail. |
| #1547 requests Gateway | OPEN | `a37c428008c2814c6e5b91337ded435a5b9dccf5` | CI in progress; no merge/deploy. |
| #1548 requests UI | OPEN | `8517ae558db4bc2aad1d53331bc58c89e045ccd0` | CI in progress; depends on #1547 API availability. |
| Requests destination | NOT ACCEPTED | branch `feat/requests-authorisation-destination-20261223` | Must connect approved request to existing document issuance, My Documents and register paths; not yet a PR. |
| Current-main register | PASS | main `710f0e598eb5fb905b2fde6cd5bfe870de582802` | Run #51250721781: 56 suites pass, 0 fail, register count 0. |
| Gateway production deployment | BLOCKED | run #51250721725 | Cloudflare cron trigger limit `10072`; out-of-scope account capacity/settings required. |
| Google Drive Gateway deployment | BLOCKED | run #51250721853 | Missing bundler dependencies: pdf-lib, jszip, fast-xml-parser, jose, unpdf. Repair repository dependency/build context. |

### Preserved controls
- Both external delivery and reminder flags remain OFF.
- No production login, authenticated production E2E, or live request/Drive mutation.
- No changes to GitHub settings, branch protection, secrets, accounts, or external service settings.
- No check or guard weakened, skipped or bypassed.
- Deadline remains 30 December 2026; if destination integration or required checks remain blocked by 28 December, record the exact blocker and cut breadth first.


---

## Daily update — 23 December 2026 (forms and selection-roller work)

**Verified main head:** \`b9259ab76a39b6bef7556bb9e2e0484992740da8\` — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/b9259ab76a39b6bef7556bb9e2e0484992740da8

| Work | Status | Current evidence / next action |
|---|---|---|
| #1547 request Gateway | FIX PASS PUSHED; CI RUNNING | \`f58334dcbe38316e0e2bcc3448a5c178aea58d4c\`; persists document type/fields and records the ED decision UID in the issuance mirror. |
| #1548 request UI | OPEN — NOT READY | UI check \`IRPA Document Governance Stage 2 CI\` was cancelled; form declaration and initiator review still need integration. |
| #1550 destination | FIX PASS PUSHED; CI RUNNING | \`485746bf54ebd503d0ec3d84771a5ffd071d2c66\`; test fixtures now provide the required linked PO and recorded ED decision evidence. |
| Shared selection roller | IMPLEMENTATION BRANCH CREATED | New unregistered shared utility path \`src/selection/\` avoids touching protected \`src/components/\`; adoption still requires one portal PR at a time and portal-register updates. |
| Forms inventory and delivery | IN PROGRESS | Existing staff/document/organisational workflows are being audited against the merged catalogue; catalogue entries are not treated as proof of operational delivery. |

### Preserved controls
- No production login or authenticated production E2E; use TRIAL fixtures and emulators only.
- No Firestore rules, secrets, GitHub settings, branch protection, accounts or external service settings changed.
- No check or guard weakened, skipped or bypassed.
- External delivery flags remain OFF.
- No production data or live Drive mutation.
- Shared component adoption will not touch a protected portal file without its exact repair-window scope.
