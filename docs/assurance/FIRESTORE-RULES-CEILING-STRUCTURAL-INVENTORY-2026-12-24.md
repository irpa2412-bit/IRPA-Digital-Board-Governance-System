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
