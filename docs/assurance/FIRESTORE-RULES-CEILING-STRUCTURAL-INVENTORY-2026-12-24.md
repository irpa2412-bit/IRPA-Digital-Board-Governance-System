# Firestore Rules Ceiling — Structural Inventory and Byte-Reduction Analysis

**Status:** Initial source inventory; implementation gates and measurement scheme  
**Inventory date:** 2026-12-24  
**Base:** `main` at the repository revision inspected for this change  
**Scope:** Risk Register consolidation, Downloads entry-point consolidation, ED/DIO Finance read-only visibility, and Firestore rules-size reduction.

## Executive finding

The three proposed portal changes are useful structural simplifications, but the inspected source does **not** support claiming that they will materially reduce the compiled Firestore rules size by themselves.

| Proposed change | Current implementation evidence | Firestore rules effect | Defensible rules-byte saving |
|---|---|---|---:|
| Move Risk Register into DIO profile | `src/pages/GovernanceWorkspaces.jsx` stores risk items in the shared `risks` collection. `src/App.jsx` exposes Risk Register through the global governance navigation and maps it into the Internal Oversight department. | The production `match /risks/{id}` is a single shared collection rule. Removing a portal entry point does not make the collection rule dead: other institutional units, reports, auditors and request classification still reference risk records. | **0 bytes** from the portal move alone. |
| Retire standalone Downloads Portal; show download/install access from app entry | The actual installer/PWA information is static content at `public/downloads/index.html`. The app's `Downloads` component is in `src/App.jsx`. | No dedicated Firestore match block or download-specific Firestore predicate was identified in the inspected production rules. | **0 bytes** from this UI move. |
| Give ED and DIO read-only Finance Portal visibility | Production `financePortfolioViewer()` already includes Executive Director and Director Internal Oversight role claims/institutional roles. Finance reads use this predicate; writes use narrower predicates such as `financePersonnel()`, `financeDataEntry()` and transition-specific checks. | The existing `financePortfolioViewer()` already includes ED and DIO through authenticated institutional role claims / active Member or Employee profile roles. The implementation reuses that predicate for the legacy `staffPaymentRequests` read path and removes the duplicated ED role strings from that match expression. All create/update/delete operations remain denied. This changes the production source expression by **−15 bytes**; the compiled impact is not yet measured. | **0 bytes** required for the proposed access change if the existing predicate is retained. |

## Exact source measurements

The retrieved production `firestore.rules` source at the inspected base was:

- 1,004 lines
- 191,369 JavaScript string characters (the file is predominantly ASCII)
- Blob SHA: `786b33615b635f2a27f974be1c7a9275d3ffcef0`

This is a **source-file measurement**, not Firebase's compiled rules size. It must not be compared directly with the 256,000-byte compiled ceiling. The authoritative measurement is the compiled rules artifact produced by the same Firebase Rules compiler/deployment path used for production.

### Candidate-level byte accounting

| Candidate | Source change | Estimated source bytes saved | Confidence |
|---|---|---:|---|
| Remove standalone Risk Register navigation label | One navigation entry only; preserve risk workspace, collection, records, reporting and audit references | ~15 bytes | High for source text; zero rules bytes |
| Remove Risk Register collection rule | Not safe: shared collection remains referenced and is read by institutional workflows | 0 | Excluded |
| Remove Downloads Portal | Static page/entry-point consolidation only; no corresponding Firestore rules block | 0 | High |
| Add ED/DIO to broad `financePersonnel()` | Not required and unsafe; would risk granting writes | 0 | Explicitly prohibited |
| Reuse existing `financePortfolioViewer()` for read-only visibility | `staffPaymentRequests` read predicate replacement; writes remain `false` | −15 source bytes; compiled delta unknown | High for source; compiler required for compiled size |
| **Total proven compiled-rules savings from the three proposals** | | **Not measured** | No compiled-size claim until same-compiler output is recorded |

The rules source file decreased from 191,369 to 191,354 characters (−15 bytes; source is ASCII). This is not proof of a 15-byte compiled saving. The ~15-byte navigation-label estimate is separate UI source text and is also not a Firestore rules saving.

## Technical analysis scheme for the complete inventory

Every candidate deletion or condensation must be recorded with:

1. **Source identity:** file, line range, blob SHA, branch/base commit.
2. **Rule identity:** helper or match block, exact source byte count, normalized text hash.
3. **Reference graph:** direct callers, indirect callers, dynamic references, client collection consumers, Gateway/API consumers, scheduled jobs, exports and tests.
4. **Environment coverage:** production, staging and legacy rules files; Firebase configuration proving which rules file is selected for each deployment.
5. **Authorization semantics:** read/create/update/delete behavior before and after; role/UID/office/delegation semantics; no self-approval or privilege broadening.
6. **Data preservation:** collection/document paths, historical records, audit records, archival and reporting dependencies.
7. **Test evidence:** focused authorization tests, emulator rules tests, static reference checks, and regression checks for all affected workflows.
8. **Byte accounting:** source bytes removed/added, compiled bytes before/after from the same compiler/version/configuration, absolute and percentage reduction.
9. **Release gate:** compiled result must be below the hard ceiling with an agreed safety margin; required checks must pass. A source diff or character count alone is not proof.

## Additional production dead-helper candidates

A static reference scan of the three rules sources was run against the current `main` revision. The scan counts direct function-call references in each file; each candidate was then checked against the staging and legacy rules files and repository search results. This is a candidate inventory, not permission to bypass the protected-rules repair window or owner approval gate.

| Production helper | Definition bytes | Production callers | Staging callers | Legacy V2 callers | Finding |
|---|---:|---:|---:|---:|---|
| `role(r)` | 120 | 0 | 0 | 1 | Candidate to remove from production/staging only; retain legacy V2 implementation. |
| `financeOversight()` | 140 | 0 | 0 | 1 | Candidate to remove from production/staging only; retain legacy V2 implementation. |
| `workflowUpdateAllowed()` | 119 | 0 | 0 | 1 | Candidate to remove from production/staging only; retain legacy V2 implementation. |
| `financeJournalApprovalOfficer()` | 55 | 0 | Not defined | Not defined | False-returning production stub with no production caller; candidate for removal. |
| `financeJournalApprovalTransition()` | 58 | 0 | Not defined | Not defined | False-returning production stub with no production caller; candidate for removal. |
| `authorizationApproverRole(uid)` | 728 | 0 | 0 | 3 | Candidate to remove from production only; retain staging/legacy definitions until their separate compatibility lifecycle is reviewed. |
| `meetingVotingController(...)` | 1,074 | 0 | Not defined | Not defined | **Retain for now:** repository policy script `scripts/check-meeting-media-governance.mjs` explicitly asserts that this rules symbol remains present. Removing it would require a separately authorized coordinated test/policy change. |

**Potential production source reduction from the first six candidates: 1,220 bytes.** This is the sum of the exact ASCII helper-definition lengths in the inspected production source. It is not a compiled-rules byte estimate. If the six candidates are removed, the production rules source would fall from 191,369 to approximately 190,149 bytes before accounting for any replacement code or formatting. The already implemented Finance read-expression consolidation independently saves 15 source bytes, so the implementation branch is currently at 191,354 bytes.

No helper in this table has been removed in the implementation PR. The protected-file policy check currently reports the shared-file GIS Mapping repair window expired after 72 hours and requires an owner-approved renewal. The owner renewal/guard/registry files are outside this scope and are not modified here. Therefore these additional rule deletions remain documented candidates pending the required owner repair-window authorization.

## Implementation boundaries

- Keep the `risks` collection and its production rule until every consumer is migrated and tested. The portal can be consolidated without deleting the register's data or authorization boundary. Preserve all existing risk-sharing outlets: risk register records and lifecycle, reports, decisions, action/treatment pathways, supporting documents, audit history, and external-auditor evidence/reporting. The DIO-owned design adds aggregate likelihood × impact analysis and carries record references into the existing outlets; it does not replace or narrow them.
- Keep every existing Downloads outlet when consolidating administration into Administrator Settings: native browser/PWA install prompt for PC, Windows Internet Shortcut (.url), official Windows installer, Android APK release link and existing build-artifact link, public source ZIP, Apple iPhone/iPad PWA instructions, open-live-app and return-to-app links, SHA-256 checksums and verification commands, release provenance, and the maintained `/downloads/` page. The Settings panel is the administrator-facing control surface; the public catalogue remains the end-user distribution page. The current iPhone/iPad instructions correctly describe the PWA path; do not invent an IPA.
- ED and DIO must receive read-only Finance visibility only. Their supervisory view must retain existing read-only register, procurement-handoff, payment-trace and generated-reference reporting outlets, while hiding document issuance and all operational actions. Do not add either role to `financePersonnel()`, `financeDataEntry()` or any create/update/delete predicate.
- Preserve the existing production Finance Journal, ledger, payment, procurement and authorization controls.
- Do not change deployment configuration, GitHub settings, credentials, branch protection, CI policy or production rules deployment gates as part of this inventory.

## Required next implementation work

1. Consolidate Risk Register navigation under the DIO/Internal Oversight workspace while retaining the shared register and its existing consumers.
2. Retire the standalone Downloads navigation destination and move its administrator-facing distribution controls into the Administrator Profile → Settings Portal. Keep the maintained `/downloads/` page as the public release catalogue and retain its Windows installer, Android APK, Apple PWA instructions, checksums, verification commands and release provenance. Do not auto-open a download modal at app launch.
3. Ensure ED and DIO can open the Finance Portal in a strictly read-only supervisory view. The existing `financePortfolioViewer()` predicate already includes their authenticated institutional roles; the implementation reuses it for staff payment reads, while the UI hides issuance/approval/operational controls. Verify server-side write denials remain intact.
4. Separately inventory all production rules helpers/match blocks for true dead code, duplicates and semantically equivalent expressions. Each deletion requires a complete caller/environment check.
5. Run the production Rules compiler and record the exact compiled byte count before and after every rules change.

## Acceptance criteria

- Risk records, history, audit references, reports and external-auditor reads remain intact.
- The DIO profile has a clear Risk Register + analysis entry point; risk records continue flowing to all existing reporting, decision, action, document, audit and external-auditor outlets; unrelated staff workflows are not broken.
- Downloads retain every former portal outlet (PC install, `.url` shortcut, Windows installer, Android APK and build artifact, source ZIP, Apple PWA, live-app navigation), checksums, verification commands, release provenance and the full official download page.
- ED/DIO Finance visibility is read-only; direct Firestore/API writes remain denied to them unless separately authorized by an existing operational office.
- No Finance Journal, payment, procurement or authorization rule is weakened.
- The compiled production rules artifact is measured and remains below the hard limit with margin.
- No claim of rules-ceiling resolution is made until the compiler measurement proves it.


---

# Cloudflare Gateway migration architecture — collection and form write-path inventory

**Inventory base:** `main` `a570958605e807c11329d9e2664b94cc219a89a5`  
**Rules source:** `firestore.rules`, blob `e4e58373e7c8b00835f4eb5387c93bfd26e338f1`, 190,990 source characters.  
**Boundary:** design only. This document changes no application code, Firestore rules, flags, credentials, or deployment state.

## Target architecture

1. Firestore rules remain the client security boundary: authenticated identity, narrowly scoped reads, and explicit denial of direct client writes to protected workflow/financial/governance records.
2. Cloudflare Gateway owns submission, workflow transitions, integrations, reference generation, external delivery state, audit append, and idempotency.
3. All form routes call one shared Gateway authorization/validation service. It resolves the authenticated UID, current Employee/Member Register identity, selected authority session, office/appointment, active delegation and succession, effective dates, requester exclusion, stage eligibility, and operation-specific policy. It writes the actual actor, office/capacity, delegation ID, policy/config version, and audit event.
4. Portal UIs display fields and collect user input only. UI flags, disabled buttons, hidden controls, and role labels are not authority decisions.
5. Gateway Admin/REST writes bypass Firestore rules. Therefore the shared Gateway check must run before every protected read/write transition; do not rely on rules to validate a privileged Gateway write.

## 64-entry priority-form catalogue — current write path

The #1546 priority catalogue is 64 distinct execution workflows: 14 STAFF workflow types, 13 registered DOCUMENTS types, and 37 ORGANISATIONAL categories. The current executable UI registry has 15 STAFF template records because “Special Leave Form” is a preset alias of “Staff Leave Application” (both execute as `LEAVE_APPLICATION`); deduplicating that alias yields the 14 staff workflow types. The non-issuable Document Register is excluded.

| # | Catalogue entry | Current writer | Current write target / route | Next migration |
|---:|---|---|---|---|
| 1 | Salary / Payroll Payment | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 2 | Salary Advance Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 3 | Special Loan Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 4 | Staff Leave Application | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 5 | Funds Availability Confirmation | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 6 | Leave Extension Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 7 | Leave Cancellation Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 8 | Return from Leave / Resumption Notice | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 9 | Allowance Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 10 | Per Diem Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 11 | Reimbursement / Expense Claim | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 12 | Travel / Expense Claim | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 13 | Emergency Loan Request | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 14 | Other Employee Payment | Gateway | `staffFormWorkflowRequests via POST /api/staff-form-workflow/requests` | Declaration repair / already Gateway |
| 15 | Procurement Request | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 16 | Request for Quotation | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 17 | Purchase Order | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 18 | Goods/Services Received Note | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 19 | Delivery Note | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 20 | Payment Voucher | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 21 | INVOICE (Finance) | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 22 | Donor Invoice Fund Request | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 23 | Cash Receipt | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 24 | Donor Invoice (Documents) | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 25 | Expense Claim / Travel Authorisation | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 26 | Petty Cash Imprest Voucher | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 27 | Donor Financial Report | Gateway | `POST /api/document-lifecycle/issue` via `src/firebase/documentLifecycle.js` | Already Gateway; migrate any ancillary direct uploads separately |
| 28 | Procurement Authorization | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 29 | Procurement Request | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 30 | RFQ / Supplier Sourcing | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 31 | Purchase Order Authorization | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 32 | Contract / Agreement | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 33 | Financial Authorization | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 34 | Funds Availability Confirmation | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 35 | Budget / Reallocation | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 36 | Funding / Grant Commitment | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 37 | Payment / Expense Authorization | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 38 | Travel / Representation | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 39 | Asset / Property | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 40 | Institutional HR Request | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 41 | Recruitment / Establishment | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 42 | Training / Capacity Development | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 43 | Organisational Assignment | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 44 | IT Service Request | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 45 | System / Access Authorization | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 46 | Equipment / Infrastructure Request | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 47 | Data / Security Exception | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 48 | Programme / Project | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 49 | Field Operation / Deployment | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 50 | GIS / Data Collection | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 51 | Research / Knowledge Activity | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 52 | Grant / Donor Application | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 53 | Resource Mobilisation | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 54 | Donor Compliance / Reporting | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 55 | Communication / Media Activity | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 56 | Publication / Public Information | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 57 | Event / Outreach Activity | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 58 | Administrative Request | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 59 | Policy / Institutional Decision | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 60 | Risk / Compliance Exception | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 61 | Report / Publication Approval | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 62 | Records / Document Authorization | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 63 | General Organizational Request | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |
| 64 | Emergency / Exception | Browser direct | `workflowActions` and `audit` via Firestore client `createAuthorizationWorkflow` / `transitionAuthorization` | **Next migration batch** — move create, review, decision and audit through shared Gateway authorization |

**Staff alias reconciliation:** “Special Leave Form” remains a visible preset template, but it is not a separate workflow type or an additional catalogue execution entry; it maps to `LEAVE_APPLICATION`. “Funds Availability Confirmation” is one of the 14 distinct staff workflows and is included above. The same label also appears as an organisational request category, with a separate workflow path.

**Finding:** all 37 organisational catalogue entries currently share a browser-direct Firestore workflow implementation; the UI calls `createAuthorizationWorkflow` and `transitionAuthorization` from `src/firebase/authorizationWorkflow.js`, which writes `workflowActions` and `audit` using the Firebase client SDK / transaction. The Gateway currently supplies approver options but does not own these writes. This is the first migration batch after the staff declaration repair. The 14 staff entries already write through the staff-form Gateway router. The 13 registered document entries call the shared document-lifecycle Gateway issue route. Supporting file uploads and ancillary Finance/Procurement register actions must be inventoried as separate write operations, not assumed to be covered by the form submit route.

## Firestore collection and subcollection inventory

The table enumerates every concrete collection/subcollection match in the current production rules file (root database declaration, global catch-all deny, and the generic tenant wildcard are described separately below). “Browser writes denied” means no client create/update/delete grant was found in the matched rule; it does not prove a Gateway writer exists. “Not verified” is intentionally used where static source evidence did not prove the current caller. Rule abbreviations show the first predicate/helper names; full expressions remain authoritative in the cited source line.

| Firestore path | Observed writer channel | Current client-write boundary | Rule summary (R/C/U/D) | Rules line |
|---|---|---|---|---|
| `/notificationTokens/{uid}/tokens/{tokenId}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:signedIn; U:signedIn; D:signedIn | 227 |
| `/adminProfiles/{uid}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:self+admin; C:admin+signedIn; U:DENY; D:DENY | 231 |
| `/adminInvitations/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+signedIn; C:admin; U:admin+signedIn; D:admin | 232 |
| `/registrationRequests/{uid}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:self+registrationRoutedToViewer; C:self+activeMember; U:registrationReviewer; D:admin | 235 |
| `/members/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:admin+self; U:admin+self; D:admin | 236 |
| `/employees/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:admin+hrManagement; U:admin+hrManagement; D:admin | 237 |
| `/employeeCounters/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+hrManagement; C:admin+hrManagement; U:admin+hrManagement; D:DENY | 238 |
| `/memberCounters/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+hrManagement; C:admin+hrManagement; U:admin+hrManagement; D:DENY | 239 |
| `/procurementVendors/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:procurementRequester+admin; C:procurementRequester+actualCreateAllowed; U:procurementTeam+activeMember; D:DENY | 240 |
| `/procurementVendorScores/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:procurementTeam+admin; C:procurementTeam+actualCreateAllowed; U:DENY; D:DENY | 241 |
| `/procurementVendorBlacklist/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:procurementTeam+admin; C:procurementTeam+actualCreateAllowed; U:procurementTeam+actualUpdateAllowed; D:DENY | 242 |
| `/procurementQuotationHashes/{hash}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:procurementRequester+admin; C:procurementRequester+actualCreateAllowed; U:DENY; D:DENY | 243 |
| `/procurementRequests/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+procurementTeam; C:procurementRequester+keys; U:admin+procurementLocationImmutable; D:admin+actualDeleteAllowed | 244 |
| `/invitations/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+signedIn; C:admin+meetingAttendanceController; U:admin+signedIn; D:admin | 260 |
| `/donorFunders/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer; C:financeDataEntry+actualCreateAllowed; U:financeDataEntry+actualUpdateAllowed; D:admin+financeApprovalOfficer | 261 |
| `/grantReportingObligations/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer; C:financeDataEntry+actualCreateAllowed; U:financeDataEntry+affectedKeys; D:admin+financeApprovalOfficer | 262 |
| `/mail/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:DENY; C:admin+hrManagement; U:DENY; D:DENY | 263 |
| `/mfaSecurityAudit/{uid}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin; C:DENY; U:DENY; D:DENY | 264 |
| `/staffPaymentRequests/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:financePersonnel+anyInstitutionalRole; C:DENY; U:DENY; D:DENY | 265 |
| `/staffFormWorkflowConfigs/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:DENY; C:DENY; U:DENY; D:DENY | 266 |
| `/staffFormWorkflowRequests/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:DENY; C:DENY; U:DENY; D:DENY | 267 |
| `/staffFormWorkflowAudit/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:DENY; C:DENY; U:DENY; D:DENY | 268 |
| `/documents/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+controlledDocumentReadAllowed; C:admin+controlledDocumentCreateAllowed; U:admin+signatureDocumentInitialEnvelopeLink; D:admin+actualDeleteAllowed | 369 |
| `/documentTranslationRequests/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+translationReviewer; C:DENY; U:DENY; D:admin+actualDeleteAllowed | 370 |
| `/researchAuthorities/{uid}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin+self; C:DENY; U:DENY; D:DENY | 432 |
| `/researchCustodians/{uid}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin+self; C:DENY; U:DENY; D:DENY | 433 |
| `/researchInstruments/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 434 |
| `/researchSubmissions/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 435 |
| `/researchStudies/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 436 |
| `/researchDatasets/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 437 |
| `/researchObservations/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 438 |
| `/researchAnalyses/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 439 |
| `/researchKnowledge/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 440 |
| `/researchOutputs/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 441 |
| `/researchInformationRequests/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn+researchPortalReviewer; C:researchUser+actualCreateAllowed; U:researchUser+affectedKeys; D:DENY | 442 |
| `/researchPortalAlerts/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn+researchRequestOwner; C:researchUser+researchRequestOwner; U:researchPortalReviewer+affectedKeys; D:DENY | 443 |
| `/researchInformationGrants/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchAuthority+researchGrantRecipient; C:researchAuthority+researchCustodianActive; U:researchAuthority+affectedKeys; D:DENY | 444 |
| `/researchSharedInformation/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:researchAuthority+researchClearanceValid; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 445 |
| `/researchUpdates/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchClearanceValid; C:DENY; U:researchAuthority+researchClearanceWriteAllowed; D:DENY | 446 |
| `/researchToolPermissions/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:researchAuthority+signedIn; C:researchAuthority+actualCreateAllowed; U:researchAuthority+affectedKeys; D:DENY | 447 |
| `/signerIdentities/{uid}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+self; C:self; U:admin+self; D:DENY | 448 |
| `/signatureProfiles/{uid}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+signatureProfileUser; C:keys+signatureProfileFieldNames; U:affectedKeys+signatureProfileFieldNames; D:DENY | 449 |
| `/signatureEnvelopes/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+signedIn; C:admin+activeMember; U:signatureEnvelopeAdminUpdate+signatureEnvelopeGatewayActivationUpdate; D:DENY | 450 |
| `/signatureEvents/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+signedIn; C:signedIn+gatewaySignatureEnvelope; U:DENY; D:DENY | 452 |
| `/signatures/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+signedIn; C:signedIn+gatewaySignatureEnvelope; U:DENY; D:DENY | 453 |
| `/votingIssues/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 455 |
| `/votingIssues/{issueId}/participants/{uid}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:meetingVotingParticipantRead; C:meetingUser+meetingLeadershipElectionVoter; U:DENY; D:DENY | 456 |
| `/votes/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:DENY; C:DENY; U:DENY; D:DENY | 457 |
| `/voteCorrections/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin; C:admin+actualCreateAllowed; U:DENY; D:DENY | 458 |
| `/voteLocks/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:DENY; C:DENY; U:DENY; D:DENY | 459 |
| `/auditorProfiles/{email}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+auditor; C:admin; U:admin; D:admin | 460 |
| `/audit/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+auditor; C:signedIn; U:DENY; D:DENY | 461 |
| `/systemResetPlans/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin; C:DENY; U:DENY; D:DENY | 462 |
| `/participants/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:meetingParticipantRecordRead; C:meetingParticipantManager; U:meetingAttendanceController+affectedKeys; D:DENY | 469 |
| `/meetings/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:meetingReadAllowed; C:meetingRegistrar+validMeetingCategory; U:completeInitialMeetingRegistration+meetingSessionUpdateAllowed; D:DENY | 479 |
| `/meetingSubscriptions/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 480 |
| `/meetingRoomEvents/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 481 |
| `/transcriptions/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 482 |
| `/resolutions/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 483 |
| `/actions/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 484 |
| `/decisions/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingParticipantRecordRead; C:DENY; U:DENY; D:DENY | 485 |
| `/meetingPublicOutcomes/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:meetingUser; C:DENY; U:DENY; D:DENY | 486 |
| `/risks/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:governanceUser; C:admin+actualCreateAllowed; U:admin+actualUpdateAllowed; D:admin+actualDeleteAllowed | 487 |
| `/reports/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:governanceUser; C:admin+management; U:admin+management; D:admin+management | 488 |
| `/financeChartOfAccounts/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 490 |
| `/financeJournalBatches/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 491 |
| `/financePeriods/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 492 |
| `/financeLedgerJournals/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:financePortfolioViewer+trialFinanceRead; C:DENY; U:DENY; D:DENY | 493 |
| `/financeLedgerEntries/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:financePortfolioViewer+trialFinanceRead; C:DENY; U:DENY; D:DENY | 494 |
| `/financePaymentMatches/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+actualCreateAllowed; U:financePersonnel+actualUpdateAllowed; D:DENY | 495 |
| `/financeBudgets/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+financialReferenceFieldsNotSupplied; U:financePersonnel+financialReferenceFieldsImmutable; D:financePersonnel+actualDeleteAllowed | 496 |
| `/financeTransactions/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:trialFinanceRead+financePortfolioViewer; C:trialFinanceCreate+financeDataEntry; U:trialFinanceUpdate+financePersonnel; D:financePersonnel+actualDeleteAllowed | 497 |
| `/financePaymentTrace/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+admin; U:financePersonnel+actualUpdateAllowed; D:DENY | 498 |
| `/financeReferenceRegistry/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:financePortfolioViewer+trialFinanceRead; C:DENY; U:DENY; D:DENY | 499 |
| `/financeFunding/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 500 |
| `/financeApprovals/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+financialReferenceFieldsNotSupplied; U:financePersonnel+financialReferenceFieldsImmutable; D:financePersonnel+actualDeleteAllowed | 501 |
| `/financeCommitments/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 502 |
| `/financeGrants/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 503 |
| `/financeBankAccounts/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 504 |
| `/financeReconciliations/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+financeApprovalOfficer; D:financePersonnel+actualDeleteAllowed | 505 |
| `/financeAssets/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 506 |
| `/financeRisks/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+trialFinanceCreate; U:financePersonnel+trialFinanceUpdate; D:financePersonnel+actualDeleteAllowed | 507 |
| `/financeReports/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:financePortfolioViewer+trialFinanceRead; C:financePersonnel+financialReferenceFieldsNotSupplied; U:financePersonnel+financialReferenceFieldsImmutable; D:financePersonnel+actualDeleteAllowed | 508 |
| `/authorizationRequests/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+authorizationParticipant; C:admin+authorizationUser; U:admin+authorizationParticipant; D:admin+actualDeleteAllowed | 509 |
| `/workflowActions/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin+authorizationParticipant; C:admin+validAuthorizationCreate; U:admin+validWorkflowRecord; D:admin+actualDeleteAllowed | 510 |
| `/grantOpportunities/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:admin+anyInstitutionalRole; U:admin+anyInstitutionalRole; D:admin | 512 |
| `/grantAssistantDocuments/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:signedIn+validAssistantDocument; U:signedIn+validAssistantDocument; D:DENY | 518 |
| `/grantCrawlerStatus/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:signedIn; C:DENY; U:DENY; D:DENY | 541 |
| `/grantCrawlerSources/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:signedIn; C:DENY; U:DENY; D:DENY | 542 |
| `/grantCrawlerRuns/{id}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:signedIn+admin; C:DENY; U:DENY; D:DENY | 543 |
| `/systemSettings/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin; C:admin; U:admin; D:admin | 544 |
| `/systemSettings/procurementCounters` | Not verified; browser writes are permitted | Client write permitted by current rule | R:procurementRequester+admin; C:procurementRequester+admin; U:procurementRequester+admin; D:admin | 547 |
| `/systemSettings/documentCounters` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:signedIn+keys; U:signedIn+affectedKeys; D:admin | 556 |
| `/documentReferenceRegistry/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:signedIn; U:admin; D:admin | 562 |
| `/inductionRecords/{uid}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:self+admin; C:self+activeMember; U:self+activeMember; D:admin | 567 |
| `/communicationMediaAssets/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:communicationMediaUser; C:communicationMediaUser+communicationMediaRecordOriginMatches; U:DENY; D:DENY | 575 |
| `/communicationMediaItems/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:communicationMediaUser; C:communicationMediaUser+communicationMediaRecordOriginMatches; U:communicationMediaUser+affectedKeys; D:DENY | 596 |
| `/communicationOperations/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:communicationMediaUser; C:communicationMediaUser+validOperationsRecord; U:communicationMediaUser+validOperationsRecord; D:DENY | 637 |
| `/communicationOperationsAudit/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:communicationMediaReviewer; C:communicationMediaUser+existsAfter; U:DENY; D:DENY | 676 |
| `/socialMediaAccounts/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:communicationMediaUser; C:communicationMediaUser+validSocialAccount; U:communicationMediaUser+validSocialAccount; D:DENY | 695 |
| `/socialMediaAccountsAudit/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:communicationMediaReviewer; C:communicationMediaUser+existsAfter; U:DENY; D:DENY | 749 |
| `/institutionalDepartments/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin; C:admin; U:admin; D:DENY | 769 |
| `/departmentArchives/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin; C:admin; U:admin+admin; D:DENY | 770 |
| `/portalDefinitions/{id}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:signedIn; C:admin+keys; U:admin+keys; D:DENY | 774 |
| `/jobDescriptionWorkflows/{roleId}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin+jobDescriptionExecutiveDirector; C:DENY; U:DENY; D:DENY | 802 |
| `/pcuTenants/{tenantId}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin; C:DENY; U:DENY; D:DENY | 813 |
| `/organisationalWorkingRelationships/{relationshipId}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin+signedIn; C:DENY; U:DENY; D:DENY | 848 |
| `/organisationalResponsibilities/{responsibilityId}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin+signedIn; C:DENY; U:DENY; D:DENY | 885 |
| `/organisationalResponsibilityReports/{reportId}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:admin+signedIn; C:DENY; U:DENY; D:DENY | 909 |
| `/organisationalRelationshipAudit/{eventId}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:admin; C:admin+actualCreateAllowed; U:DENY; D:DENY | 947 |
| `/administrativeProfiles/{profileId}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:administrativeProfileManager; C:administrativeProfileManager; U:administrativeProfileManager+administrativeProfileManager; D:DENY | 956 |
| `/administrativeProfileDocuments/{documentId}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:administrativeProfileDocumentManager; C:administrativeProfileDocumentManager; U:DENY; D:DENY | 962 |
| `/administrativeProfileAudit/{eventId}` | Not verified; browser writes are permitted | Client write permitted by current rule | R:administrativeProfileDocumentManager; C:administrativeProfileDocumentManager; U:DENY; D:DENY | 967 |
| `/gisFieldEntries/{entryId}` | Browser writes denied; Gateway/server or no active writer (verify) | Client write denied/default-deny | R:gisUnitMember; C:DENY; U:DENY; D:DENY | 978 |

### Application collection registry cross-check

The shared `COLLECTIONS` constant in `src/firebase/data.js` declares 74 collection names. 73 have an explicit top-level Firestore match; `procurementVendorProbation` do not. The unmatched name(s) fall through to the global deny rule; repository search found no active form writer for `procurementVendorProbation`. Do not assume the name is writable merely because it is in the client constant. The 114-path table also includes non-constant collections, nested paths and singleton documents used by the application.


**Wildcard rules:** `/{collectionName}/{recordId}` provides tenant-scoped dynamic records under the PCU tenant model (line 818); `/{document=**}` is the final deny-all fallback (line 1002). The root `/databases/{database}/documents` declaration is not a collection. The `notificationTokens/{uid}/tokens/{tokenId}` and `votingIssues/{issueId}/participants/{uid}` paths are nested subcollections; `systemSettings/procurementCounters` and `systemSettings/documentCounters` are fixed singleton documents under systemSettings.

### Confirmed priority writer evidence

- Staff: `src/pages/EmployeePayments.jsx` sends POST/GET/config/review/decision/resubmit/finance to `/api/staff-form-workflow/*`; `drive-gateway/src/staffFormWorkflowRouter.mjs` writes `staffFormWorkflowConfigs`, `staffFormWorkflowRequests`, and `staffFormWorkflowAudit` with privileged Firestore REST. Production rules deny direct client access to all three.
- Documents: `src/firebase/documentLifecycle.js` sends `issueIrpaDocument` to `POST /api/document-lifecycle/issue`; `drive-gateway/src/documentLifecycle.mjs` invokes the server-side atomic issuance transaction. `documents` still has browser create/update grants for controlled upload and signature lifecycle paths; those are separate write routes that must also be migrated before tightening that rule.
- Organisational forms: `src/firebase/authorizationWorkflow.js` uses `addDoc` / `runTransaction` against `workflowActions` and `audit`. `AuthorizationWorkflow.jsx` uses that client service. This is confirmed direct browser writing, not Gateway submission.
- Form category authorisation: #1546 uses the Gateway for form-template authorisation; it does not change the actual operational submission path of the 37 organisational form categories.

## Rules eligible for reduction — only after Gateway replacement

| Existing rules surface | Current role | What must replace it first | Safe later rules state |
|---|---|---|---|
| `workflowActions` create/update predicates: `validAuthorizationCreate`, `validWorkflowRecord`, `authorizationTransitionAllowed`, `workflowUpdateAllowed`, `procurementDeliveryAcknowledgementAllowed` and workflow-specific status/actor checks | Client-side create/update authorization and state-transition validation for multiple workflow types | Migrate all 37 organisational forms and every other workflowActions writer to the shared Gateway check; parity-test each workflow type, audit, idempotency and read scope | Keep existing participant/read predicate; set direct client create/update/delete to false for protected workflow records |
| `authorizationRequests` create/update predicates | Client authorisation request creation and participant transition | Route all remaining direct writers through Gateway; confirm no legacy UI or automation writes remain | Keep read/participant access; deny direct client writes |
| `documents` create/update predicates: `controlledDocumentCreateAllowed`, `documentLifecycleCreateAllowed`, `documentLifecycleDerivativeCreateAllowed`, `signatureDocumentInitialEnvelopeLink`, `signatureDocumentWorkflowUpdate`, `documentLifecycleUpdateAllowed` | Controlled upload, issuance, derivative, signature-link and lifecycle state writes | Migrate controlled upload and all derivative/signature/lifecycle writers; verify archive, signer, audit, Cash Receipt and historical record parity | Keep read and owner/participant read policy; deny protected direct client writes |
| Finance collection create/update/delete predicates | Finance data entry, state transitions, TRIAL isolation and reference-field integrity | Migrate every Finance form, journal, register, payment trace and procurement handoff write; preserve TRIAL/ACTUAL segregation and independent Finance approval | Keep Finance read predicates; deny direct client writes to protected Finance records |
| Procurement collections and `systemSettings/procurementCounters` | Vendor, sourcing, request, quote hash, score, blacklist and counter validation | Migrate vendor/request/quotation/PO/receiving/handoff and counter writes to Gateway; verify idempotent numbering and supplier separation | Keep procurement read scope; deny protected direct client writes |
| Research collections and tool-permission grants | Study, dataset, submission, clearance, grant and update checks | Move all research submission and clearance transitions to shared Gateway; verify custodian/grant scope and clearance read access | Keep clearance/read predicates; deny direct client writes to protected research records |
| Communications/media/social collections | Currently some records are Gateway-backed although rules still permit selected browser creates/updates | Confirm every upload, record, operations, audit and social-account action is Gateway-backed; test all editor/reviewer/owner roles | Keep read predicates; deny direct client writes |
| Meeting/voting/attendance collections | Meeting creation, attendance, participant and voting checks; several protected collections already deny direct writes | Migrate all remaining meeting, participant, vote and correction writers to Gateway; preserve anonymous ballot confidentiality and attendance tokens | Keep meeting/participant read access; deny direct client writes to protected meeting/voting records |
| Identity and registration collections | Account bootstrap, member/employee self-claim, registration and HR/admin identity maintenance | Build dedicated Gateway identity/bootstrap paths and test activation, self-read, account linking and role changes | Keep identity/self-read and registration read policy; deny direct writes to protected identity fields except narrowly scoped bootstrap route |
| Administrative profile, department, portal and job-description collections | Admin/ED/secretariat records and their audit/document subrecords | Move protected profile, appointment, department, portal and JD updates to shared Gateway authorization | Keep manager/owner reads; deny direct client writes to protected records |
| `audit` and per-portal audit collections | Generic client `writeAudit` currently creates audit rows; other routes append through Gateway | Move all audit creation to Gateway; prove actor UID, office/capacity, delegation ID, request ID, event sequence and immutability | Keep auditor/admin read access; deny direct client audit creation/update/delete |
| Global `actualCreateAllowed` / `actualUpdateAllowed` / `actualDeleteAllowed` and TRIAL predicates | Enforce environment and record-origin policy on browser writes | Replace with equivalent mandatory Gateway environment validation for every protected write, and retain independent negative tests | Only remove when no browser writes remain and Gateway has equivalent fail-closed ACTUAL/TRIAL enforcement |

**Do not remove read predicates or identity helpers merely because write paths move.** A rule helper is removable only when all call sites across production/staging/legacy rule sources are gone, all read consumers are mapped, the same identity/read semantics are tested, and compiled size is measured with the production compiler. This document authorizes no rules change. Existing owner approval labels/windows and explicit production deploy confirmation remain mandatory.

## Free-plan capacity and failure risks

| Service | Current no-cost limit / behavior | IRPA-DBGS risk | Design control |
|---|---|---|---|
| Firestore Spark free quota | 50,000 document reads/day; 20,000 writes/day; 20,000 deletes/day; 1 GiB stored; 10 GiB outbound/month; one free database/project | Existing listeners, repeated inbox reads, per-form audit writes, N+1 authority lookups and duplicate retries can exhaust the daily quota; Spark usage beyond quota can shut off that product for the remainder of the month | Paginate; bound every query; remove duplicate listeners/polling; cache short-lived identity/config reads; one idempotent write/audit event per operation; measure reads/writes per form; fail closed and preserve retryability |
| Cloudflare Workers Free | 100,000 requests/day (resets midnight UTC); 10 ms CPU per invocation; 50 external subrequests and 1,000 Cloudflare-service subrequests per invocation. Exceeding the daily request limit returns Error 1027; routes can be configured fail-open or fail-closed. | Central Gateway becomes a shared dependency; repeated per-portal requests, multiple auth lookups and external fetch chains can hit request/subrequest or CPU ceilings. A fail-open route would bypass the Gateway authorization boundary. | One shared authorization call per command; batch/bound Firestore REST reads; avoid per-form round trips; keep CPU-heavy PDF generation out of authorization path; instrument subrequest counts and latency; configure security-critical Gateway routes fail-closed and fail closed on quota exhaustion. |
| Firebase Spark product access | Spark has no billing account and does not include Cloud Functions; enabling billing changes the plan to Blaze | Moving logic to Cloud Functions would require a billing-plan change and is outside the no-paid-infrastructure constraint | Keep server workflow logic in the existing Cloudflare Gateway; do not introduce Cloud Functions, Blaze-only services, paid queues, paid storage or additional databases |

Official limits: [Firestore pricing/free quota](https://firebase.google.com/docs/firestore/pricing), [Firebase Spark vs Blaze](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans), [Cloud Functions require Blaze](https://firebase.google.com/docs/functions/faq-and-troubleshooting#pricing), [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Migration order, tests and rollback

| Stage | Migration scope | Required TRIAL tests before cutover | Rollback / stop condition |
|---:|---|---|---|
| 0 | Baseline and registry lock: 64 forms, collection paths, current writer, rule line and read scope | Snapshot all 64 catalogue entries; count requests/writes/audit; capture allowed and denied reads/writes for each affected collection; no production records | No data changes. Stop if collection/path or authority owner is unknown. |
| 1 | Priority staff forms (14): mandatory completion declaration, signer details, existing Gateway workflow | Each of 14 forms submits with Internal completion; each rejects missing/invalid declaration; external choice requires name/role/email; with external delivery OFF it remains AWAITING_EXTERNAL_DELIVERY; Finance completion is blocked; approval, ED independent approval, return/resubmit, audit and self-approval tests | Keep existing route snapshots and historical records. Revert the code PR only; do not change rules or turn on external delivery. |
| 2 | Priority organisational forms (37): migrate browser writes from `workflowActions` / `audit` to Gateway | All 37 categories in TRIAL; shared server-side authorization; role/delegation/succession and effective-date tests; no self-approval; stage and audit parity; duplicate/retry/idempotency; Firestore emulator confirms direct client create/update denied only after Gateway parity | Keep old client route available until all 37 pass; switch back to prior route if Gateway fails; no rule tightening until every portal is cut over and reconciled. |
| 3 | Document forms (13): retain Gateway issue route; migrate controlled uploads, derivative writes, signature-link and lifecycle side writes | Each registered type; Cash Receipt governance path; donor invoice visibility; issue/PDF/archive/read-back; signature invitation and gateway-install pop-up; audit, void, retry, duplicate reference and external-signature OFF behavior | Preserve document IDs, references, PDFs, signing envelopes, historical records and archive pointers; rollback only the route adapter, not data. |
| 4 | Finance and Procurement registers / approvals / handoffs | Finance drafts, journal posting, payment trace, budget and grant transitions; Procurement vendor, RFQ, PO, GRN, delivery, supplier quote hashes and finance handoff; TRIAL origin segregation; approval role and delegation negative tests | Revert only the affected Gateway route while keeping records immutable; no direct-write denial until the replacement route has passed. |
| 5 | Meetings, voting, research, communications, GIS, organisational relationships and administrative records | Per-portal read/write matrix; anonymous voting confidentiality; attendance token and meeting category; research clearance/custodian scope; media upload and reviewer; GIS coordinate integrity; relationship assignment and audit; direct client write negative tests | Keep legacy read paths and records. Roll back route-by-route; do not delete collections or history. |
| 6 | Rules hardening | Full emulator allow/deny matrix on current and prior supported clients; every migrated operation succeeds through Gateway and fails through browser direct write; read access unchanged; no unknown failure register entries; compiled rules bytes measured | Keep previous production ruleset available; rules change only with exact SHA approval, required owner label/window and separate explicit production deploy confirmation. |

### Acceptance and release gates

- No collection or document is deleted as part of this migration.
- No role, office, approval stage, delegation or read audience is broadened.
- One Gateway validation/authority implementation is used by every form family; per-portal copies are not accepted.
- Browser direct writes to protected records fail after the corresponding Gateway route is live and verified.
- TRIAL tests must not write ACTUAL records. No production E2E or live production fixture is part of this plan.
- Every failure is entered once in the consolidated Test Failure Register with exact test, expected/actual, reason, classification, and rerun result. UNKNOWN blocks release.
- No Firestore rule, production flag, production Gateway/frontend, or paid-plan change is authorized by this design document.


## Change and deployment boundary

This pull request is documentation-only. It does not modify Firestore rules or indexes, does not authorize removal of any rule, and does not trigger or authorize a Firestore rules deployment. Any future rule removal remains conditional on a separate Gateway migration, regression evidence, owner approval and an independently authorized deployment.
