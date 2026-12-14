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

- Owner: Daniel Mollel, via owner account `irpa2412-bit`. Owner-authored commands were posted as top-level comments on PR #1179 and processed by the portal-protection renewal workflow.
- The eight affected shared-`src/App.jsx` portal-owner windows were renewed; each retained its existing scope, gates, lock tests and prohibited-change boundaries. No unrelated portal window was changed.
- **Board Members Portal** — comments [#7692261660](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692261660) and [#7692617756](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692617756); latest expiry **2026-12-17T08:41:32.877Z**.
- **Communication and Media Portal** — latest comment [#7692639696](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692639696); expiry **2026-12-17T08:42:02.290Z**.
- **GIS Mapping** — latest comment [#7692650858](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692650858); expiry **2026-12-17T08:42:25.170Z**.
- **Grants Intelligence and Funding Opportunities Portal** — latest comment [#7692658783](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692658783); expiry **2026-12-17T08:42:44.817Z**.
- **Invitation Portal** — latest comment [#7692667159](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692667159); expiry **2026-12-17T08:43:07.888Z**.
- **Meeting Portal** — latest comment [#7692675875](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692675875); expiry **2026-12-17T08:43:30.112Z**.
- **Members and Employees Portal** — latest comment [#7692684060](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692684060); expiry **2026-12-17T08:43:52.267Z**.
- **Signature Portal** — latest comment [#7692692048](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692692048); expiry **2026-12-17T08:44:12.972Z**.
- Window files renewed: `docs/portal-protection/windows/board-members-portal.json`, `communication-and-media-portal.json`, `gis-mapping.json`, `grants-intelligence-and-funding-opportunities-portal.json`, `invitation-portal.json`, `meeting-portal.json`, `members-and-employees-portal.json`, and `signature-portal.json`. The corresponding owner change-record files and `docs/approvals.md` preserve the approval trail.
- PR coverage: **#1179 only**. No renewal comment was posted on PR #1180 because its protection checks did not name these records.
- Contract probe [run #49246033019](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49246033019) passed the PDF email-link signing contract, ESIGN_DO-backed stamp/session tests, and dispatcher contracts; result is in `docs/probe/pr1179/result.json`.
- PR #1179 remains unmerged. No production deployment or read-only production probe has run.

## 2026-12-14 — PR #1179 diagnostic evidence and selector binding

- Diagnostic commit \`7705f9f25c0d6e7b4cd90d8f7db48a9eb2cb60ab\` was pushed by the PR 1179 contract-probe workflow and changed \`docs/probe/pr1179/result.json\` only. The contract-probe workflow is now read-only and uploads its suite outcomes as a GitHub Actions artifact instead of committing to the PR branch.
- A second browser-diagnostic commit \`ccd46765bdfb2414a36bef0e0f8563e13d521605\` was pushed by the Authenticated Cross-Portal Browser Fixture job, changing \`docs/test-evidence/authenticated-browser-failures.md\`. That workflow already uploads the failure report, traces and screenshots as an artifact; its PR-branch commit step is removed and its repository permission is read-only.
- The earlier \`d554185\` App version called \`selectAccessAuthoritySession(role)\` without importing the symbol. Commit \`c740b736\` restores the named import from \`src/firebase/data.js\`, where the function is exported. A regression assertion now checks the import, export and call path; the PR build verifies module resolution.
- Commit \`f30c6141\` adds \`// @role-capability generic-signing-and-email-link\` to \`drive-gateway/src/signing.mjs\`; it is a comment-only marker change with no executable signing-code changes.
- The Meeting Portal isolated-browser guard rejects unrelated role-separation, authority-session, stamp, capability-manifest and portal-protection files in this PR. The guard remains unchanged; this is an isolation-scope failure, not a basis to bypass the guard.


## 2026-12-14 — Documents module foundation

- Branch: `feat/documents-20261214`, based on `c9e1fca18260ed20218f04dcfcd93b45f124e2c4`.
- Added `src/documents/documentRegistry.mjs` with the ten requested document types, portal destinations, type prefixes, registration-number policy (`00NGO/R/5491`), and procurement/donor workflow relationships.
- Added `tests/document-registry.test.mjs` and `test:document-registry` script covering type completeness, portal routing, registration number policy, workflow order, and designated-recipient/authority visibility policy.
- Important: the visibility helper is a client-side hint only. Server-side Gateway enforcement, UID allocation, document persistence, rendering, stamp/signature integration and portal UI wiring remain outstanding; no production capability is enabled by this foundation commit.
