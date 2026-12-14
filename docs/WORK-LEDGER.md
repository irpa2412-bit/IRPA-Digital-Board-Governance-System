# IRPA-DBGS Work Ledger

This file was not present on `main` when the authorised queue began on 2026-12-14. It is being established in the first queue PR.

| Queue item | PR | Status | Merge commit | Worker version ID | Next |
|---|---:|---|---|---|---|
| INK — light-blue stamp ink | [#1178](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1178) | Merged | `2524aaf1042daed1cec93b268210b0fdf6df84e5` | Not redeployed by this amendment | B1 — non-destructive PDF stamp module |
| B1 — versioned PDF stamp module | Pending; session-authority amendment branch `fix/stamp-ed-session-authority` | In progress; PR and required checks pending | Pending | Pending | B2 — DOCX stamp module |
| B2 — Word stamp module | Pending | Not started | Pending | Pending | PR-C — Signature Portal stamp UI |
| PR-C — Signature Portal stamp UI | Pending | Not started | Pending | Pending | PR-A — dedicated Word signing |
| PR-A — Word signing workflow | Pending | Not started | Pending | Pending | FLAG PR — prepare only, do not merge |
| FLAG PR — module enablement | Pending | Not started; must remain unmerged and flags OFF | N/A | N/A | Await explicit owner approval |


## Written amendment — 2026-12-14: ED-only stamp session authority

Applies to queue items B1, B2, PR-C and every existing stamp route (apply, remove, versions, preview, upload, enable and disable).

- Access requires BOTH the corrected, imported PR #1172 Executive Director account-role check AND the Executive Director authority selected for the current session at the existing access-authority gate.
- A different selected authority, including Board Secretary, must receive HTTP 403 with `STAMP_ED_AUTHORITY_REQUIRED` and a structured denial audit event. A missing session authority must be blocked with `Select your access authority first.`
- The current selection is registered in the existing `DRIVE_KV` binding, scoped by authenticated UID and a session-only identifier with an eight-hour expiry. Changing the gate selection invalidates the previous session selection before the new one is verified; stamp routes read the server-held selection on every action.
- The stamp UI derives visibility only from the current `selectedAuthority`; no authority selector or substitute authority is added to stamp controls. Switching the gate selection updates server session state before the client changes the active authority.
- Board Secretary-only, member-only, employee-only and unselected sessions remain denied. No alternative authority is offered or substituted.
- Every stamp PR gate must run the session-authority tests, existing stamp tests, and PDF email-link signing contract suite.
- This amendment changes no Firestore rules, secrets, environment variables, feature flags, signing/delivery logic, or TRIAL fixtures. The existing module feature flags remain OFF. No production deployment is authorized by this amendment.

## Standing invariants

- No Firestore rules deployment; rules changes are diff-only.
- No secrets read or changed; no variable changes except pipeline-managed `GIT_SHA`.
- No record deletion. Stamp and Word modules expose no delete capability.
- No changes to PDF email-link signing, removed review gate, link rules, completion, or My Documents delivery.
- All feature flags remain OFF. No paid or third-party services.
- Existing TRIAL fixtures remain untouched.
- Stamp authority is enforced server-side by importing the corrected ED check; modules must not duplicate role logic.


## PR #1180 — one-time shared src/App.jsx repair-window renewal

- Owner approval: Daniel Mollel, written approval received 14 December 2026 at 2026-12-14T04:08:52Z.
- Scope: only the eight existing portal repair-window files named by the failing shared-file protection check; no portal Change Record, portal register, policy, workflow, or other protection record was changed.
- Windows renewed: Board Members Portal; Communication and Media Portal; GIS Mapping; Grants Intelligence and Funding Opportunities Portal; Invitation Portal; Meeting Portal; Members and Employees Portal; Signature Portal.
- PR: [#1180](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1180).
- New expiry for all eight windows: **2026-12-17T04:08:52Z (17 December 2026, 04:08:52 UTC)**; automatic expiry remains governed by the unchanged standard 72-hour rule.
- Existing window scopes, lock tests, prohibited-change boundaries and 72-hour policy are unchanged. The only permitted src/App.jsx edit remains the access-gate binding for the session authority already in PR #1180.
