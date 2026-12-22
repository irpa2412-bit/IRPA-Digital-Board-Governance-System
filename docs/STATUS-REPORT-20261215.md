# IRPA-DBGS Read-only Production Status Report — 2026-12-15

**Assessment date:** 15 December 2026 (EAT)  
**Repository:** [irpa2412-bit/IRPA-Digital-Board-Governance-System](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System)  
**Inspected main commit:** `883e0927f1bbc757f8b3f2351eb127a510405d7c`  
**Production frontend:** https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev  
**Production Gateway:** https://irpa-google-drive-gateway.irpa-governance.workers.dev

## 1. Executive summary

| Project | Verdict | Basis |
|---|---|---|
| 13 document systems | **PARTIAL** | The 13-type registry, portal assignments, role policies, lifecycle routes, PDF renderer, QR generation and issuance/register/void source paths exist. The production frontend deployment is verified. The approved institutional letterhead is NOT present: the deployed asset source explicitly labels itself a placeholder. No real ED/Board Secretary session or completed 13-type production issuance/verification/void acceptance run was available. |
| ED electronic stamp | **PARTIAL** | Production fixture canary #8 passed PDF and DOCX stamping/removal, SHA-256 restoration, ED-session authorization, non-ED denial and cleanup. The real ED browser session/control visibility was not verified. The ordinary 13-document issuance PDFs are not integrated with the existing stamp storage contract. The separate `/api/electronic-stamp` module is enabled in the inspected production deployment, contrary to the OFF statement in PR #1212. |

### Highest-priority blockers

1. **Real-user acceptance is absent.** No actual signed-in Executive Director or Board Secretary browser session was established. Do not treat the isolated canary identity as either office-holder.
2. **Institutional letterhead is a confirmed placeholder.** `public/assets/letterhead.svg` says “IRPA institutional letterhead placeholder” and directs replacement with approved artwork.
3. **The 13-type end-to-end matrix is incomplete.** No evidence was found of all 13 real-user forms opening, saving, issuing PDFs, appearing in the register, scanning QR verification and voiding with an ED reason.
4. **Stamp-to-issued-document handoff is missing.** PR #1211 explicitly states issued PDFs are archived to Drive as `fileId`, while the current stamp route requires a stored document with `primaryStorageId`.
5. **Stamp module flag discrepancy.** PR #1212 says keep `/api/electronic-stamp` OFF, but current production deployment configuration sets `ELECTRONIC_STAMP_MODULE_ENABLED=true`, and canary #8 successfully reached its ED-gated versions route.

**Scope/safety:** No application code, production data, Firestore rules, secrets, feature flags or settings were changed during this assessment. The only requested repository mutation was creating this report on the requested new branch.

## 2. Method and evidence boundary

This was a read-only inspection of repository source, merged PR descriptions, production deployment workflow runs and production canary logs. The current main commit is `883e0927f1bbc757f8b3f2351eb127a510405d7c`.

The latest frontend deployment workflow [run #968](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49379903620) reports:
- deployed frontend Worker version `b4f51fd8-fa48-45e7-998e-36857796a800`;
- live frontend HTML build stamp matched commit `883e0927f1bbc757f8b3f2351eb127a510405d7c`;
- all 9 emitted static assets matched the build output;
- frontend Worker health passed.

The production Gateway deployment [run #325](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49378945273) deployed commit `73a58445018c4fd6b50b668df1f59a85e900e4cc`, Gateway Worker version `b93c9f07-809c-4830-b05e-b2d2dd77a53e`. Its logs report production Gateway health HTTP 200 and the expected commit/V2 state. The related production deployment workflow is [run #111](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49378945270).

**Live signed-in testing limitation — NOT VERIFIED:** No real ED or Board Secretary login was available through an existing authenticated session method in this inspection. The production site and Gateway could not be fetched directly from the inspection runtime because DNS/network resolution failed there. GitHub Actions did independently reach the production frontend during run #968, but that is not an authenticated user-session test. No password, token or session was requested from the user. A test/canary account is not represented as the real ED or Board Secretary.

## 3. Project 1 — the 13 document systems

### 3.1 Registry, portal assignment and authorization

The current `src/documents/irpaDocumentTypes.mjs` defines all 13 document types, their document codes, portal destinations, fields, issue scopes and registration behavior.

| Document type | Configured portal | Configured issuance authority |
|---|---|---|
| Procurement Request | Documents Portal | Active IRPA employee, member or administrator identity |
| RFQ | Documents Portal | Active IRPA employee, member or administrator identity |
| Purchase Order | Procurement Portal | Designated procurement approver |
| GRN (Goods/Services Received Note) | Procurement Portal | Procurement authority |
| Delivery Note | Procurement Portal | Procurement authority |
| Payment Voucher | Finance Portfolio | Finance authority |
| INVOICE | Finance Portfolio | Finance authority |
| Cash Receipt | Finance Portfolio | Finance authority |
| Invoice | Finance Portfolio | Finance authority |
| Expense Claim / Travel Authorisation | Finance Portfolio | Finance authority |
| Petty Cash Imprest Voucher | Finance Portfolio | Finance authority |
| Donor Financial Report | Finance Portfolio | Finance authority |
| Document Register | Documents Portal | Executive Director and Board Secretary governance authority |

Role-policy detail from the registry:
- Finance authority includes Finance Personnel, Finance Manager, Accountant, Finance Officer, Executive Director and Director Finance & Administration title variants.
- Procurement authority includes Procurement Officer, Procurement Manager, Procurement Team Member and Executive Director.
- Purchase Order approvers are a narrower designated approver list.
- Governance register authority is Executive Director or Board Secretary.
- The workspace source distinguishes ED register control (approve/void) from Board Secretary read-only register/report access.

**Actual portal-menu visibility for the real ED and Board Secretary: NOT VERIFIED.** The portal assignments and authorization rules are source-verified; rendered menu visibility for either actual account was not observed.

### 3.2 Per-document production acceptance matrix

Status definitions:
- **PARTIAL:** source/configuration exists, but one or more required production acceptance criteria are unverified or blocked.
- **NOT VERIFIED:** no successful real-user production transaction/response was obtained for that criterion.
- “Worker route exists” below means the common lifecycle endpoint is implemented in source; it does not claim a successful authenticated production transaction for that type.

| Document | Menu destination / role policy | Form opens and saves | PDF, UID, logo | Register entry | QR / void / Worker response | Letterhead | Status and exact blocker |
|---|---|---|---|---|---|---|---|
| Procurement Request | Documents Portal; active IRPA identities. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; common lifecycle routes exist in source; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real issuance acceptance; placeholder artwork |
| RFQ | Documents Portal; active IRPA identities. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real issuance acceptance; placeholder artwork |
| Purchase Order | Procurement Portal; designated procurement approvers. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real approver issuance acceptance; placeholder artwork |
| GRN | Procurement Portal; procurement authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real issuance acceptance; placeholder artwork |
| Delivery Note | Procurement Portal; procurement authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real issuance acceptance; placeholder artwork |
| Payment Voucher | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| INVOICE | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| Cash Receipt | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| Invoice | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| Expense Claim / Travel Authorisation | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| Petty Cash Imprest Voucher | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| Donor Financial Report | Finance Portfolio; finance authority. Actual menu visibility NOT VERIFIED. | NOT VERIFIED | NOT VERIFIED in production | Registration configured; actual row NOT VERIFIED | QR and void NOT VERIFIED; authenticated live response NOT VERIFIED | Placeholder asset | **PARTIAL** — no real finance issuance acceptance; placeholder artwork |
| Document Register | Documents Portal; ED and Board Secretary governance authority. Actual menu visibility NOT VERIFIED. | Register view NOT VERIFIED in real session; not an issuance form | Not applicable | Register endpoint and type filtering implemented; live data retrieval NOT VERIFIED | Board Secretary read-only and ED approve/void UI/policy implemented in source; real response NOT VERIFIED | Not applicable | **PARTIAL** — actual ED/Board Secretary access and production record retrieval unverified |

### 3.3 Source-level implementation verified

The following implementation elements exist in the inspected main source:
- 13-type registry, document codes and required-field definitions.
- Role/scope policies and portal destination mapping.
- UID/reference formatter: `IRPA-{type code}-{year}-{six-digit sequence}`.
- Amount-in-words conversion for TZS and USD.
- PDF rendering code, QR matrix generation and “Scan to verify” rendering.
- Document issue, PDF attachment, approval, void, register and public verification handlers.
- Direct hash-based form links for all 13 document registry types.

Relevant common Gateway routes:
- `POST /api/document-lifecycle/issue`
- `POST /api/document-lifecycle/attach-issued-pdf`
- `POST /api/document-lifecycle/approve-issued`
- `POST /api/document-lifecycle/void-issued`
- `POST /api/document-lifecycle/issued-register`
- `GET /api/document-lifecycle/verify`
- `GET /v/{token}`

The void handler requires a non-empty reason and uses the ED authority check. The register handler accepts ED or Board Secretary authority; the workspace labels the Board Secretary view as read-only and only renders approve/void actions for the ED.

A production unauthenticated probe of `POST /api/documents/next-reference` returned HTTP 401 with an authentication-required response. This verifies that the protected reference route rejects unauthenticated requests; it does **not** verify an authenticated issuance.

**NOT VERIFIED:** successful authenticated issuance, generated PDF bytes, per-type QR scan, verification result, actual register row, void result, and parallel UID uniqueness for any of the 13 types.

### 3.4 Institutional letterhead — confirmed blocker

PR #1211 replaced the PDF renderer's embedded hard-coded logo with the shared asset `/assets/letterhead.svg` (repository file `public/assets/letterhead.svg`).

Inspection of the actual SVG contents establishes that it is not the approved institutional artwork. Its title is “IRPA institutional letterhead placeholder”; its description instructs maintainers to replace the asset; and its visible text includes “PLACEHOLDER — replace public/assets/letterhead.svg with the approved IRPA artwork”.

Therefore:
- Shared asset fetch/render mechanism: implemented.
- Actual shared asset: placeholder.
- Approved IRPA logo/letterhead: NOT PRESENT in this asset.
- Visual verification of the production PDF: NOT VERIFIED.

This is a confirmed blocker for all 12 generated document PDFs. The Document Register is not a PDF issuance type in the registry.

### 3.5 Project 1 verdict

**Are all 13 systems ready for necessary production tests? NO — not as a certified complete set.**

The software foundation and deployment are present, but actual real-user acceptance is missing. More decisively, the PDF renderer currently consumes a known placeholder rather than approved institutional artwork. The complete 13-type issuance/QR/register/void matrix and real ED/Board Secretary menu access have not been demonstrated.

## 4. Project 2 — ED electronic stamp

### 4.1 Is the ED stamp operational in the real portal today?

**Answer: NO — not verified as an operational real-ED, normal-document-workflow capability.**

This is not a claim that the stamp backend is broken. The production fixture canary passed. It is a distinction between a verified backend fixture path and a real ED user completing the intended normal workflow.

### 4.2 Real ED navigation and session checks

Source navigation path:
**Portal navigator → Administrative Profiles & Archives → Executive Director electronic stamp**

The relevant UI is `src/pages/AdministrativeProfiles.jsx`.

The stamp panel is conditional on:
1. selected authority exactly `Executive Director`;
2. Executive Director role in the resolved role list;
3. `getAccessAuthoritySession()` returning an authority role of Executive Director;
4. authenticated Firebase user/token for each Gateway call.

The UI obtains the stored session ID from browser session storage and sends it as `x-irpa-access-session`. The Gateway independently verifies the ED authority. Its authorization resolver rejects missing/mismatched authority and records denial audit events.

The stamp controls in source are:
- Upload / Replace (PNG/JPEG)
- View stored image
- Save ink setting
- Disable stamp
- Remove stamp

**Real ED sign-in and actual panel visibility: NOT VERIFIED.** The canary used an isolated ED fixture identity, not the actual ED account.

### 4.3 Administrative Profiles stamp routes

| Function | Gateway route |
|---|---|
| Upload/replace stamp image | `POST /api/admin-profile/upload-stamp-image` |
| Read stored stamp image | `GET /api/admin-profile/stamp-image` |
| Save derived ink | `POST /api/admin-profile/set-stamp-ink` |
| Disable image | `POST /api/admin-profile/disable-stamp-image` |
| Remove image | `POST /api/admin-profile/remove-stamp-image` |

The stored asset is identified as `executive-director` in `stampAssets`. The image read path verifies its SHA-256 hash and returns enabled/ink metadata. Upload and removal are audited.

### 4.4 PDF and DOCX stamping routes

The existing document-stamp routes are:
- `POST /api/documents/{documentId}/stamp`
- `POST /api/documents/{documentId}/remove-stamp`

The route requires server-verified ED authority. The stamp operation:
- reads a stored document with `primaryStorageId`;
- verifies the source/original hash where available;
- requires an enabled ED stamp asset;
- supports PDF and DOCX;
- stores an immutable pre-stamp original;
- writes a distinct audit record with before/after SHA-256 values;
- updates the stored document pointer to the stamped copy.

Removal restores the original bytes, verifies the original SHA-256 and writes a removal audit entry.

**Production fixture test: PASS.**  
**Real ED stamping a normal issued document: NOT VERIFIED / integration incomplete.**

PR #1211 explicitly documents the incompatibility: issued PDFs are archived to Google Drive as `fileId`, whereas the existing stamp route requires `primaryStorageId`. The PR excluded approval-time stamping integration until a compatible audited handoff is designed. The canary uploads isolated stored-document fixtures; it does not prove the 13-type issuance PDF handoff.

### 4.5 OFF versioned module versus Administrative Profiles stamp

These are separate implementations and must not be conflated.

**A. Versioned `/api/electronic-stamp` module**

- Router: `drive-gateway/src/electronic-stamp/router.mjs`, dispatched by `featureModuleDispatcher.mjs`.
- Feature flag: `ELECTRONIC_STAMP_MODULE_ENABLED`.
- Dedicated Firestore collections: `stampVersions_envelopes`, `stampVersions_versions`, `stampVersions_audit`.
- Dedicated storage prefix: `electronic-stamp/versions/`.
- Restricted module context is wired to `signedDocuments`, `stampImages` and `myDocuments` adapters.
- Flag OFF behavior in dispatcher: HTTP 404 before context creation.
- Flag ON behavior: request reaches the module handler.

**Actual production status: ENABLED, not OFF.**

Evidence:
- Current `drive-gateway/wrangler.toml` has `ELECTRONIC_STAMP_MODULE_ENABLED = "true"`.
- Production deployment workflow `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml` explicitly deploys `ELECTRONIC_STAMP_MODULE_ENABLED:true`.
- The other production Gateway deploy workflow also explicitly sets it to true.
- Canary #8 tested `GET /api/electronic-stamp/envelopes/{fixture}/versions`: without ED session it expected and received the ED-authority refusal; with the ED session it required HTTP 200; non-ED was required to receive HTTP 403.

**Policy discrepancy:** PR #1212's description says to keep this module OFF, but the inspected production deployment configuration and successful canary contradict that statement. The production flag is not OFF. The canary confirms the ED-gated versions route, not every apply/restore operation in this module.

**B. Administrative Profiles / stored-document stamp**

- Uses `stampAssets/executive-director`, `stampAudit`, the `documents` collection and the `executive-director-stamp/` storage path.
- UI controls live in Administrative Profiles & Archives.
- Stamp/remove routes are `/api/documents/:documentId/stamp` and `/api/documents/:documentId/remove-stamp`.
- The production canary exercised PDF/DOCX stamping and removal using isolated stored-document fixtures.

This is the implementation tested by the PDF/DOCX fixture part of canary #8. It is separate from the versioned `/api/electronic-stamp` module.

### 4.6 Latest canary and cleanup 403

Latest relevant canary:
[IRPA Electronic Stamp Production Canary #8 — run 49379509292](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49379509292)

- Triggered after Gateway deployment of commit `73a58445018c4fd6b50b668df1f59a85e900e4cc`.
- Checked out that exact commit.
- Production fixture canary step completed successfully.
- Log output: `STAMP_PRODUCTION_CANARY=PASS`.
- Job conclusion: `success`.

The prior cleanup failure was HTTP 403. PR #1212 repaired the request to include the established ED access-authority session and restricted cleanup to document IDs with the canary prefix, a fixture marker and the exact authenticated owner UID. Regression tests also verify that ordinary documents and foreign-owned canary-prefix documents are refused.

The canary runner sets failure exit status if any fixture cleanup, profile restoration, test identity cleanup or health/Worker invariance check fails. Because run #8 completed successfully, those cleanup/invariance checks did not fail in that execution.

**Cleanup 403 status: FIXED for the tested canary path.**  
**Historical orphan/leftover fixture inventory: NOT VERIFIED.**

### 4.7 Project 2 verdict

The production backend fixture test is successful, including PDF/DOCX restoration and cleanup. However, the requested real-user condition is not established:
- real ED session: NOT VERIFIED;
- actual upload/replace control visible for real ED: NOT VERIFIED;
- real ED normal issuance PDF/DOCX stamping: NOT VERIFIED;
- normal issued-document stamp handoff: not implemented in the inspected release;
- versioned module flag: ON in production, despite the OFF statement in PR #1212.

Therefore the real-portal ED stamping capability is **PARTIAL**, not certified OPERATIONAL.

## 5. Evidence links and inspected source

### Production runs
- [Frontend production deploy #968](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49379903620) — exact main build stamp, all 9 assets and frontend health verified.
- [Gateway deploy #325](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49378945273) — production Gateway commit/version and health verified.
- [Production Gateway deploy #111](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49378945270).
- [Stamp production canary #8](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49379509292) — successful production fixture canary.

### Merged implementation changes
- [PR #1208 — 13 document types and portal distribution](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1208).
- [PR #1209 — versioned ED electronic stamp workflow](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1209).
- [PR #1211 — live form links and shared letterhead](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1211).
- [PR #1212 — canary cleanup authorization repair](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1212).
- [PR #1213 — serialize Documents/frontend Worker releases](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1213).
- [PR #1214 — restore portal focus after data gate](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1214).

### Key source files
- [Document type registry](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/src/documents/irpaDocumentTypes.mjs).
- [Document issue workspace](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/src/documents/IrpaDocumentIssueWorkspace.jsx).
- [Document lifecycle Gateway](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/drive-gateway/src/documentLifecycle.mjs).
- [Letterhead asset — placeholder](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/public/assets/letterhead.svg).
- [Administrative Profiles UI](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/src/pages/AdministrativeProfiles.jsx).
- [Stamp profile routes](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/drive-gateway/src/stampProfileRoutes.mjs).
- [Document stamp routes](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/drive-gateway/src/stampRoutes.mjs).
- [Stamp production canary script](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/drive-gateway/scripts/stamp-production-canary.cjs).
- [Feature module dispatcher](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/drive-gateway/src/featureModuleDispatcher.mjs).
- [Production Gateway deployment workflow](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/main/.github/workflows/cloudflare-production-gateway-no-secret-sync.yml).

## 6. Final determination

1. **13 document systems:** PARTIAL. The code and production deployment exist, but all 13 real-user transactions are not verified and the shared letterhead is definitively a placeholder. The full set is **not ready to be certified for production use or acceptance**.
2. **ED electronic stamp:** PARTIAL. The production fixture canary passes, and the previous cleanup 403 is fixed for that canary path. The real ED portal session and normal issued-document integration remain unverified/incomplete. The versioned module is currently enabled in production, contrary to the OFF statement in PR #1212.

**No claim is made that a real ED or Board Secretary signed in, that a real user's menu was observed, or that all 13 documents were issued and verified.**
## Go-live CI status — 22 December 2026

- Owner's repository-only go-live instruction authorises the full required CI run for PR #1467; the PR has been moved from draft to ready-for-review solely to enable review and required checks.
- Current branch head before this documentation update: `d2567547452f3bd6b8cc60b423a1ddda0029c2ee`.
- External delivery and reminder flags remain OFF. This documentation update does not authorise merge, deployment, production login or authenticated production testing.
- Acceptance remains gated on source-PDF integrity, one-time signer submission, token expiry/revocation/resend, append-only audit, Drive archive references, email dry-run, full Gateway tests and frontend build.
