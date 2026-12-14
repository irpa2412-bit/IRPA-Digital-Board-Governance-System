# IRPA-DBGS Work Ledger

This file was not present on `main` when the authorised queue began on 2026-12-14. It is being established in the first queue PR.

| Queue item | PR | Status | Merge commit | Worker version ID | Next |
| Role separation — six owner decisions | [#1179](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179) | Open; build syntax fixes pushed; server-side decision enforcement outstanding; not mergeable | Pending | Pending | Owner name/title task on `feat/owner-name-title` |
|---|---:|---|---|---|---|
| INK — light-blue stamp ink | [#1178](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1178) | Open; required checks running; fixes will be pushed until green | Pending | Pending | B1 — non-destructive PDF stamp module |
| B1 — versioned PDF stamp module | Pending | Not started | Pending | Pending | B2 — DOCX stamp module |
| B2 — Word stamp module | Pending | Not started | Pending | Pending | PR-C — Signature Portal stamp UI |
| PR-C — Signature Portal stamp UI | Pending | Not started | Pending | Pending | PR-A — dedicated Word signing |
| PR-A — Word signing workflow | Pending | Not started | Pending | Pending | FLAG PR — prepare only, do not merge |
| FLAG PR — module enablement | Pending | Not started; must remain unmerged and flags OFF | N/A | N/A | Await explicit owner approval |

## 2026-12-14 role-separation owner decisions

- Owner's six written decisions are recorded in `docs/ROLE-SEPARATION.md` as approved on 14 Dec 2026.
- Access removals are enumerated there and must be isolated in separate revertible commits.
- Finance action labels and stage boundaries are recorded exactly; no finance action has yet been changed.
- PR #1179 initial build failures were corrected in two syntax-only commits (`41f843c8`, `d924e47f`).
- The portal-protection check then failed because `src/App.jsx` and a Meeting Room marker were combined; the Meeting Room marker and its generated-matrix entry were removed from this shared PR in separate cleanup commits (`a3505ca1`, `0cdd84ce`, `94860888`). Meeting-specific enforcement remains a separate server-side follow-up; the owner decision is documented but not yet implemented there.
- Owner decisions were recorded in `66e7db2f`; this is documentation only. No finance action names have been changed. No merge or deployment has occurred.

## Standing invariants

- No Firestore rules deployment; rules changes are diff-only.
- No secrets read or changed; no variable changes except pipeline-managed `GIT_SHA`.
- No record deletion. Stamp and Word modules expose no delete capability.
- No changes to PDF email-link signing, removed review gate, link rules, completion, or My Documents delivery.
- All feature flags remain OFF. No paid or third-party services.
- Existing TRIAL fixtures remain untouched.
- Stamp authority is enforced server-side by importing the corrected ED check; modules must not duplicate role logic.


## 2026-12-14 — ED / Board Secretary role separation

- Branch: `feat/role-separation` from `main`.
- Read-only inventory: `docs/ROLE-SEPARATION.md`; generated code capability matrix: `docs/ROLE-SEPARATION-CODE-MATRIX.md` and `config/role-separation-capabilities.json`.
- Gate wording: exact ED and BS office definitions are displayed on the access authority gate and Authorized user - access categories card.
- Cross-authority cases are recorded as **needs decision**; no existing access has been removed.
- Status: gate descriptions, server-owned authority sessions, ESIGN_DO strongly consistent session storage, ED-only stamp session enforcement, and regression tests implemented. Cross-authority Archives, Governance Documents, finance, meeting and dashboard restrictions remain documented only.


## 2026-12-14 — owner-approved PR #1179 repair-window renewals

- Owner: Daniel Mollel, via owner account `irpa2412-bit`. The commands below were posted as top-level owner comments on PR #1179 and processed by the portal-protection renewal workflow.
- **Board Members Portal** — exact command at comment [#7692261660](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692261660), followed by the owner's repeat command at [#7692617756](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692617756). Latest processed renewal: opened **2026-12-14T08:41:32.877Z**, expires **2026-12-17T08:41:32.877Z**.
- **Signature Portal** — exact owner command at [#7692632740](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692632740). Opened **2026-12-14T08:41:43.461Z**, expires **2026-12-17T08:41:43.461Z**.
- **Communication and Media Portal** — exact owner command at [#7692639696](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692639696). Opened **2026-12-14T08:42:02.290Z**, expires **2026-12-17T08:42:02.290Z**.
- Changed window records only: `docs/portal-protection/windows/board-members-portal.json`, `docs/portal-protection/windows/signature-portal.json`, and `docs/portal-protection/windows/communication-and-media-portal.json`. Existing scopes, gates, lock tests and prohibited-change boundaries were preserved. No other portal window was changed.
- PR coverage: **#1179 only**. PR #1180 had no protection check naming these records; no renewal command was posted there.
- Contract probe [run #49246033019](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49246033019) passed the PDF email-link signing contract, stamp suite (including the ESIGN_DO session-switch regression), and dispatcher contracts. Result is recorded in `docs/probe/pr1179/result.json`.
- The full root-suite run on source commit `b621a579` exposed one stale string assertion in `tests/authority-selection-gate.test.mjs`; this commit updates it to assert the current server-session-only flow and absence of the obsolete local fallback.
- PR #1179 remains unmerged. No production deployment or read-only production probe has run.


## 2026-12-14 — PR #1179 diagnostic evidence and selector binding

- Diagnostic commit \`7705f9f25c0d6e7b4cd90d8f7db48a9eb2cb60ab\` was pushed by the PR 1179 contract-probe workflow and changed \`docs/probe/pr1179/result.json\` only. The contract-probe workflow is now read-only and uploads its suite outcomes as a GitHub Actions artifact instead of committing to the PR branch.
- A second browser-diagnostic commit \`ccd46765bdfb2414a36bef0e0f8563e13d521605\` was pushed by the Authenticated Cross-Portal Browser Fixture job, changing \`docs/test-evidence/authenticated-browser-failures.md\`. That workflow already uploads the failure report, traces and screenshots as an artifact; its PR-branch commit step is removed and its repository permission is read-only.
- The earlier \`d554185\` App version called \`selectAccessAuthoritySession(role)\` without importing the symbol. Commit \`c740b736\` restores the named import from \`src/firebase/data.js\`, where the function is exported. A regression assertion now checks the import, export and call path; the PR build verifies module resolution.
- Commit \`f30c6141\` adds \`// @role-capability generic-signing-and-email-link\` to \`drive-gateway/src/signing.mjs\`; it is a comment-only marker change with no executable signing-code changes.
- The Meeting Portal isolated-browser guard rejects unrelated role-separation, authority-session, stamp, capability-manifest and portal-protection files in this PR. The guard remains unchanged; this is an isolation-scope failure, not a basis to bypass the guard.
