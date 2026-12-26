# D72 deployment, quota and D68 write-path report

**Snapshot:** 26 December 2026. Main baseline: c43a7633196cc08f73d2d5a0cfdd70c40f228d34 (PR #1615 merge commit; source-only payment merge).

No production login, signer/owner-link access, invitation, trial record, payment record, Firestore rules publication, index publication, or secret operation was performed by the assistant. The host deployments listed below were executed by the repository's automatic GitHub Actions workflows after the main-branch release; no workflow was manually dispatched in this assignment.

## Deployment topology and current stamps

| Host | Current verified build / revision | Evidence | Role |
|---|---|---|---|
| Cloudflare frontend Worker irpa-digital-board-governance-frontend.irpa-governance.workers.dev | Last deployed stamp 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9; Worker Version daf1feb0-bd75-4cbe-b734-54759e1cc826 | [Last deploy 51927090313](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090313); post-merge health-only check [51933703416](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703416) | No Cloudflare frontend deploy ran for c43a; latest workflow only checked existing Worker health. |
| Firebase Hosting irpa-digital-board-governance.web.app | Build stamp c43a7633196cc08f73d2d5a0cfdd70c40f228d34 | [Post-merge deploy/verify 51933703426](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703426) | HTTP 200; live HTML identified exact c43a main commit. |
| Cloudflare Gateway irpa-google-drive-gateway.irpa-governance.workers.dev | Last verified live commit 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9; Worker Version 77ce65b5-f97d-4f3b-a94d-5d1c008f7b95; one active version at 100% | [Last successful canonical deployment 51927090278](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090278) | Post-merge Gateway deploy workflows were skipped/cancelled by explicit skip tags. The live Gateway therefore does not yet contain c43a payment source. |

### Post-merge host state

PR #1615 merged on c43a with explicit Gateway deploy-skip tags. Firebase Hosting deployed c43a and verified HTTP 200 plus exact build identity. The Cloudflare frontend workflow after the merge was health-only, not a deploy; its last deployed build remains 5ee92 / Worker Version daf1feb0-bd75-4cbe-b734-54759e1cc826. The Gateway post-merge deploy workflows were skipped/cancelled, so its last verified live version remains 5ee92 / Worker Version 77ce65b5-f97d-4f3b-a94d-5d1c008f7b95. This split is intentional for the D72 source-only merge: payment code is in main but not deployed to Cloudflare Gateway.

### Gateway source/runtime configuration

The live Gateway remains on 5ee92, not c43a, because the payment merge commit explicitly carries [skip-gateway-auto-deploy] and [skip-legacy-gateway-deploy]. Main c43a contains merged payment code but the runtime was intentionally not redeployed. The canonical production workflow reads `config/documents-pathway-release.json` (V2 false, mode disabled, no canary UIDs) and passes explicit `IRPA_DOCUMENT_PATHWAY_V2_*` overrides to Wrangler. The main `drive-gateway/wrangler.toml` still declares the top-level V2 variables as true; this is a source-level mismatch, but the canonical deployment override and final live health verifier both confirmed V2 disabled. Do not manually deploy or bypass the canonical release workflow, because that could reapply the top-level values.

**Office document upload remains ON:** main `drive-gateway/wrangler.toml` sets `SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED = "true"`; the canonical deployment health verifier confirmed `officeDocumentUploadEnabled: true`. The office-owned attribution implementation is included in this deployed commit. The owner must still run the controlled office-authority upload/attribution acceptance check; the assistant did not log in or perform that test.

The payment safety source is now in main after #1615, but main explicitly keeps PAYMENT_SHEET_MODULE_ENABLED=false and the Gateway was not redeployed. The versioned key-ring changes remain in draft PR #1616 and are not live.

## D44 — single owner gate for Gateway redeploy

**OWNER DATA GATE REMAINS OPEN:** The last canonical Gateway deployment completed on 5ee92dc with V2 disabled and document upload enabled. The subsequent c43a merge explicitly skipped Gateway deployment; no c43a payment code is live in the Gateway. However, its authenticated production data canary was skipped after Firestore returned `RESOURCE_EXHAUSTED`, and the owner has not supplied current daily Usage totals or Query Insights. Before any future production data canary, payment trial, V2 activation or quota-dependent test, the OWNER must provide today's Firestore reads/writes/deletes and limits, reset date/timezone, and top Query Insights IDs/hashes with execution counts and documents scanned/read, then explicitly authorize the next step. PR #1612 remains open and draft; its production-canary isolation changes have not been merged. The OWNER—not the assistant—must still run the controlled office-authority upload/attribution acceptance check using the active Member/Employee appointment and verify storage under the resolved office profile/folder (`ownerProfileId` / `ownerProfileFolderId`), not a personal or Administrator profile.

## Quota PRs and merge sequence

Requested order remains **#1611 → #1612 → #1613 → #1610**. #1611 is merged; #1612, #1613 and #1610 remain open draft PRs.

| PR | Purpose | Current checks / issue | Merge condition |
|---|---|---|---|
| [#1611](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1611) | Remove production quota metrics from Stage 2 CI. | **Merged** at `edad6187404b946998a37e30912b51950380f65a`. Its required security, integrity, readability, build and consolidated-register checks passed before merge. [PR](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1611) · [merge commit](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/edad6187404b946998a37e30912b51950380f65a) | Complete; no further action on this PR. |
| [#1612](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1612) | Remove authenticated production Firestore canary reads/writes from Gateway deploy and document-pathway canary workflows. | **Draft, not merged.** Build, frontend-build, Gateway tests, contracts and consolidated register passed; security baseline, integrity and independent readability release gate were green on this head. [Build](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51921525651) · [Gateway / frontend](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51921525588) · [Consolidated register](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51921525655) · [Security](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51918240652) · [Integrity](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51918241028) · [Readability](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51918241040) | Second; merge only after the owner-reviewed quota gate. Then retain the live health and Worker-version checks in the deploy path. |
| [#1613](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1613) | Reduce Payment Sheet polling from 10s to 30s and pause while hidden. | Polling-budget test, security baseline, integrity, Readability Checker and Independent Verifier, build and consolidated register passed. [Polling budget](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913368834) · [Security](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913368681) · [Integrity](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913368790) · [Readability](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913369116) | Third; do not merge before #1612. |
| [#1610](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1610) | Scope Grant Intelligence notification listener to its active portal. | Its 14 authenticated browser failures also occur on main: [main run 51907025582](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51907025582). They are pre-existing baseline failures, not introduced by #1610. Separately, required security, integrity and Readability checks are red because the shared-file Communication and Media portal repair window expired after 72 hours and needs owner renewal: [Security](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51914180451) · [Integrity](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51914180336) · [Readability](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51914180531) · [Browser fixture](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51914180391). | Fourth; cannot merge until the owner renews the expired window and all required checks pass. Do not widen this PR into Communication and Media repairs. |

### #1612 scope verification

The Gateway deployment workflow retains its deployment, live health and Worker-version verification steps; the document-pathway canary workflow is reduced to read-only health/version checks. The PR does not edit branch protection, required-check configuration, Firestore rules, or index publication. It adds a regression workflow to guard against production Firestore canary reintroduction; that does not make a check newly required.

**Residual caveat:** `.github/workflows/stamp-production-canary.yml` no longer auto-runs after Gateway deployment, but it remains manually dispatchable and still contains production Firestore fixture access. Therefore #1612 removes the automatic deployment/document-pathway canary traffic, not every possible manually dispatched production canary. Keep it unused unless the owner separately authorizes a review of that workflow.

### Next quota-reduction lanes

1. **Portals Control Unit listener scoping:** scope its 11 Firestore listeners to the active PCU pane; unsubscribe on portal/pane exit; deduplicate the six identity/member queries and avoid remounting the same query on tab changes.
2. **My Documents N+1:** `getMySignedDocuments()` reads the signatures query then performs up to one additional `getDoc()` per row without a direct archive URL. Replace with a batched/server-projected register response and preserve authorization and archive-link checks.
3. **Quota stop policy:** Firestore `RESOURCE_EXHAUSTED` / gRPC code 8 must fail immediately (zero retries); do not exponentially retry a daily quota exhaustion. Retain only a small bounded retry for non-quota transient transport errors, with a total-wait cap and no permission/auth retries.
4. Keep the payment owner polling budget at the tested 30-second cadence while visible and paused when hidden.

**D44 owner data request (read-only):** Please provide today's Firestore Usage totals and limits for document reads, writes and deletes, the reset date/timezone, and Query Insights' top query IDs/hashes with execution counts, documents scanned/read, collection/path and time window; do not share credentials or record contents.

## D68 — dynamic Firestore rule match

Yes. `firestore.rules` contains a dynamic nested match at lines 818 onward:

`match /pcuTenants/{tenantId}/{collectionName}/{recordId}`

It is **not** a global catch-all. It is nested beneath `match /pcuTenants/{tenantId}`.

- **Read:** administrator, or (only for tenant `irpa`) the Executive Director and only for `nodes`, `mandates` and `jobDescriptions`.
- **Create:** administrator with `tenantId` matching and `recordOrigin == "ACTUAL"`, plus collection-specific schema checks. Permitted child collection names are constrained by the explicit create branches: `nodes`, `reportingEdges`, `duties`, `mandates`, `jobDescriptions`, `dutyAssignments`, `delegations`, `escalationPolicies`, `workflowDefinitions`, `workflowInstances`, and `auditEvents`. A separate Executive Director branch can create only the narrowly shaped job-description approval/return audit events.
- **Update:** administrator updates are limited to the named operational collections and tenant/permission-marker conditions; the Executive Director update branch is limited to the job-description review transition; an authenticated identity may acknowledge only its own assigned `dutyAssignments` record.
- **Delete:** denied for every child collection.

There is no generic permission to read, create, update or delete arbitrary collection names under all tenants.

## D68 — deadline-related write-path inventory

Line references below refer to main c43a7633196cc08f73d2d5a0cfdd70c40f228d34.

| Operation / record | Write path | Source and line | What is written |
|---|---|---|---|
| Manual grant opportunity create | Direct client → Firestore | `src/pages/GrantIntelligencePortal.jsx:514-515` | Payload includes `deadline`; `addDoc(collection(db,"grantOpportunities"), payload)`. |
| Manual grant opportunity status change | Direct client → Firestore | `src/pages/GrantIntelligencePortal.jsx:522` | `updateDoc` updates status and timestamps; it does not change the deadline field. |
| Automated grant discovery | Cloud Function Admin SDK → Firestore (not Gateway) | `functions/grantCrawler.js:203,219,228` | Reads existing opportunity, derives a deadline hint, preserves an existing manual deadline, and `ref.set(payload)` creates new opportunities. Existing rows use merge updates at the following lines. |
| Grant reporting obligation create | Direct client → Firestore | `src/components/DonorFunderRelations.jsx:33`; shared writer `src/firebase/data.js:43` | `createRecord` writes the `grantReportingObligations` record and its `dueDate` as Draft. |
| Submit reporting obligation for approval | Client request → Gateway → Firestore REST | `src/components/DonorFunderRelations.jsx:33`; `src/firebase/financialApproval.js:10,23`; `drive-gateway/src/financialApprovalRoutes.mjs:107-114` | Gateway verifies initiator/approver eligibility, updates approval status and writes the financial-authority audit. |
| Mark reporting obligation submitted | Direct client → Firestore | `src/components/DonorFunderRelations.jsx:34`; shared writer `src/firebase/data.js:198` | `updateRecord` changes status to Submitted and records submission date. Firestore rules restrict the allowed fields and Draft owner. |
| Approver assignment / approval / rejection of reporting obligation | Gateway → Firestore REST | `drive-gateway/src/financialApprovalRoutes.mjs:120-135` | Updates approver assignment or decision status and writes an audit record. |
| Automated parallel grant crawler deadline | Cloudflare Worker → D1 (`GRANTS_DB`), not Firestore | `cloudflare/grant-crawler-parallel/src/index.js:511` | Upserts `grant_opportunities.deadline_at` with the discovered deadline and fit/status metadata. |
| Grant pipeline evaluation | Cloudflare Worker → D1 | `cloudflare/grant-crawler-parallel/src/index.js:582-598` | Writes evaluation/eligibility state; does not change the deadline date. |
| Grant pipeline stage | Cloudflare Worker → D1 | `cloudflare/grant-crawler-parallel/src/index.js:601-610` | Upserts stage and notes; does not change the deadline date. |
| Grant evidence submission | Cloudflare Worker → D1 | `cloudflare/grant-crawler-parallel/src/index.js:621-642` | Inserts evidence for a grant call; does not change the deadline date. |
| Grant pipeline calls list | Read only | `cloudflare/grant-crawler-parallel/src/index.js:562-580` | GET reads D1; no write operation. |

The two principal deadline registers are therefore distinct: Firestore `grantReportingObligations` (manual donor reporting deadlines) and the Grant Intelligence opportunity records (Firestore manual/Cloud Function paths plus D1 crawler `deadline_at`). The pipeline evaluate/stage/evidence endpoints are related D1 workflow writes, not deadline-date writes.


### Additional operational due-date writers

The grant-specific table above is not a complete inventory of every date that an IRPA workflow may treat as a deadline. The following independent operational records also persist due-date fields; they are not additional Firestore grant-opportunity collections:

| Operation / record | Write path | Source | Persisted date fields |
|---|---|---|---|
| Central organisational authorisation request | Authorization & Approvals UI → createAuthorizationWorkflow → Firestore workflowActions | src/pages/AuthorizationWorkflow.jsx; src/firebase/authorizationWorkflow.js | decisionRequiredBy plus category-specific applicationDetails such as donorDeadline, submissionDeadline and quotationDeadline. The service stores category details in the workflow record; they are not written to grantOpportunities by this path. |
| Governance Actions / Decisions | Governance Workspaces → shared createRecord helper → direct Firestore | src/pages/GovernanceWorkspaces.jsx; src/firebase/data.js | dueDate in the actions and decisions records. The collection is selected by the active workspace. |
| Meeting Room action item | Meeting Room → POST /api/meeting-actions/create → Gateway → Firestore | src/pages/MeetingRoom.jsx; drive-gateway/src/meetingServices.mjs | dueDate is sent from the meeting action form as action.deadline. This is an action register write, not a Grant Intelligence write. |
| Organisational working-responsibility assignment | Working Relationships UI → direct Firestore setDoc | src/pages/OrganisationalWorkingRelationships.jsx | dueDate in organisationalResponsibilities. The module expressly does not grant portal or signature authority. |
| Communications / Media operation | Communications & Media UI → Firestore batch write plus audit | src/pages/CommunicationMediaOperations.jsx | dueDate, startDate, nextReview and expiryDate fields in communicationOperations. |
| Controlled document issuance | Document issue UI → document lifecycle Gateway → Firestore documents | src/documents/irpaDocumentTypes.mjs; src/documents/IrpaDocumentIssueWorkspace.jsx; drive-gateway/src/documentLifecycle.mjs | Type-specific date fields include requiredByDate, closingDate, paymentDueDate, retirementDate, periodStart and periodEnd. These are persisted as fields on the issued document, distinct from a central deadline register. |

Accordingly, the code has multiple business-specific date fields and write paths. It does not expose one universal deadline register that consolidates these records. A future consolidated deadline view would need an explicit read model and source-specific authorization; it should not broaden Firestore rules or silently combine confidential records.

## D72 payment/key safety PRs (draft only)

- [#1615 — Payment route safety and owner-run trial checklist](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1615) remains draft at head d14f7a554924d7b8d85937c89506b1290945680c. All 14 triggered checks on that head completed successfully; 16 other matrix/workflow checks were skipped, and no check failed. PDF E-Signature [51927690964](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690964), Finance approval [51927690893](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690893), signature security [51927691003](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927691003), organisational/signature matrix [51927691000](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927691000), Signature Portal Migration [51927690475](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690475), IRPA Release Build [51927690905](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690905), Firebase-free governance migration [51927690491](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690491), independent readability [51927690517](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690517) and consolidated register [51927690973](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690973) all passed. Production Promotion Gate [51927690998](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690998) was skipped. The PR is still draft, unmerged, and has not been deployed or tested against production. Rebase/update against main 5ee92dc and rerun before merge. The draft Finance resolver checks active identity against designatedFinanceOffice, but its stored authorisedFinanceUids list is not checked by financePdf; that per-person scope must be resolved before treating Finance access as fully least-privilege.



### #1615 source-control review

The #1615 code path now establishes the following controls in its draft branch (not yet merged or deployed):

- New records default to TRIAL provenance: recordOrigin=TRIAL, environment=TRIAL, trialData=true, fixture=true and a fixtureRunId, with confidentialityLevel=L2. ACTUAL provenance requires both a live Gateway actual-data gate and explicit payer dataMode=ACTUAL plus actualDataConfirmed=true. Source: drive-gateway/src/paymentSheet.mjs:336–351, 618, 692 and 752.
- Full-sheet/source, oversight, requester, owner-collection and designated-Finance PDF reads write audit events to paymentSheets_audit. Source: drive-gateway/src/paymentSheet.mjs:351, 532, 538, 567, 593 and 901.
- Full-sheet access is bounded to requester/document owner and the two verified oversight authorities; Finance PDF requires the resolver to authorize the exact stored designatedFinanceOffice. No general Administrator bypass was found in these routes. Source: drive-gateway/src/paymentSheet.mjs:520–550 and 892–902.
- Owner collection requires a verified matching email and UID-bound, expiring session; forwarding the link alone is insufficient. Non-owner signer copies pass the irreversible raster-only verifier and signer routes reject original/source requests.

Correction: main has no PAYMENT_SHEET_MODULE_ENABLED flag. The payment-sheet routes are dispatched under ESIGN_MODULE_ENABLED, which is true in the live Gateway. The payment-sheet route is therefore active in production. SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED is also true in source and live runtime; preserve it. No production invitations, records, sign links or payment trials were run by this assignment.

Both payment PRs are drafts. Synthetic unit/regression tests do not constitute the prohibited live signing/payment trial. No invitations, payment records, signer links, owner links or production trial operations were run.

## D70 — Payment confidentiality and access-control review

This review is against the currently deployed main commit 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9 (Gateway Worker Version 77ce65b5-f97d-4f3b-a94d-5d1c008f7b95). The live payment-sheet route is enabled by ESIGN_MODULE_ENABLED=true. The D72 safeguards in PR #1615 are not in this deployed commit. This is a source review, not a production access test.

| Control question | Finding | Residual risk / status |
|---|---|---|
| Can a signer see the whole sheet or another signer's row? | The signer-copy route requires the sheet ID, signer ID, a matching hashed session token, an unexpired session, matching authenticated UID, verified email and exact invitation email. It returns only that signer's stored copy and verifies the copy hash/original-hash binding. | No code path found that gives an ordinary signer the original or another signer's copy. The owner, requester, ED and DIO full-sheet path is separate. |
| Can Administrator / Primary Administrator bypass the full-sheet guard? | The full-sheet route allows requester/document owner, a valid owner collection session, or a verified ED/DIO oversight role. There is no Administrator/Primary Administrator fallback in this route. | Maintain negative tests for both administrator identities when the payment regression suite is rerun. |
| Who can access Finance PDF? | In deployed main, the Finance resolver permits an activated identity matching broad Finance/ED roles or Finance department/unit membership. The roles include Executive Director and Accounting Officer. | This is a broad role/department gate and the Finance PDF read is not separately audited in the deployed code. PR #1615 changes the draft resolver to require an activated Member/Employee whose normalized office/department/unit matches that sheet's designatedFinanceOffice. However, although the draft stores authorisedFinanceUids on the record, the Finance route does not check that UID list; individual per-record allowlisting remains unresolved. |
| Are sensitive particulars encrypted? | The main implementation encrypts the particulars payload with AES-256-GCM; the AAD binds the sheet ID, signer ID and particulars version. The encrypted payload contains mobile/bank particulars such as number, registered/account name, bank and account details. | Signer names/emails, payment amounts, currency, method, status, UIDs, hashes, timestamps and audit metadata remain plaintext in the payment record. The main Gateway uses one Worker secret binding, IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY, without ciphertext key-version identifiers or a supported rotation/recovery routine. |
| What appears in emails and URLs? | Invitation and owner-collection messages are link-only in source; the signer link contains the opaque sheet/signer identity and a bearer invitation token. The particulars, names, amounts and bank details are not deliberately placed in the URL. Owner collection additionally requires fresh verification of the exact configured owner email and a short-lived session. | The bearer token is still a credential in the query string. Forwarding alone is blocked by UID/email/session checks, but URL access logs and third-party mail/browser telemetry are not exhaustively provable from repository source. No explicit particulars logging was found; this is not a guarantee about platform-level logs. |
| Are signer PDFs flattened and metadata-free? | The signer-copy verifier checks raster image XObjects, absence of font resources and annotations, and absence of text/metadata structures before dispatch; signer-copy hashes are checked on retrieval. No signer source-PDF fallback is allowed. | The original requester PDF is retained for the owner-side source path and is not rewritten to remove its original metadata. No QR-generation path for payment sheets was found. |
| Are full-sheet and Finance reads audited? | getAudit records an audit-view event. | In deployed main, getFullSheetAsset, financePdf and oversightOverview do not append dedicated read events. PR #1615 adds data-minimal read events for signer-copy, source PDF, compiled full sheet, requester view, owner collection, oversight view and Finance PDF, but that code remains in an unmerged draft. |
| Is there a formal confidentiality classification and trial provenance? | The main record constructor does not persist a formal confidentialityLevel/accessPolicy, nor the D72 recordOrigin, environment, trialData and fixtureRunId fields. | PR #1615 adds a default L2 confidentiality marker and TRIAL-by-default provenance in its draft branch. It is not merged or live. |

**Key custody:** the encryption key is a Gateway-only Worker secret and is not a staff credential. Ordinary staff, signers, ED, DIO and Finance users should not receive key values to perform their duties. PR #1616 introduces a separate versioned key-ring binding/selector and in-memory rotation helpers, but it is still draft; no key-ring secret or active version was provisioned, no ciphertext migration was executed, and no key was rotated in this assignment.


## Superseding CI and release snapshot — 26 December 2026, 09:15 Tanzania

This status section supersedes earlier queued descriptions above where a newer run has completed.

- **Main:** edad6187404b946998a37e30912b51950380f65a. The main-head Firebase Hosting deployment and live identity verification succeeded: [run 51919231371](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51919231371). Firebase Hosting reported HTTP 200 and the exact main build stamp. Cloudflare frontend remains on its observed older stamp 134839ac015289ff9d1652c430f9529eff3ed51f; the latest workflow is health-only verification, not deployment. Gateway remains on 822af7aca2a5a0798a369b9794874ad7e615bbe4.
- **#1611:** merged as edad6187404b946998a37e30912b51950380f65a.
- **#1612:** still draft/open, not merged. Its 72 recorded checks include successful build, frontend build, Gateway tests, contracts and consolidated register; no failed/pending check was present in the latest fetched check set. This is technically ready for owner review, but the D44 quota and D66 configuration owner gates still apply. [PR #1612](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1612).
- **#1613:** still draft/open; independent readability and integrity checks passed, but the latest workflow set still had the full tests/build/dependency audit in progress and other CI jobs queued. Do not merge yet. [PR #1613](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1613).
- **#1610:** still draft/open. The latest run set includes cancelled jobs, so it is not yet a clean required-check pass. Earlier cross-portal authenticated browser failures and the expired repair window remain the reason not to promote it. [PR #1610](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1610).
- **#1616:** still draft/open, not merged. The latest recorded build, regression, PDF E-Signature, Signature Portal Migration, security/integrity, readability and consolidated-register checks are green. It changes only Gateway code/tests and key-lifecycle documentation. No production secret was created, read, changed or rotated; no migration or deployment occurred. [PR #1616](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1616).
- **#1615:** still draft/open, not merged. The PDF trailer Info access failure was corrected, but the next check run exposed a second sanitization assertion: pdf-lib repopulates a default Producer value (pdf-lib https://github.com/Hopding/pdf-lib) after save, while the test expects an empty Producer string. The latest current-head failures are [build run 51926228073](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926228073), [signature-regression run 51926235477](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926235477), and [migration verify run 51926235529](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926235529). Another build and the consolidated register were queued/in progress when this snapshot was taken. Latest PR head: 6636e380dbdb4ff7253f9a7f1aadf40ffbcf8825. The second metadata issue is not yet fixed; therefore #1615 and dependent payment release remain blocked.
- **#1617 report:** draft documentation PR, not merged. It carries the D72 deployment/quota report, expanded D68 due-date write-path inventory, and D70 payment confidentiality findings. [PR #1617](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1617).

### Release conclusion

The report is ready for owner review. The payment feature is **not** released to live production: #1615 has failing regression/security-related checks; #1616 is draft-only; no payment trial, invitation, signer/owner link access, secret operation, Gateway deployment, feature activation, Firestore rules publication or index publication was performed. The office-document upload source flag remains ON (SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED = "true"); the Gateway has not yet been advanced to the source revision containing the latest office-owned upload attribution implementation.

The owner must supply current Firestore Usage/Query Insights values before the D44 quota gate can be marked satisfied. Do not infer current daily totals from historical quota exceptions. The separate D66 V2 configuration discrepancy in the Gateway release config must also be resolved before redeployment.


## Current-head CI refresh — 26/12/2026, 12:17 Tanzania time

This is a newer point-in-time workflow refresh for the D72 lanes. It supersedes the earlier #1615 failure/head note above where the current PR head differs; it does not change any merge, deployment or owner-approval gate.

- **Main:** remains `edad6187404b946998a37e30912b51950380f65a`; no newer main commit was observed.
- **#1612:** head `007956d5de4d0aaded4932d85ab67882780e0176`; all returned workflow runs are complete: 31 successful, 17 skipped, zero failed, zero pending/queued. PR remains draft/open/unmerged. The D44 usage/Query Insights evidence and D66 V2-config resolution still prevent marking the Gateway redeploy gate complete. [PR #1612](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1612).
- **#1613:** head `b7c02c468959ecd6311dc621acede437ece4c26f`; 5 successful, 16 skipped, 3 in progress, 1 pending and 11 queued; zero failures at this observation. Do not treat as a completed required-check pass or merge it ahead of #1612. [PR #1613](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1613).
- **#1615:** current head has advanced to `0a9734d84b657f60e235d8123004899c9f5861b1`. Its fresh workflow set reports 0 success, 0 failure, 8 pending, 24 queued and 17 skipped; no new-head failures were reported at this observation. PDF E-Signature [51926754023](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926754023), Signature security regression [51926753870](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926753870), Release Build [51926753965](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926753965), Signature Portal Migration [51926754694](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926754694) and Consolidated Test Failure Register [51926754075](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926754075) had not completed. Production Promotion Gate [51926754141](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926754141) is skipped because the PR remains draft. The producer-metadata repair is in the new head but is not yet validated by completed current-head CI. [PR #1615](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1615).
- **#1616:** head `b5677a64a130e46e4cb584f158e306a60825d07a`; 30 successful, 17 skipped and 2 cancelled, with no active or failed run in the returned set. It is not an all-green integration snapshot because two jobs were cancelled; remain draft and do not merge before reconciling it with #1615's shared service/tests. [PR #1616](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1616).
- **#1617:** report PR remained draft/open; at the pre-update observation its own current checks had 1 in progress, 1 pending and 7 queued, with no failure reported. This report update itself will trigger a fresh CI set. [PR #1617](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1617).

**No operational state changed:** no production login or data access, no payment/signer/owner trial activity, no invitations or link access, no secrets or credentials, no rules/index publication, no Gateway/Cloudflare deployment, no payment feature activation. The document-upload source setting remains ON. The report and its PR remain draft and are for owner review only.


## Latest D72/D71 implementation addendum

**Current draft heads:** #1610 137e32b0a08f1a5676744fa5c2777c4aa0ec5329; #1613 b7c02c468959ecd6311dc621acede437ece4c26f; #1615 63fef5cbe910f314143d480214fe3bdb184f64b1; #1616 b5677a64a130e46e4cb584f158e306a60825d07a. These remain draft PRs; main is still edad6187404b946998a37e30912b51950380f65a.

### D71 rollout flags added
- #1610 now uses opt-in flag `VITE_GRANT_NOTIFICATION_LISTENER_SCOPE_ENABLED`. Unset/OFF preserves the legacy global GrantOpportunityNotifications listener. ON limits mounting to the active Grant Intelligence portal. The policy remains in the existing App shell; the extra helper under the protected shared-components directory was removed after CI flagged it. No deployment setting was changed.
- #1613 now uses opt-in flag `VITE_PAYMENT_SHEET_REDUCED_POLLING_ENABLED`. Unset/OFF preserves the legacy 10-second polling and hidden-tab behavior. ON uses a 30-second interval, pauses while hidden, and refreshes when visible again. Tests cover both flag states. No deployment setting was changed.
- Both flags default OFF unless the owner explicitly sets the corresponding build environment value. These optimizations are not active in production while the flags remain unset.

### D72 payment-read and owner acceptance updates
- #1615 now audits successful signer masked-copy retrieval as `PAYMENT_SIGNER_MASKED_COPY_READ` after verified session, signer identity, private-asset and copy-hash validation. The audit records signer UID/capacity and no names, amounts or particulars.
- The three-signer Gateway regression now checks all six directions: every signer is denied both other signers' copy routes and invitation tokens.
- The owner-only checklist now requires a 390×844 mobile viewport (360×800 where available), no horizontal scroll/clipped signer row, and under 60 seconds from opening each invitation to displaying that signer's authenticated masked copy (excluding inbox-delivery latency). This remains a checklist only; no invitations or trial were run by the assistant.
- #1615 and #1616 still modify shared payment service/test files; reconcile/rebase and rerun the combined full checks before merging either. Payment module remains OFF; office document upload remains ON.

**Release boundary unchanged:** no production login, real or trial records, invitations, signer/owner links, payment execution, rules/index publication, secrets or deployment actions were performed by the assistant. Owner quota evidence and D44 approval remain prerequisites to Gateway redeploy.


## Superseding D72 payment CI refresh — 26/12/2026, 12:22 Tanzania time

This section supersedes the #1615 and #1613 workflow snapshots above where a newer run is available. It records source and CI state only.

- **#1615** remains draft/open/unmerged at `63fef5cbe910f314143d480214fe3bdb184f64b1`. The PDF E-Signature Tests workflow [run 51927491160](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927491160) has now passed. The immediately preceding head `881cb2e` exposed a test-side metadata-mutating load: `PDFDocument.load(bytes)` used its default metadata update and inserted pdf-lib's Producer value during the test inspection. The test now loads the signed PDF and generated Finance PDF with `{updateMetadata:false}`, so the assertion inspects the stored document without modifying its metadata in memory. This is a regression-test correction, not a waiver of the PDF metadata requirement. On current head, other checks had not completed at this observation: Signature Portal Migration [51927491183](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927491183) was in progress; Consolidated Test Failure Register [51927490754](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927490754) and Independent Readability [51927490609](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927490609) were pending; Security Baseline [51927491090](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927491090), Signature security regression [51927490571](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927490571), Gateway syntax [51927490785](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927490785), Release Build [51927490592](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927490592) and Entrypoint Integrity [51927490777](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927490777) were queued. Production Promotion Gate [51927491267](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927491267) was skipped because the PR remains draft. No promotion-ready claim is made.
- **#1613** remains draft/open/unmerged at `b7c02c468959ecd6311dc621acede437ece4c26f`; latest returned runs had 17 success, 16 skipped, 2 queued, 1 in progress and zero failure. Polling-budget test [51926370668](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370668), Signature Portal Migration [51926370877](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370877) and Consolidated Test Failure Register [51926370577](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370577) passed. Release Build [51926370650](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370650) remained queued; do not describe this PR as fully passed or merge it ahead of #1612.
- **#1612** remains draft/open/unmerged, with 31 successful, 17 skipped, and no failed or active returned workflow runs. This technical CI snapshot does not satisfy D44 or D66 owner gates, and the PR was not merged.
- **#1616** remains draft/open/unmerged; its previous completed workflow set had 30 success, 17 skipped and 2 cancelled. It still requires a clean integration rerun and reconciliation with #1615 shared service/tests.

No main merge, feature flag change, production login, data access, invitation, signer or owner link access, payment trial, secret/credential operation, rules/index publication or Gateway/Cloudflare deployment occurred. `SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED = "true"` remains ON in source; `PAYMENT_SHEET_MODULE_ENABLED` remains OFF in main configuration.


## Main movement and deployment audit — 26/12/2026, 12:27 Tanzania time

### Main branch and automatic deployment

Main advanced from `edad6187404b946998a37e30912b51950380f65a` to `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9` when the separate document-authorization PR [#1618](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1618) was merged. That merge is outside this D72 lane; its change files are limited to the staff-form authorisation router, tests and settings UI.

The main push triggered automatic Cloudflare production deployments:

- **Gateway:** [run 51927090278](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090278) completed successfully. The exact deployed source commit is `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`; Worker version `77ce65b5-f97d-4f3b-a94d-5d1c008f7b95`; deployment verification records one active Worker version at 100% traffic. Its production health reports V2 false, mode `disabled`, canary count zero and document issuance enabled. The workflow's production data canary was skipped because Firestore quota was exhausted. No secret sync occurred.
- **Frontend:** [run 51927090313](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090313) completed successfully. Worker version `daf1feb0-bd75-4cbe-b734-54759e1cc826`, build commit `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`; live build identity, assets and health checks passed.
- **Firebase Hosting:** [run 51927090477](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090477) remained queued at the latest observation. Do not claim the Firebase Hosting build was updated to this commit.
- The separate [Deploy IRPA Google Drive Gateway run 51927090420](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090420) failed closed at `RELEASE_ALREADY_ROLLED_BACK`. Its rollback step attempted Wrangler deployment but failed before deployment because the rollback job had not installed the Gateway dependencies (including `pdf-lib`, `jszip`, `jose` and other packages). The exact no-secret-sync deployment above had already succeeded; no second deployment or rollback was verified from this failed workflow.

**Important config distinction:** the current main `drive-gateway/wrangler.toml` has `SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED = "true"`, and still declares `IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS = "true"` and `IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS = "true"`. The successful deployment workflow applied explicit release overrides and the live health endpoint confirmed V2 disabled. The source/runtime mismatch remains and needs correction in the deployment source-of-truth before a future deployment. This report does not alter those settings. The D44 quota gate remains unresolved: the production data canary was skipped due to exhausted quota; current reads/writes/deletes and Query Insights evidence must still come from the owner.

### D72 PR state against the new main

All four open D72 PRs still show base SHA `e558b0e6803ca419f64b1fbf188fae7ca6aa0aaf`, while main is now `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`. Reconcile/rebase each D72 branch onto current main before any merge; none was merged or marked ready by this work.

- **#1615** current head `d14f7a554924d7b8d85937c89506b1290945680c`, draft/open/unmerged. Latest observed tally: 4 success, 0 failure, 17 skipped, 3 pending, 20 queued, 5 in progress. The passed items include PDF E-Signature on prior head `63fef5c` (run [51927491160](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927491160)) and Release Build on the new head (run [51927690905](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690905)); the newest head's PDF suite [51927690964](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690964), security regression [51927691003](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927691003), Consolidated Failure Register [51927690973](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690973) and Signature Portal Migration [51927690475](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690475) were still pending/queued/in progress in the current-head snapshot. Production Promotion Gate [51927690998](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690998) is skipped. The signed-PDF serialized-byte assertions are a test hardening change, still awaiting validation.
- **#1612** head `007956d5de4d0aaded4932d85ab67882780e0176`, 31 success, 17 skipped, zero failure or active run; still draft. D44 quota evidence and deployment source/config owner gate remain unresolved.
- **#1613** head `b7c02c468959ecd6311dc621acede437ece4c26f`, 17 success, 16 skipped, zero failure, 2 queued, 1 in progress; still draft. Polling budget, Signature Portal Migration and Consolidated Failure Register passed; Release Build and Authorization Functions Integration Gate remained queued.
- **#1616** head `b5677a64a130e46e4cb584f158e306a60825d07a`, 30 success, 17 skipped, 2 cancelled; still draft. Clean integration rerun and reconciliation with #1615 are required.
- **#1617** remains the D72 report PR, draft/open/unmerged. This update will trigger a fresh report-branch CI set.

No payment module was enabled, no D72 branch was merged, no payment invitations/trials/signatures or owner/signer link accesses were performed, and no rules/index or secret changes were made. This report records the automatic #1618 deployment as an external main-push consequence, not as a D72 release decision.


## Latest PR refresh — 26/12/2026, 12:27 Tanzania time

This refresh supersedes the earlier PR check counts recorded above.

- **#1615** remains draft/open/unmerged at `d14f7a554924d7b8d85937c89506b1290945680c`, with base still `e558b0e6803ca419f64b1fbf188fae7ca6aa0aaf` (main is `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`). Current run tally is 10 success, 0 failure, 17 skipped, 1 pending, 17 queued, 4 in progress. Release Build [51927690905](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690905), Readability Release Gate [51927690517](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690517), Firebase Entrypoint Integrity [51927690930](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690930), Signature Portal Migration [51927690475](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690475) and Consolidated Failure Register [51927690973](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690973) have passed on this head. PDF E-Signature [51927690964](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690964), Signature security [51927691003](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927691003), Security Baseline [51927690500](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690500), Gateway syntax [51927690666](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690666) and the other queued/running checks are not completed. Production Promotion Gate [51927690998](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927690998) is skipped because the PR is still draft. No merge/release is permitted by this status.
- **#1613** is now complete at its current head `b7c02c468959ecd6311dc621acede437ece4c26f`: 20 success, 16 skipped, zero failure, zero queued/pending/in-progress. Its Release Build, Authorization Functions Integration Gate, Signature Portal Migration, Consolidated Failure Register and readability checks all passed. It remains draft/open/unmerged and requires rebase/reconciliation against main `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9` before any merge decision.
- **#1612** remains 31 success, 17 skipped, zero failure/active on its old base. It remains draft/open/unmerged and requires owner D44/D66 resolution plus base reconciliation.
- **#1616** remains 30 success, 17 skipped, 2 cancelled, zero failures/active. It remains draft/open/unmerged; cancelled runs must be rerun before treating integration CI as complete.
- **Firebase Hosting** for main `5ee92dc` remains queued as of this observation ([run 51927090477](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090477)); the existing Firebase Hosting stamp was therefore not advanced by any verified completed run in this audit.

The current D72 report itself remains a draft PR. This refresh makes no source/runtime configuration changes and does not publish rules, sync secrets, merge PRs or initiate production actions.


## Final current-head check and hosting confirmation — 26/12/2026, 12:33 Tanzania time

### Firebase Hosting release completed

The formerly queued Firebase deployment is now complete. [Run 51927090477](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090477) succeeded on main commit `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`. The build step used `VITE_BUILD_COMMIT=5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`; Firebase Hosting reported release complete; live index and every JavaScript asset matched that SHA; independent verification returned HTTP 200 and the exact build identity. The verified live HTML contains build stamp `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9`.

### Latest #1615 CI

PR #1615 remains draft/open/unmerged at `d14f7a554924d7b8d85937c89506b1290945680c`. Its newest fetched workflow snapshot is **32 success, 0 failure, 0 cancelled, 17 skipped, 0 pending, 0 queued and 0 in progress**. PDF E-Signature, signature-security regression, Finance approval/access, organisational/signature matrix, Release Build, Signature Portal Migration, Readability, Gateway syntax, Consolidated Failure Register and the other executed workflows passed. The Production Promotion Gate is still **skipped** because the PR remains draft; skipped does not equal a release approval. The PDF metadata test hardening on this head verifies no serialized Info trailer reference/Producer field and loads artifacts using `updateMetadata:false`.

### Base reconciliation — no branch is current with main yet

A compare against main `5ee92dc14cd0fd46034ed774df550f62a6ce0eb9` shows every D72 PR/report branch diverged and is **20 commits behind main**:

| PR | Head-only commits | Main-only commits | State |
|---|---:|---:|---|
| #1612 | 17 | 20 | Draft/open |
| #1613 | 6 | 20 | Draft/open; latest checks 20 success, 16 skipped, no failures |
| #1615 | 92 | 20 | Draft/open; latest executed checks 32 success, 17 skipped, Promotion Gate skipped |
| #1616 | 22 | 20 | Draft/open; 30 success, 17 skipped, 2 cancelled |
| #1617 | 16 | 20 | Draft/open report |

The PR #1615 comparison reports a divergent but mergeable diff state; no rebase/update, merge, or ready-for-review action was taken. The branch is not safe to treat as promotion-ready until it is reconciled with main and the full checks plus owner gate are rerun. The #1612/#1613 green CI snapshots likewise need base reconciliation before merge.

No live operation was initiated by this D72 update. The already-observed Gateway, Cloudflare frontend and Firebase Hosting production deployments were triggered by the separate #1618 main merge; the payment route PR remains unmerged and its payment module remains OFF. The D44 quota evidence is still missing, and the successful Gateway deployment's production data canary remained skipped due to exhausted Firestore quota. Main source continues to show document upload ON; V2 source/runtime configuration mismatch remains documented above.


## Superseding D72 / D70 / D68 snapshot — 26 December 2026, 12:35 Tanzania

This section supersedes the earlier 09:15 snapshot and prior host/version summaries above.

### Current main and production hosts

Main HEAD: 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9.

| Host / service | Exact verified identity | Evidence |
|---|---|---|
| Cloudflare frontend irpa-digital-board-governance-frontend.irpa-governance.workers.dev | Build stamp 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9; Worker Version daf1feb0-bd75-4cbe-b734-54759e1cc826; all 10 emitted static assets matched the build; live health passed. | [Deploy and live asset verification run 51927090313](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090313) |
| Firebase Hosting irpa-digital-board-governance.web.app | Build identity 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9; HTTP 200; index and every JavaScript asset exactly match that build. | [Deploy and exact-asset verification run 51927090477](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090477) |
| Cloudflare Gateway irpa-google-drive-gateway.irpa-governance.workers.dev | Commit 5ee92dc14cd0fd46034ed774df550f62a6ce0eb9; Worker Version 77ce65b5-f97d-4f3b-a94d-5d1c008f7b95; deployment ID 716fb4e2-25bb-4dfb-842a-e848739e391f; one active version at 100%; exact health identity and disabled V2 state verified. | [No-secret-sync production deployment and final verifier run 51927090278](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090278) |

There is no single universal web build number. The authoritative frontend build stamp is the main commit above; Cloudflare Worker Version IDs are separate host-specific deployment identifiers.

### Gateway runtime flags and duplicate deploy path

- The no-secret-sync Gateway workflow validated config/documents-pathway-release.json (documentsV2=false, mode=disabled, zero canary UIDs, frontend V2=false) and passed explicit false overrides to the production Worker. Live health confirmed documentPathwayV2Enabled=false, documentPathwayV2Mode=disabled, documentPathwayV2CanaryCount=0, documentIssuanceModuleEnabled=true, documentGovernanceEnforced=false, and officeDocumentUploadEnabled=true.
- The committed drive-gateway/wrangler.toml still contains default IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS=true and IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS=true, while the validated release JSON says false. The production workflow override wins for this verified live release, but the source defaults and release configuration are inconsistent and should be aligned in a scoped draft. Do not change SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED; it remains true.
- The live payment-sheet route is active: featureModuleDispatcher.mjs gates /api/payment-sheets on ESIGN_MODULE_ENABLED, and the production Wrangler config has ESIGN_MODULE_ENABLED=true. There is no separate PAYMENT_SHEET_MODULE_ENABLED flag. Main payment-sheet records still lack D72 TRIAL-first provenance fields and the L2 classification; PR #1615 has not been merged, so those safeguards are not live.
- A second legacy workflow, [Deploy IRPA Google Drive Gateway run 51927090420](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51927090420), failed preflight because it detected the target commit was already live with V2 disabled and refused a queued V2 re-enable (RELEASE_ALREADY_ROLLED_BACK). Its failure-handler rollback build then failed bundling 14 unresolved Gateway dependencies, including pdf-lib, jszip, fast-xml-parser, jose and unpdf. It did not produce a successful second deployment. The successful no-secret-sync release above is the verified live deployment. The draft titled chore(gateway): enforce a single production deployment path remains unresolved; do not use the legacy workflow as a release path.

### Firestore quota gate

The production Gateway deployment log explicitly records that the production data canary was intentionally skipped because Firestore had confirmed RESOURCE_EXHAUSTED. No exact current daily read/write/delete totals or Query Insights sample were available from this repository evidence.

- Do not describe production Firestore quota as healthy.
- The owner must provide current Firebase Console Usage totals (reads, writes and deletes with limits/date/timezone) and top Query Insights query IDs/hashes, execution counts, documents scanned/read and the time window.
- Keep the owner D44 gate closed for production data canaries and any quota-dependent activation. No quota metrics were read by the assistant, no paid upgrade was made, and no production Firestore fixture/canary operation was initiated by this assignment.

### Payment confidentiality and D70 correction

The production Gateway now runs main 5ee92dc, but the payment implementation on that commit is still the pre-D72 code:

- ESIGN_MODULE_ENABLED=true means the payment-sheet routes are active.
- The production record constructor does not set recordOrigin, environment, trialData, fixture, fixtureRunId or confidentialityLevel=L2. The particulars payload is AES-256-GCM encrypted using the Gateway-only IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY; that key is not a staff credential.
- The production Finance resolver remains broad role/department based, including ED and Accounting Officer roles. Production full-sheet, Finance PDF and oversight reads have no dedicated read event in paymentSheets_audit.
- PR #1615 draft adds TRIAL-by-default provenance, L2 classification, full-sheet/source/oversight/requester/owner/Finance read-audit events, designated-office Finance checks and metadata-free signer/Finance PDFs. Its activated identity resolver matches the sheet's normalized designated office. However the draft stores authorisedFinanceUids but does not enforce that list in the Finance PDF route; it is not per-person least-privilege yet.
- The draft full-sheet route restricts access to requester/document owner, verified owner session, or verified ED/DIO oversight authority; no Administrator/Primary Administrator fallback appears. Ordinary signer copy retrieval remains bound to that signer's verified UID/email, unexpired session token and copy hash. Read-audit events are data-minimal and omit names, amounts and payment particulars.
- PR #1616 adds versioned encryption-key selection/rotation primitives but remains draft. No key-ring secret was provisioned, no existing ciphertext migration was performed, and no key rotation/recovery exercise was run.
- Do not claim the D72 safeguards are in production. No invitations, payment records, real/synthetic trial records, owner links or signer links were created or opened by the assistant.

### Current draft PR checks

All open drafts below still target the old base SHA e558b0e6803ca419f64b1fbf188fae7ca6aa0aaf, while main is now 5ee92dc. Their checks are branch-head evidence only; rebase/refresh onto current main and rerun required gates before merge.

| PR | Current head and CI snapshot | Status / next gate |
|---|---|---|
| [#1615 payment route safety](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1615) | `0a6f9bb3453c86396828373ef5d0d80b1ca1ff15` / main `5ee92dc` | 33 successful, 17 skipped, zero failed. PDF E-Signature [51932626281](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51932626281), Signature Portal Migration [51932626317](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51932626317), Release Build [51932626535](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51932626535), Security [51932626549](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51932626549), Finance CI [51932626634](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51932626634) and Consolidated Register [51932626342](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51932626342) passed. Production Promotion Gate [51933149792](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933149792) passed candidate-proof and gate-proof; logs explicitly state the gate is non-deploying. | Open, marked ready for review, unmerged. Gate proof is not a production release. No invitation, signer/owner-link access, payment record, live signing or payment execution occurred; owner-run acceptance test remains outstanding. |
| [#1616 key ring / rotation](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1616) | Head b5677a64a130e46e4cb584f158e306a60825d07a; 10 checks passed, 20 skipped, no failures. Build, regression, integrity, email contract, PDF, migration, security, readability and register checks are green. | Still draft and unmerged. Reconcile with #1615 before merge; no key was set/read/rotated and no migration was performed. |
| [#1613 opt-in payment polling reduction](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1613) | Head b7c02c468959ecd6311dc621acede437ece4c26f; 13 checks passed, 17 skipped, no failures. Polling read-budget [51926370668](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370668), security [51926370917](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370917), Release Build [51926370650](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370650), independent readability [51926370883](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370883) and regression [51926370903](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926370903) passed. | Still draft and unmerged. The feature is opt-in: flag OFF preserves 10-second polling; ON changes it to 30 seconds and pauses while hidden. The current main production build does not set the flag, so reduction is not active in production. |
| [#1612 remove production Firestore canaries](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1612) | Head 007956d5de4d0aaded4932d85ab67882780e0176; 5 triggered checks passed, 25 skipped, no failures. | Still draft and unmerged. Owner D44 quota confirmation and D66 release-state review remain prerequisites. |
| [#1610 scope Grant listener](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1610) | Head 137e32b0a08f1a5676744fa5c2777c4aa0ec5329; browser [51926578307](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926578307), integrity [51926578333](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926578333) and readability [51926578257](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51926578257) failed. | Still draft. Readability failure reports the Communication and Media shared-file repair window expired after 72 hours; owner-approved renewal is required. Do not bypass the protection guard. |
| [#1611 remove Stage 2 production quota metrics](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1611) | Merged into main 5ee92dc. | Completed. |

### D68 date-field inventory

The D68 date-field inventory above was rechecked against main 5ee92dc. It still identifies multiple business-specific date writers—grant opportunity records, workflowActions, Governance Actions/Decisions, Meeting Room action items, organisational responsibilities, Communications/Media operations and issued documents. These are not a single universal deadline register. Their source-specific access controls should remain separate; do not widen Firestore rules merely to combine their date fields.

### Assignment completion gates still open

1. Owner supplies actual Firestore Usage and Query Insights values; do not infer daily quota totals.
2. Owner/maintainer resolves the duplicate legacy Gateway deployment workflow and aligns the Wrangler V2 defaults with the disabled release JSON, without changing office-document upload.
3. Rebase current draft PRs onto main 5ee92dc and rerun the required checks.
4. Close the authorisedFinanceUids enforcement gap in #1615 before Finance exposure is described as fully per-person least-privilege.
5. Owner performs the permitted signing/payment trial and reports findings. The assistant must not send invitations, create trial/real records, or open signer/owner links.

## Current PR and release status — 26 December 2026, 13:15 EAT

This section supersedes earlier workflow snapshots above wherever newer current-head results are available.

| PR | Current head / base | Latest check state | Boundary |
|---|---|---|---|
| [#1615 payment route safety](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1615) | Merged by owner at c43a7633196cc08f73d2d5a0cfdd70c40f228d34. | 33 triggered checks passed; 17 matrix jobs skipped. Promotion Gate [51933149792](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933149792) passed candidate-proof and gate-proof and explicitly stated it was non-deploying. | Source-only merge with Gateway deploy-skip tags. PAYMENT_SHEET_MODULE_ENABLED remains false. No owner trial, invitation, signer/owner link access or payment execution was performed. |
| [#1616 payment key ring](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1616) | Head ef9ae26e8e5df3fe1d2d79daf419cbd60cd13947, base main c43a763. | 26 successful, 17 skipped, 6 in progress, zero failed at latest observation. | Draft/unmerged, mergeable against main. Wait for current checks to finish. No secret was provisioned, read, rotated or migrated. |
| [#1612 production Firestore canary removal](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1612) | Head 007956d5de4d0aaded4932d85ab67882780e0176, base main c43a763. | Prior head run 31 successful, 17 skipped, zero failed; rerun against the new base before merge. | Draft/unmerged, mergeable; owner quota confirmation is required before canary/production testing. |
| [#1613 Payment Sheet polling reduction](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1613) | Head b7c02c468959ecd6311dc621acede437ece4c26f, base main c43a763. | Prior head run 20 successful, 16 skipped, zero failed; rerun against the new base before merge. | Draft/unmerged, mergeable; polling reduction remains opt-in and is not active in production. |
| [#1610 Grant notification listener scope](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1610) | `e83f567305439ad1ad7b4dc627eb4abe060dd1ff` / base `e558b0e` | Latest runs return `action_required` for 40 checks because the protected shared-file repair window expired. Earlier 14 browser fixture failures matched failures on the main baseline. | Draft/unmerged. Owner-approved repair-window renewal is required; do not bypass or widen the guard. |
| [#1617 D72/D68 documentation report](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1617) | This report branch is being rebased onto current main c43a763. | Documentation-only, one file changed. | Draft/unmerged; current checks will rerun after rebase. |

### D70 residual payment controls

PR #1615 adds signer-copy read event `PAYMENT_SIGNER_MASKED_COPY_READ`, recording only the access event, authenticated UID and capacity—not payment particulars. Full-sheet, Finance PDF and oversight asset read events are still absent. Finance PDF access remains broad role/department-based and does not yet enforce the record's stored `authorisedFinanceUids` per-person allow-list. Main still uses the legacy single-secret AES-256-GCM particulars key; PR #1616 adds versioned key-ring support but remains draft.

### D44 quota state

The canonical deployment workflow recorded production Firestore `RESOURCE_EXHAUSTED` and skipped its authenticated data canary. This confirms a quota exception at deployment time, not the current daily usage totals. Reads/writes/deletes and Query Insights remain unknown until the owner provides Console values. No quota upgrade, production fixture/canary, Firestore rules/index publication, invitation, payment or owner trial was performed by the assistant.

### Current upload/V2 state

Main `5ee92dc` continues to set `SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED = "true"`. The canonical release workflow explicitly overrode the V2 variables from the shared release config and the live health check confirmed V2 disabled, mode disabled, canary count zero. The top-level Wrangler file still declares V2 true; the canonical workflow—not a manual Wrangler deploy—must remain the release path until the source-level mismatch is reconciled. Office upload is enabled; the owner-run office-profile attribution acceptance check remains outstanding.



**Promotion clarification:** PR #1615's Production Promotion Gate completed successfully on 26 December 2026. Both candidate-proof and gate-proof passed, and the log explicitly states `PRODUCTION_PROMOTION_GATE_IS_NON_DEPLOYING=true`. This is not a live release and did not deploy or enable the Payment Sheet module. Main retains `PAYMENT_SHEET_MODULE_ENABLED = "false"`; PR #1615 remains open/unmerged and the owner-run payment/signing acceptance test has not been performed.


## Update after PR #1615 source-only merge — 26 December 2026

PR #1615 merged at c43a as source-only payment safety code. The merge commit includes [skip-gateway-auto-deploy] and [skip-legacy-gateway-deploy]; main wrangler configuration continues to set PAYMENT_SHEET_MODULE_ENABLED false. Firebase Hosting deployed c43a through [51933703426](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703426) and verified HTTP 200 with exact build identity. Cloudflare frontend [51933703416](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703416) was health-only. Gateway deployment runs [51933703490](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703490) and [51933703647](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703647) were skipped; legacy deploy run [51933703545](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51933703545) was cancelled. The merged payment source is not live in the Gateway. The live Gateway stays on 5ee92 with Worker Version 77ce65b5-f97d-4f3b-a94d-5d1c008f7b95; the Cloudflare frontend stays on 5ee92 with Worker Version daf1feb0-bd75-4cbe-b734-54759e1cc826; Firebase Hosting is on c43a.

The signer-copy read audit is now in main. Full-sheet/Finance/oversight read-audit gaps and the Finance authorisedFinanceUids per-person enforcement gap remain. PR #1616 is rebased with versioned key-ring support but remains draft and unmerged. No key secret was provisioned, no migration was run, and no owner-run signing/payment test was performed by the assistant.
