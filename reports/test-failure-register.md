# Consolidated Test Failure Register — 2026-12-24

Scope: IRPA-DBGS PR #1580. Base: `a570958605e807c11329d9e2664b94cc219a89a5`.
Latest recorded repair commits: `ebf8416727afa1613eb3539fd9e0fa6b785effba` (shared dependency coverage) and `6e3fa1b4ad498dcc03873c1c428b2848b3d9bd70` (complete changed-file declaration). D49-F05 test correction: `82e108916fd6fce2ff168aa9ecc5ca46f386c734`.

## D49 tests reported failing on main and #1580

The owner reported D49-F05, F06, F07, F08, F10, F11 and F12 as failing on both main and #1580. The exact command `node --test drive-gateway/tests/staff-form-workflow-*.test.mjs tests/system-forms-d49-contract.test.mjs` has not yet been executed as a standalone run; classifications below are from source inspection, not a claimed test execution.

| Test | Classification | Evidence / reason | Final result |
|---|---|---|---|
| D49-F05 — missing declaration rejected server-side | STALE TEST ASSERTION | `SIGNATURE_DECLARATION_REQUIRED` is correctly thrown by `src/authorization/signaturePrerequisiteDeclaration.mjs`, which the Gateway router imports and calls. The old contract test searched only the router source, so it looked in the wrong module. The assertion now checks the policy module and the Gateway call site. | Test corrected in #1580 commit `82e1089`; execution pending. |
| D49-F06 — Finance-owned Funds Availability fields not applicant-editable | DEFECT | `formExecutionRegistry.mjs` and `EmployeePayments.jsx` do not currently define/enforce the required `fieldOwner` / `editableByStage` metadata for this staff-form projection. | OPEN — not fixed; release blocked. |
| D49-F07 — department-owned later-stage fields visible initially and stage-editable | DEFECT | The staff form registry/UI/Gateway route do not currently implement the required `visibleFromStart`, `fieldOwner` and stage-specific edit enforcement. | OPEN — not fixed; release blocked. |
| D49-F08 — authorising office and eligible officer bound to route | DEFECT | The staff form UI and Gateway request route do not currently capture and validate `authorisingOffice` and `authorisingOfficerUid` against the eligible institutional authority. | OPEN — not fixed; release blocked. |
| D49-F10 — authorisation leads to verified signature completion and issuance | DEFECT | The staff-form route has no verified Signature Gateway envelope completion-to-issuance integration. Finance completion is not equivalent to a verified signature or document issuance. | OPEN — not fixed; release blocked. |
| D49-F11 — completed issued form filed in requester My Documents | DEFECT | The staff-form route does not currently perform the required requester-owned My Documents filing operation or record a successful filing result. | OPEN — not fixed; release blocked. |
| D49-F12 — requester completion notification after issuance | DEFECT | The staff-form route does not currently issue a completion notification after confirmed issuance. | OPEN — not fixed; release blocked. |

## Verified CI failures

| Run / check | Failed test or check | Failure reason | Final result |
|---|---|---|---|
| [Run 51520535723](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51520535723) — Consolidated Test Failure Register | `tests/working-relationship-portal-integration.test.mjs`: shared dependency coverage | Members and Employees Portal active Change Record omitted `src/App.jsx`. | Corrected in #1580 commit `ebf8416`; awaiting rerun. |
| [Run 51521214209](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51521214209) — Firebase-free governance migration checks | `test:working-relationship-portal-integration` / build-and-regression | Same Change Record omission of `src/App.jsx`. | Corrected in #1580 commit `ebf8416`; awaiting rerun. |
| [Run 51521018204](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51521018204) — IRPA Security Baseline Gate | `portal-protection-check` | Change Record did not list all changed protected files: the Members and Employees Portal record, repair-window file, and `src/pages/EmployeePayments.jsx`. | Corrected in #1580 commit `6e3fa1b`; awaiting rerun. |
| [Run 51521018511](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51521018511) — Firebase Functions Entrypoint Integrity Test | `portal-protection-check` | Same incomplete Change Record file declaration. | Corrected in #1580 commit `6e3fa1b`; awaiting rerun. |

## Execution and release status

- The requested standalone Node test command still requires an explicit CI execution and result link.
- The latest #1580 CI run triggered by commit `6e3fa1b` is in progress; no pass is claimed.
- D49-F06/F07/F08/F10/F11/F12 remain unresolved defects.
- No Firestore rules were changed or deployed. External-delivery flags remain OFF.
- #1580 must not merge while any listed D49 defect or required check remains unresolved.
- This register is the consolidated record for the failures identified above; update it after the next complete run with every new failure and its final result.

## Additional verified workflow failures and repair record

| Run / check | Exact failure | Cause | Repair / current state |
|---|---|---|---|
| [Run 51520772957](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51520772957) — Firebase Functions Entrypoint Integrity Test; [run 51520773082](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51520773082) — IRPA Security Baseline Gate | `portal-protection-check`: “Protected changes must be split into one-portal PRs; multi-portal changes are blocked.” The affected list contained eight portals. | The owner-renewal workflow also changed shared `docs/approvals.md`, making the Members and Employees repair appear to touch all eight portals. | Restored `docs/approvals.md` to the main-branch version. The subsequent guard run scoped the PR to Members and Employees only. |
| [Run 51521018204](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51521018204) — IRPA Security Baseline Gate | `portal-protection-check`: Change Record omitted the changed Members and Employees record, repair-window file, and `src/pages/EmployeePayments.jsx`. | The new amendment's `files` list did not enumerate every changed protected path. | Added all seven changed protected paths to the Change Record and repair-window scope. The later security-baseline run passed its policy check. |
| [Run 51521214209](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51521214209) — Firebase-free governance migration checks | `tests/working-relationship-portal-integration.test.mjs:59`: Members and Employees Change Record omitted `src/App.jsx`. | The repair amendment replaced, rather than preserved, the pre-existing shared application-shell authorization record. | Restored the original active amendment and cumulatively added the staff repair files. The subsequent portal guard and security-baseline run passed. |
| [Run 51521831748](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51521831748) — Consolidated Test Failure Register | Run cancelled before suite execution completed. | A bot-authored D49-F05 contract-test correction updated the PR head while this run was active; no completed register was produced for that head. | Rerun required on the current PR head before any pass can be claimed. |

## Scope and unresolved D49 findings

D49-F05 was corrected to assert the shared declaration-policy module and the Gateway call site in commit `82e108916fd6fce2ff168aa9ecc5ca46f386c734`; execution on the current PR head remains pending.

D49-F06, F07, F08, F10, F11 and F12 are source-inspection findings recorded above, not yet verified as failing assertions in a completed current-head test run. They concern Finance/department-owned field metadata, authorising-office/officer binding, verified signature-to-issuance integration, requester My Documents filing and completion notification. They are outside the currently recorded declaration/cancellation repair scope; do not silently broaden this PR to implement them. If the current test run confirms they are required blockers, hold merge for explicit scope direction.



## Post-merge verification — main `ff957d0e3f156976dcbc67388f63e7f52b9ca2cc` (2026-12-24)

This section supersedes the earlier statement that F10–F12 were merely outside the declaration repair scope. PR #1580 changed the D49 contract to assert that staff-form signing, issuance, My Documents filing and requester notification are absent. That is contrary to the original F10–F12 requirements and is a PR-caused regression. The tests must assert the required positive lifecycle and end-to-end ordering; do not delete the coverage.

| Run / check | Exact failing reason | Expected vs actual | Cause class | First seen on main? | Owning portal | Result / production impact |
|---|---|---|---|---|---|---|
| [Gateway production deploy run 51608678311](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51608678311/job/159515172679) | Preflight stopped on existing production binding `EXTERNAL_FORM_DO` (`durable_object_namespace`): the release config would not reproduce this unmanaged binding. | Expected: preserve every existing production resource binding before deployment. Actual: deployment preflight failed. The failure handler then deployed a rollback Worker version `e79d4f8f-ff2f-4c50-b3e4-6d6e3c2cece1`; the emitted binding list did not include `EXTERNAL_FORM_DO`. | DEFECT | Yes | Google Drive Gateway / External Forms | Production configuration was changed by the automatic rollback deployment. External delivery remains OFF, but the missing binding is a latent production risk and requires owner-directed inspection/restoration. No deployment or binding change was made in this repair turn. |
| [ED PDF/DOCX stamping run 51608991673](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51608991673/job/159516229850) | Production canary stopped at `PDF_ISSUED_ATTACHMENT_HTTP_400`: “A matching Excel workbook is required for every Finance Document.” The canary issued a `DONOR_FINANCIAL_REPORT` Finance document and attached only a PDF, so the PDF/DOCX stamp/remove assertions were never reached. | Expected: a complete Finance-document fixture with its matching workbook, followed by PDF and DOCX stamp/remove/hash assertions. Actual: fixture setup rejected the PDF-only attachment. | DEFECT | Yes | Document Governance / ED document stamping | Does not establish that the stamping implementation itself failed; it establishes that the canary fixture is invalid for this document type. Cleanup is implemented in the script's finally block, but this log excerpt does not independently prove every cleanup operation succeeded. |
| [Issued Drive PDF SHA-256 run 51608991545](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51608991545/job/159516229486) | Read-only storage-reference dry run received Drive HTTP 404 for 12 issued-document records. Summary: eligible 0, migrated 0, failed 12. | Expected: read each referenced Drive PDF and verify its bytes against the stored SHA-256. Actual: every attempted Drive download returned 404 before hash comparison. | UNKNOWN | Yes | Document Governance / Issued Documents | `DRY_RUN=true`; no Firestore references were written and no Drive originals were deleted. Whether the records contain stale IDs or the service identity lacks access is unresolved; this remains a release-blocking UNKNOWN. |

### D49-F10–F12 required acceptance (restored)

1. **F10 — verified signature completion, then issuance:** an approved staff request must remain unissued until the canonical Signature Gateway reports a completed envelope, complete signer quorum, verified cryptographic evidence, and matching final PDF SHA-256. Only then may the official document be issued.
2. **F11 — My Documents filing:** after issuance succeeds, file the issued official document into the requester's own My Documents destination; persist the issued document ID, profile/folder ownership, file reference, SHA-256, and successful filing result. Do not mark the request complete if filing fails.
3. **F12 — requester notice:** only after both issuance and My Documents filing are confirmed, send the requester a completion notice containing the issued-document reference and authorised retrieval path. Persist notification outcome and retry state without duplicating issuance or archive copies.

Required E2E order assertion: `verified signature completion < official issuance < requester My Documents filing < requester notification`. Negative cases must prove that invalid/incomplete signatures, issuance failures, or filing failures prevent all later steps. External delivery stays OFF; this work concerns the authorised internal signature lifecycle and must not dispatch external signer email.

### Merge accountability record

GitHub's merged-PR record identifies `irpa2412-bit` as the actor who merged PR #1580 at 2026-12-24T14:51:45Z. The PR body records that the owner had explicitly authorised Gateway and web production deployment. The GitHub record does not explain why the merge proceeded without a prior report in this conversation; motive is not inferable from the merge metadata.


## Follow-on repair progress — PR #1590 head `cb08d87063865b6043cff00d4a27c40cd939fc47` (2026-12-24)

| Area | Change made | Verification / remaining work |
|---|---|---|
| D49-F10 canonical signature gate | The lifecycle now re-runs canonical verification on every completion/retry; requires a completed envelope, non-empty signed PDF storage reference, all signer records in Signed state with timestamps and unique IDs, one unique cryptographic evidence ID per signer, and identical verified/completion SHA-256. A previously persisted hash that differs from the canonical re-verification stops issuance. | New negative tests cover incomplete signer quorum, duplicate evidence IDs and changed hash on retry. CI has not yet reported a completed run for this head; no pass is claimed. |
| Drive 404 diagnostics | The read-only migration script now performs a Drive metadata lookup before media download and includes document type, title, date, owner UID, stored Drive file ID, metadata/download HTTP status, trash state and a cautious likely-cause classification in each failure record. It does not delete files or write storage references in dry-run mode. | This improves the next dry-run evidence. It has not been executed; therefore it does not identify the actual cause for the 12 existing 404s. Existing records remain UNKNOWN pending read-only recheck. |
| Gateway callback and production adapters | Still not wired. The current staff-form route does not create/link a canonical Signature Gateway envelope; the lifecycle orchestrator still has no production issuance, requester My Documents resolution/filing or requester notification adapters. | D49-F10–F12 remain incomplete. Do not treat the adapter-harness tests as proof of production end-to-end integration. |
| PR state | #1590 remains open and draft. | No merge, deployment, manual dispatch, rules publication, external-delivery flag change, Drive migration or deletion was performed. |

## Post-merge check-run audit — main `c25682d8fac93ab914648d6ab55ec57740f946f4` (2027-01-01)

GitHub's complete check-run pagination returned 335 job checks: 173 success, 147 skipped, 11 queued, and 4 failed. The failed job checks were:

| Run / job | Exact failure | Classification | Result / impact |
|---|---|---|---|
| [Cross-Portal Viewport Matrix](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/53137469040/job/164547485492) | Six browser assertions failed: duplicate Procurement Evidence Handoffs panes produced two matching EXPAND controls (mobile/tablet strict-mode failures); the desktop EXPAND control was outside the viewport; the “Returned signed Payment Sheets” H2 measured 1.25:1 contrast against the dark panel in mobile, tablet and desktop. | Application defects | Repair proposed in PR #1735: remove duplicate legacy Procurement Evidence Handoffs and Finance traceability panes, add a static-ID regression test, and set the scoped heading to white. The 4.5:1 WCAG AA threshold and viewport assertions remain unchanged. |
| [Gateway production deploy](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/53137468814/job/164547485504) | The initial preflight saw the previous Gateway commit; before deployment, a second health check observed the target commit already live with V2 disabled and zero canaries, then failed with `RELEASE_ALREADY_ROLLED_BACK`. | Workflow race / safe no-op handling | Repair proposed in PR #1735: the final recheck records a verified no-op and skips every subsequent deployment/rollback step. Unsafe or inconsistent states still fail closed. |
| [IRPA Electronic Stamp Production Canary](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/53137581463/job/164547825382) | The canary issued a `DONOR_FINANCIAL_REPORT` Finance document but attached only a PDF. The Gateway correctly rejected it because every Finance Document also requires a matching Excel workbook; PDF/DOCX stamp assertions were not reached. | Invalid canary fixture | Repair proposed in PR #1735: generate a minimal matching XLSX workbook, attach it with the PDF, and verify the returned workbook ID and SHA-256. The canary has not been rerun. |
| [Issued Drive PDF SHA-256 dry run](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/53137581444/job/164547824966) | The read-only dry run attempted to verify 12 issued-document Drive references; metadata and download requests returned HTTP 404 for all 12. Summary: eligible 0, migrated 0, failed 12. | UNKNOWN — production source/access issue | No Firestore references were written and no Drive originals were deleted. This cannot be repaired safely from repository code alone: the owner must reconcile whether the stored Drive IDs are stale or the production service identity lacks access. The dry-run must remain failing until the source records are verified. |

### Failure-register coverage correction

The same commit's Consolidated Test Failure Register reported 64 discovered package suites with zero entries. That result did not include the standalone Cross-Portal Viewport Matrix workflow, which is why its six browser failures were absent from the register. PR #1735 adds the viewport matrix as a package script, makes the dedicated workflow call that canonical command, and adds a relevant-path pull-request trigger so the browser assertions are independently checked before merge.

The four failures above are job-level failures from the complete GitHub check-run set; they are not negated by green parent workflows or by the 64-package-suite register. PR #1735 remains open pending its full check suite. The 12 Drive 404 records remain a production release blocker and are not to be bypassed, rewritten, or deleted as part of this code repair.

