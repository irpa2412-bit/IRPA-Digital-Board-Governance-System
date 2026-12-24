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

