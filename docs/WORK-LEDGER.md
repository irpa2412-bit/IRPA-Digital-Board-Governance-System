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
- Status: documentation, gate descriptions and classification tests in progress; stamp session enforcement and full test validation remain outstanding.


## 2026-12-14 — owner-approved PR #1179 repair-window renewal

- Owner approval: Daniel Mollel, written confirmation received 14 December 2026 at 2026-12-14T08:25:11Z; exact command posted as a top-level owner comment on PR #1179 (comment ID 7692261660).
- Renewed record: `docs/portal-protection/windows/board-members-portal.json` only — Board Members Portal shared `src/App.jsx` owner window, because the PR #1179 protection failure named this record.
- New expiry: **2026-12-17T08:25:11Z** (72 hours from approval). Existing scope, gates, lock tests, inactivity/warning behavior and prohibited-change boundaries are preserved.
- PR coverage: #1179 only. PR #1180 had no protection check naming this record at the time of inspection; no comment or record change was made for #1180.


## 2026-12-14 — eight owner-approved PR #1179 repair-window renewals

- Owner approval: Daniel Mollel's written approval on 14 December 2026 authorises all eight standard 72-hour renewals, preserving each existing scope, gate, lock test and prohibited-change boundary. Exact owner comments were posted individually on PR #1179; each renewal workflow completed successfully before the next comment was posted.
- Protected file context: shared `src/App.jsx` access-gate binding; no protection policy, 72-hour rule, lock test or prohibited-change boundary was altered.
- Renewals on PR #1179 (each expires exactly 72 hours after its recorded workflow timestamp):
  - Board Members Portal — expires **2026-12-17T08:41:32.877Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692617756).
  - Communication and Media Portal — expires **2026-12-17T08:42:02.290Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692639696).
  - GIS Mapping — expires **2026-12-17T08:42:25.170Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692650858).
  - Grants Intelligence and Funding Opportunities Portal — expires **2026-12-17T08:42:44.817Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692658783).
  - Invitation Portal — expires **2026-12-17T08:43:07.888Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692667159).
  - Meeting Portal — expires **2026-12-17T08:43:30.112Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692675875).
  - Members and Employees Portal — expires **2026-12-17T08:43:52.267Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692684060).
  - Signature Portal — expires **2026-12-17T08:44:12.972Z** — [owner comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692692048).
- Each renewal workflow reported success and the corresponding window JSON was read back from `feat/role-separation`. The workflow commits were serialized on PR #1179; the seven early concurrent comments were cancelled by GitHub's concurrency handling and were re-posted sequentially after the preceding renewal completed. No window was omitted.
- No merge or deployment is recorded by this entry; CI validation remains pending.
