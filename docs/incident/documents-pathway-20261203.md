# Documents pathway incident — read-only evidence

**Evidence date:** 2026-12-04  
**Production repository baseline:** `1a85d4593929233c5ff2047602477afbc3902982`  
**Scope:** source inspection and GitHub workflow/deployment evidence only. No staging use, no production fixture account login, no document upload, no Firestore/Drive writes, no signature flow, and no Firestore rules change were performed for this evidence pass.

## 1. Installer gate

| Question | Finding |
|---|---|
| Is the Windows installer job a required check for `main`? | **NOT VERIFIED.** The available GitHub connector does not expose the branch-protection/ruleset API. The PR merge snapshot does not include required-check configuration. |
| Merge-state evidence | PR #1074 merged at 2026-12-04T03:51:19Z as `1a85d4593929233c5ff2047602477afbc3902982`, although its earlier PR run #8369 had `windows-installer = failure`. This proves that merge occurred despite that run's failure; it does **not** distinguish a non-required check from an administrator bypass. |
| Current rerun | Main push run #8371 (`47262255126`) had the core build PASS and Windows installer IN PROGRESS at the time of this report. |
| Decision | Keep PR #1074 as a separate CI repair; do not let its installer check block the document-pathway repair unless branch protection is confirmed to require it. Do not disable the job or bypass any check. |

Evidence:
- PR #1074: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1074
- PR run #8369: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47261196497
- Main push run #8371 (all jobs PASS): https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47262255126

## 2. Source-confirmed entry-point inventory

| Portal / entry point | Source-confirmed pathway | Notes |
|---|---|---|
| Signature Portal / controlled PDF upload | `src/components/ControlledDocumentUpload.jsx` → `src/firebase/signatureStorage.js` → `POST /api/upload-controlled-document` and `POST /api/upload-controlled-document/register` | Shared uploader allocates document ID, uploads Drive binary, then registers metadata. Signature Portal consumes controlled PDFs and can route selected documents into signing. |
| Document Lifecycle / Policies / Research Archive | `drive-gateway/src/documentLifecycle.mjs` → `POST /api/document-lifecycle/upload`, list/get and workflow routes | Independent lifecycle route; performs identity resolution before policy checks and writes Drive + Firestore metadata/audit. |
| Grant Intelligence | `src/pages/GrantIntelligencePortal.jsx` | AI-generated grant assistant drafts are saved to `grantAssistantDocuments`; source inspected does not establish that this is a general PDF upload entry point. Treat as a document-producing pathway, not a confirmed binary-upload route. |
| Website Studio | `src/pages/CommunicationsWebsiteStudio.jsx` → `POST /api/communications/website/media` | WordPress media upload (JPEG/PNG/WebP) with website-editor authorization. This is media upload, not controlled-PDF archive upload. |
| Social Studio | `src/pages/CommunicationsSocialStudio.jsx` → `POST /api/communications/website/media` | Authenticated WordPress Media Library upload, attached to a draft. |
| Invitations / registration | `src/pages/Invitations.jsx`, `src/pages/InvitationActivation.jsx`, `src/firebase/invitationWorkflow.js` | Invitation records, activation tokens and registration evidence; no independent controlled-document binary endpoint confirmed in the inspected sources. |
| Authorisation & Approval | `src/pages/AuthorizationWorkflow.jsx`, `src/firebase/authorizationWorkflow.js` | Can link a supporting document and prepare authorization signature fields. The source shows a document link, not a separate upload endpoint; upload is upstream through the controlled-document pathway. |
| Retrieval Vault | No distinct `RetrievalVault` source file or route was located by repository code search. | Likely overlaps Document Lifecycle / Documents views, but this cannot be asserted without identifying the actual UI route and its download handler. |
| Meeting Portal / attendance signing | `src/firebase/meetingAttendanceSigning.js` uses `uploadControlledDocumentRouted`; Gateway meeting services also expose working-document register/list/review routes. | Uses shared controlled-document upload for generated meeting PDFs; meeting invitations are a separate route. |
| Finance and Procurement | `src/pages/ProcurementPortal.jsx` imports `ControlledDocumentUpload`; Finance/Procurement use shared controlled-document upload components and category policies. | Finance and Procurement categories have explicit role/department restrictions in `documentPolicy.mjs`. |
| Remaining Documents / controlled archive sub-portals | `src/components/ControlledDocumentUpload.jsx`, `src/firebase/signatureStorage.js`, `drive-gateway/src/documentLifecycle.mjs` | The portal protection register names shared dependencies across portals. Full UI route-by-route enumeration is still outstanding. |

## 3. Source-level identity and failure findings

### Identity

`drive-gateway/src/documentLifecycle.mjs` currently reads only:
- `adminProfiles/{uid}`
- `members/{uid}`
- `employees/{uid}`

It does not read `signatureProfiles/{uid}`.

`drive-gateway/src/documentPolicy.mjs` then requires at least one active administrator, member, or employee profile. A user whose only active personal profile is `signatureProfiles/{uid}` therefore cannot satisfy `resolveIdentity()`. This is a source-confirmed identity-resolution gap, but the actual production response code and request ID for the user's dedicated profile-owner account have **not** been obtained.

Category controls are separate and must remain in force:
- Restricted upload requires Administrator identity or `RESTRICTED_DOCUMENT_UPLOAD`.
- Administrator documents require Administrator identity or `ADMINISTRATOR_DOCUMENT_UPLOAD`.
- Finance Documents require Administrator identity, finance role, or finance department.
- Procurement Documents require Administrator identity, procurement role, or procurement department.
- Research Archive / Research Documents require Administrator identity, research role, or research department.
The identity repair must not widen any of these rules.

### Storage-failure cleanup

In the `POST /api/document-lifecycle/upload` handler, after Drive upload, the catch block calls `deleteDriveFile(..., uploaded.id)` when a later step fails. This is a destructive compensation path and conflicts with the incident's explicit no-delete rule. The repair must retain any partial Drive object and persist an `uploadFailed` state with error code/request ID, allowing a retry without creating a duplicate or deleting the object.

The shared controlled-document uploader also performs Drive upload before Firestore registration; its client-side error report can show that Drive succeeded while register creation failed. The complete cross-portal failure handling has not yet been traced.

## 4. Role × entry-point matrix — production runtime status

Legend: **NOT RUN** means no production request was made. Source analysis cannot substitute for a real HTTP status code or request ID.

| Role / entry point | Signature / controlled upload | Document Lifecycle | Grant Intelligence | Website Studio media | Invitations / registration | Authorisation & Approval | Retrieval Vault | Meeting / Finance / Procurement |
|---|---|---|---|---|---|---|---|---|
| Personal profile owner | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN |
| Executive Director | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN |
| Administrator | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN |
| Director Internal Oversight | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN |
| Head of department | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN |
| Unassigned active member | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN | NOT RUN |

No HTTP status codes, Worker request IDs, Cloudflare Ray IDs, or per-role production outcomes are asserted in this report. They require authenticated production execution under the dedicated fixture account and controlled role fixtures.

## 5. Production deployment evidence (installer-only change)

The merge of PR #1074 triggered main push run #906:
https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47262255140

The production frontend deployment job completed successfully. It reported:
- Frontend build commit: `1a85d4593929233c5ff2047602477afbc3902982`
- Cloudflare frontend Worker version ID: `ebf1b1e8-9767-4dba-8c61-e48ecb5db7a0`
- Production frontend URL: `https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev`
- Exact live build stamp matched; all 8 emitted assets matched SHA-256; frontend Worker health returned `ok:true`.

This was a CI/workflow-only installer repair; it did not change the document pathway or the Gateway Worker. The Gateway Worker version before/after this workflow was not emitted by the inspected deployment job and is therefore **NOT RECORDED**.

## 6. Fixture safety and execution blockers

- No dedicated production test account was identified in the repository.
- No production test account was authenticated.
- No `ZZ-TEST-DOC-2026-12-04` fixture was created.
- No fixture metadata, Drive objects, signature envelope, or email was created.
- No real records or existing documents were read or modified by a document upload test.
- No Court envelope was accessed.
- No Firestore rules were changed.

Before the first document-pathway production deployment, the following remain required:
1. Provision or identify one dedicated production test account with a controlled login method and explicit `signatureProfile` UID.
2. Use that account and strictly isolated role fixtures to obtain real response status/request IDs for the complete role × entry-point matrix.
3. Mark each created document fixture `fixture:true` and `recordOrigin:"TRIAL"`, use the filename prefix `ZZ-TEST-DOC-2026-12-04`, and ensure dashboards/counts exclude fixtures.
4. Preserve a fixture register for later owner-approved removal; no fixture deletion is permitted under this authorization.
5. Establish an actual post-deploy data canary and auto-rollback mechanism before releasing PR-1, PR-2, or PR-3.

## 7. Release sequence status

| Change | Status |
|---|---|
| PR-1: shared identity resolution incl. active personal `signatureProfile` | NOT STARTED — production reproduction and baseline role matrix incomplete |
| PR-2: no delete/overwrite on storage failure; `uploadFailed` retry state | NOT STARTED — must follow PR-1 and preserve partial objects |
| PR-3: shared upload module, SHA-256, byte length, page count, duplicate warning, visible error/request IDs | NOT STARTED — must follow PR-2 and full portal inventory |
| Firestore rules | NOT CHANGED |
| Court envelope `IRPA-ENV-2026-54530056` | NOT ACCESSED |

**Conclusion:** source inspection establishes a credible profile-owner identity defect and a destructive Drive rollback path. It does not establish the requested production HTTP failure evidence. The repair sequence is not safe to deploy until the dedicated fixture account, request-ID capture, fixture exclusion, and rollback/data-canary controls are in place.
