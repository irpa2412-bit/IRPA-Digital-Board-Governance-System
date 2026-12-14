# IRPA-DBGS Work Ledger

This file was not present on `main` when the authorised queue began on 2026-12-14. It is being established in the first queue PR.

| Queue item | PR | Status | Merge commit | Worker version ID | Next |
|---|---:|---|---|---|---|
| Role separation — six owner decisions | [#1179](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179) | Merged; Gateway and frontend deployments verified; read-only stamp prod-check pending | c9e1fca18260ed20218f04dcfcd93b45f124e2c4 | 635a8a4e-ac99-494b-b75c-1c3a44da9102 | Follow-up #1183; reopen #1181 after browser rerun |
| Role separation follow-up | [#1183](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1183) | Open; one commit; contract-probe passed; authenticated-browser rerun pending | Pending | — (no deployment) | Reopen #1181 against main; do not merge |

| INK — light-blue stamp ink | [#1178](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1178) | Merged; required checks green; included in verified frontend build | 2524aaf1042daed1cec93b268210b0fdf6df84e5 | f4a83e74-6868-48ae-b358-fc91f6c6346b | B1 — versioned PDF stamp module |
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
- Owner decisions were recorded in `66e7db2f`; this is documentation only. No finance action names have been changed. PR #1179 was subsequently merged; see the production record below.

## Standing invariants

- No Firestore rules deployment; rules changes are diff-only.
- No secret values were read or changed. The narrow deployment used pipeline-managed `GIT_SHA` and the validated document-pathway release values. A separate broad Gateway workflow was automatically triggered by the merge push and redeployed its declared configuration; exact before/after variable deltas were not captured, so this execution cannot certify a GIT_SHA-only variable delta.
- No record deletion. Stamp and Word modules expose no delete capability.
- No changes to PDF email-link signing, removed review gate, link rules, completion, or My Documents delivery.
- No feature-module flag was manually enabled in this follow-up. Production health reports the existing document-pathway release as V2=true, mode=all-users, canaryCount=0. The automatically triggered broad Gateway workflow also explicitly reasserted its declared auth/cutover variables. No paid or third-party services.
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
- At the time of this renewal entry, PR #1179 was still open and unmerged; see the subsequent merge and deployment record below.

## 2026-12-14 — PR #1179 diagnostic evidence and selector binding

- Diagnostic commit \`7705f9f25c0d6e7b4cd90d8f7db48a9eb2cb60ab\` was pushed by the PR 1179 contract-probe workflow and changed \`docs/probe/pr1179/result.json\` only. The contract-probe workflow is now read-only and uploads its suite outcomes as a GitHub Actions artifact instead of committing to the PR branch.
- A second browser-diagnostic commit \`ccd46765bdfb2414a36bef0e0f8563e13d521605\` was pushed by the Authenticated Cross-Portal Browser Fixture job, changing \`docs/test-evidence/authenticated-browser-failures.md\`. That workflow already uploads the failure report, traces and screenshots as an artifact; its PR-branch commit step is removed and its repository permission is read-only.
- The earlier \`d554185\` App version called \`selectAccessAuthoritySession(role)\` without importing the symbol. Commit \`c740b736\` restores the named import from \`src/firebase/data.js\`, where the function is exported. A regression assertion now checks the import, export and call path; the PR build verifies module resolution.
- Commit \`f30c6141\` adds \`// @role-capability generic-signing-and-email-link\` to \`drive-gateway/src/signing.mjs\`; it is a comment-only marker change with no executable signing-code changes.
- The Meeting Portal isolated-browser guard rejects unrelated role-separation, authority-session, stamp, capability-manifest and portal-protection files in this PR. The guard remains unchanged; this is an isolation-scope failure, not a basis to bypass the guard.


## 2026-12-14 — PR #1179 merge and production deployment verification

- PR [#1179](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179) was merged at **2026-12-14T09:35:08Z**. Merge commit: `c9e1fca18260ed20218f04dcfcd93b45f124e2c4`.
- Narrow No Secret Sync Gateway deployment [run #49255739433](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49255739433) completed successfully. Production health returned HTTP 200 with `ok=true`, commit `c9e1fca18260ed20218f04dcfcd93b45f124e2c4`, document pathway V2=true, mode=`all-users`, canaryCount=0. Its deployed Worker version was `805fac90-f3ac-435e-9c86-0b581a74d7c0`.
- The additive TRIAL document-pathway canary passed upload/list/open/download and five category-refusal checks. New canary document ID: `SDP-0c854388587644b69458bb85`; existing fixture records were not edited or deleted.
- Frontend deployment [run #49255738662](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49255738662) completed successfully. Live HTML build stamp: `c9e1fca18260ed20218f04dcfcd93b45f124e2c4`; UTC build time: `2026-12-14T09:36:23Z`. All eight emitted assets matched the build output; frontend health returned `ok=true`. Frontend Worker version: `f4a83e74-6868-48ae-b358-fc91f6c6346b`.
- **Automatic broad-workflow deviation:** the merge push also triggered [Deploy IRPA Google Drive Gateway run #49255739367](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49255739367), without a manual dispatch by this operator. It completed successfully and deployed Gateway version `635a8a4e-ac99-494b-b75c-1c3a44da9102` (deployment `60d8b67a-7699-4ef8-8d10-8dd40ccb8634`). Its workflow explicitly supplied `ESIGN_MODULE_ENABLED=true`, `CLOUDFLARE_AUTH_FUNCTIONS_ENABLED=true`, `IRPA_PRODUCTION_CUTOVER=true` and document-pathway release values. No secret values were printed; the exact before/after variable delta was not captured.
- The stamp-specific read-only production check remains **not run**. The available GitHub connection has no workflow-dispatch operation; the existing push-trigger path for that check also matches the broad Gateway deployment workflow. No trigger commit was made, to avoid intentionally starting that broad workflow.
- Authenticated-browser rerun is assigned to the follow-up PR. The prior cancelled run's CORS failure was caused by test origin `http://127.0.0.1:4174` receiving the production Gateway's restricted CORS response. The follow-up uses a same-origin local Vite preview proxy to the Gateway; production CORS allowlist is unchanged.

## 2026-12-14 — PR #1179 release verification (owner-confirmed identifiers)

- PR #1179 merge commit: `c9e1fca18260ed20218f04dcfcd93b45f124e2c4`.
- Narrow Gateway deployment Worker version: `805fac90-f3ac-435e-9c86-0b581a74d7c0` (run [#49255739433](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49255739433)). The merge push also triggered the separate broad Gateway workflow, which deployed Worker version `635a8a4e-ac99-494b-b75c-1c3a44da9102` (run [#49255739367](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49255739367)); it was not manually started for this release.
- Frontend Worker version: `f4a83e74-6868-48ae-b358-fc91f6c6346b` (run [#49255738662](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49255738662)). Live web build stamp: `c9e1fca18260ed20218f04dcfcd93b45f124e2c4`.
- Production health: Gateway and frontend HTTP 200; Gateway `ok=true`; frontend `ok=true`. The stamp-specific read-only prod-check remains **NOT RUN**: the connected GitHub actions do not expose workflow dispatch, and its push trigger shares a commit path with the broad Gateway deployment. No trigger commit was made because that would intentionally start the broad deployment.
- The `d554185` App change was comment-only. The substantive access-gate symbol binding and ED/Board Secretary office descriptions were introduced in earlier commits. The repair-window renewals were owner-approved on 14 Dec 2026.
- Meeting Portal isolation guard fails by design on role-separation PRs because they change non-meeting paths; it is not a required check. The guard was not weakened, disabled or bypassed, and no Meeting Portal source file was changed by #1179.
- The document-pathway V2 release value reported by production health is separate from the feature-module flags; this follow-up does not enable any feature-module flag.

## 2026-12-14 — PR #1183 merge and stamp upload UI defect

- PR [#1183](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1183) was merged at **2026-12-14T10:49:16Z**. Merge commit: `850c3c8183f938088c753ca1bfe8b8bfee37579c`.
- Authenticated-browser run [#49264641440](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49264641440) completed with **27 failed and 54 passed**. The Administrative Directory category tests passed. The stamp upload panel failed because `manageStamp()` called `saveStampInk(uploadedFile)` although `uploadedFile` was not defined. The upload request and stored-image refresh reached the fixture; the undefined reference prevented the expected success UI.
- The focused correction is on branch `fix/stamp-upload-undefined-reference-20261214`: commit `e302e590ba3fa8706ce71bf017c91c653e0a5552` removes the redundant undefined-variable call. `loadStampImage()` already persists the derived ink image when the Gateway response does not report a saved ink derivative; if it reports one saved, no second save is needed.
- Regression coverage is added in commit `c5988ff9d2240e28d22fe1d17ff35383d0712225`: the upload handler must refresh the stored image and must not reference `uploadedFile` or call the separate ink-settings save path.
- The correction has not yet been merged or deployed. Do not report the stamp panel as fixed in production until the PR checks, merge, frontend deployment, and live build stamp are verified.
- The stamp-specific production read-only probe and PR-comment step were skipped by the owner's 14 Dec decision. No Gateway CORS allowlist, Firestore rules, secrets, Worker variables, or feature-module flags were changed.
