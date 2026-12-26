# D72 deployment, quota and D68 write-path report

**Snapshot:** 26 December 2026. Main baseline: `e558b0e6803ca419f64b1fbf188fae7ca6aa0aaf`.

No production login, signer/owner-link access, invitation, trial record, payment record, Firestore rules publication, index publication, secret change, or deployment was performed for this report.

## Deployment topology and current stamps

| Host | Current verified build / revision | Evidence | Role |
|---|---|---|---|
| Cloudflare frontend Worker `irpa-digital-board-governance-frontend.irpa-governance.workers.dev` | `134839ac015289ff9d1652c430f9529eff3ed51f` (short `134839a`) | [run 51907025801](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51907025801) | Owner-facing screen host previously observed with build stamp `d8a5e4f`; this is the host that needs to be advanced. |
| Firebase Hosting `irpa-digital-board-governance.web.app` | `e558b0e6803ca419f64b1fbf188fae7ca6aa0aaf` (short `e558b0e`) | [run 51907025614](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51907025614) | Separately deployed alternate/mirror host. |
| Cloudflare Gateway `irpa-google-drive-gateway.irpa-governance.workers.dev` | `822af7aca2a5a0798a369b9794874ad7e615bbe4`; Worker Version ID `0e3b7169-bc44-4ae0-80fd-daf5e310185d`; traffic 100% | [run 51817001266](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51817001266) | Live API / document Gateway. |

### Why the frontend stamps differ

The two frontend hosts are deployed by separate workflows. Firebase Hosting ran against current main and serves `e558b0e`. The Cloudflare frontend deployment workflow is path-filtered; the `e558b0e` head was a workflow/test-only change set and did not touch its frontend deployment paths, so it did not trigger a Cloudflare frontend deployment. The Firebase workflow verifies the Cloudflare frontend but does not deploy it. Therefore Firebase advanced while the owner-facing Cloudflare screen stayed at `134839a`.

**Fix:** use one release commit and one coordinated frontend release workflow that builds once from the exact merge SHA, deploys the same artifact to Firebase Hosting and the Cloudflare frontend Worker, then checks both returned build stamps against that SHA. Alternatively, broaden the Cloudflare frontend workflow trigger to the same release event as Firebase Hosting and add a hard stamp-equality gate. Do not treat a health check of the old Cloudflare host as a deployment.

### Gateway delta since live commit `822af7a`

Main is 90 commits ahead. The `drive-gateway/` paths changed are:

| Path | Change |
|---|---|
| `drive-gateway/src/documentOfficeAttribution.mjs` | Modified; office-owned document attribution logic. |
| `drive-gateway/src/index.js` | Modified; office-owned upload/registration path and health/config exposure. |
| `drive-gateway/tests/document-office-attribution.test.mjs` | Modified; attribution tests. |
| `drive-gateway/tests/office-owned-document-paths.integration.test.mjs` | Modified; integration coverage. |
| `drive-gateway/tests/production-bindings-preflight.test.mjs` | Added; production binding preflight tests. |
| `drive-gateway/wrangler.toml` | Modified; upload feature variable. |

The payment route itself already exists in the live Gateway revision, with the older e-sign module configuration and processor binding. The new independent payment-sheet flag and D72 safeguards are not live until their PR is merged and the Gateway is redeployed.

## D44 — single owner gate for Gateway redeploy

**OWNER APPROVAL REQUIRED:** Confirm Firestore daily reads, writes and deletes are healthy and below their free-tier limits; confirm the Query Insights sample has been reviewed; confirm main contains merged PRs **#1611 and #1612**; then authorize one no-secret-sync Gateway deployment from the exact main SHA. The release operator must verify the live health response reports `officeDocumentUploadEnabled: true`, record the new Worker Version ID, confirm that exact version has **100% traffic**, and verify the deployed commit/stamp. Afterward, the OWNER—not the assistant—runs one controlled upload using an active office-authority session and confirms the document appears under the office profile/folder resolved from that session's active Member/Employee appointment (`ownerProfileId` / `ownerProfileFolderId`), not a personal or Administrator profile. If the office session, attribution or 100% version check fails, stop; do not use a personal-profile fallback.

## Quota PRs and merge sequence

Requested order: **#1611 → #1612 → #1613 → #1610**. All four remain drafts and none is merged in this snapshot.

| PR | Purpose | Current checks / issue | Merge condition |
|---|---|---|---|
| [#1611](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1611) | Remove production quota metrics from Stage 2 CI. | Security baseline, integrity, Readability Checker and Independent Verifier, build and consolidated failure register passed. [Security](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913967226) · [Integrity](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913967227) · [Readability](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51913967261) | First in order; keep the normal required checks unchanged. |
| [#1612](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1612) | Remove authenticated production Firestore canary reads/writes from Gateway deploy and document-pathway canary workflows. | Required checks were queued/in progress at this snapshot. [Security](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51918240652) · [Integrity](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51918241028) · [Readability](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51918241040) | Second; verify the live health and Worker version checks remain in the deploy path. |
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

Line numbers below refer to main `e558b0e6803ca419f64b1fbf188fae7ca6aa0aaf`.

| Operation / record | Write path | Source and line | What is written |
|---|---|---|---|
| Manual grant opportunity create | Direct client → Firestore | `src/pages/GrantIntelligencePortal.jsx:514-515` | Payload includes `deadline`; `addDoc(collection(db,"grantOpportunities"), payload)`. |
| Manual grant opportunity status change | Direct client → Firestore | `src/pages/GrantIntelligencePortal.jsx:522` | `updateDoc` updates status and timestamps; it does not change the deadline field. |
| Automated grant discovery | Cloud Function Admin SDK → Firestore (not Gateway) | `functions/grantCrawler.js:183-220` | Reads existing opportunity, derives a deadline hint, preserves an existing manual deadline, and `ref.set(payload)` creates new opportunities. Existing rows use merge updates at the following lines. |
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

