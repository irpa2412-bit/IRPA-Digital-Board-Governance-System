# IRPA-DBGS Go-Live Enforcement Report — 2026-12-15

**Branch:** `fix/documents-stamp-enforce-20261215`  
**Base:** `status/report-20261215`  
**Repository:** `irpa2412-bit/IRPA-Digital-Board-Governance-System`  
**Assessment:** 15 December 2026  
**Outcome:** BLOCKED — no application code, production data, secrets, settings, or deployments changed.

## 1. Executive result

| Workstream | Result | Evidence / blocker |
|---|---|---|
| Retrieve approved shared letterhead PDF | NOT VERIFIED | Earlier conversation context identifies `ITPA_Letter_to_ILRI_PRM_Training_Request.pdf`, but the file is not attached to this conversation and is absent from the searchable Library. Exact-name search returned no result; recursive PDF Library listing returned 46 files and no matching letterhead. |
| Search repository/history for approved letterhead | PARTIAL / NOT FOUND | Current main tree contains only the placeholder `public/assets/letterhead.svg`, `public/irpa-logo.jpg`, `public/irpa-logo.svg`, and `docs/IRPA-DOCUMENT-LETTERHEAD.md`. The complete Git history for `public/assets/letterhead.svg` contains only the commit that introduced the placeholder. Branch-name search for letterhead returned no branches. |
| Search Cloudflare R2 / Firebase Storage / Google Drive archive | NOT VERIFIED | No connected R2, Firebase Storage, or Google Drive read/search connector is available in this execution environment. The GitHub connector cannot enumerate those stores. No third-party browser automation was used. |
| Install approved single letterhead asset | NOT DONE | The only retrievable candidate, `A Letter Head Draft.docx` (193,600 bytes), is a draft, not the identified PDF. Its rendered PDF shows the logo overlapping the header text and a very faint watermark. It is not safe to install as approved artwork. |
| Issued PDF → ED stamp handoff | CONFIRMED DEFECT; NOT FIXED | Issued document records store Google Drive `fileId` and status `WORKING`; active `stampRoutes.mjs` requires `status === "Stored"` and R2 `primaryStorageId`. No shared storage-reference migration is implemented. |
| Versioned `/api/electronic-stamp` OFF | NOT DONE | `drive-gateway/wrangler.toml` sets the production flag to `true`; both production deploy workflows explicitly pass `ELECTRONIC_STAMP_MODULE_ENABLED:true`. |
| Administrative Profiles stamp stays live | SOURCE-VERIFIED | `router.mjs` dispatches `routeStampProfileRequest` and `routeStampRequest` separately. The Administrative Profiles routes are not gated by the versioned module flag. No live endpoint probe was possible. |
| Production Playwright bulk E2E | NOT RUN | No production fixture-account browser sessions or authorized Playwright execution path were available through the connected tools. No role screenshots or production canary records were created. |
| Commit / merge / deploy | NOT DONE | This branch contains only this evidence report. No PR was opened, no checks were bypassed, and no production deployment was initiated. |

## 2. Letterhead retrieval and preview

### 2.1 Previously shared file

The prior conversation identifies the reference filename as:

`ITPA_Letter_to_ILRI_PRM_Training_Request.pdf`

The current Files Library exact-name search returned no result. The current conversation file list is empty. A recursive Library PDF listing returned 46 PDFs and no matching filename or letterhead-named PDF. This does not prove the file is absent from external institutional storage.

The earlier conversation summary records that the PDF had been inspected and its embedded logo and watermark extracted into an uncommitted working tree. Those extracted files are not available in the current runtime or current repository tree.

### 2.2 Repository and other candidate assets

The recursive main-tree inspection found:
- `public/assets/letterhead.svg` — placeholder only.
- `public/irpa-logo.jpg` and `public/irpa-logo.svg` — logo assets, not a complete letterhead.
- `docs/IRPA-DOCUMENT-LETTERHEAD.md` — instructions confirming that the SVG is intentionally neutral placeholder artwork and should be replaced by the approved artwork.

GitHub history for `public/assets/letterhead.svg` contains only commit `6f8dca66cd608a3721dd005760a91ad0bd43c863`, whose entire patch creates the placeholder. No letterhead-named branch was found.

The Library also contains `A Letter Head Draft.docx` (193,600 bytes). It contains two embedded logo PNGs (100,509 bytes and 75,952 bytes). The extracted logo preview is `/mnt/data/image1.png`. The DOCX was rendered locally to a one-page PDF (148 KB) and PNG preview to inspect the layout. The rendered header has the logo overlapping the organization name/address text; a very faint centered watermark appears lower on the page. This candidate is not approved for production use and was not copied into the repository.

- Draft source: `A Letter Head Draft.docx`, 193,600 bytes.
- Rendered inspection PDF: `/mnt/data/letterhead-preview/A Letter Head Draft.pdf`, 148 KB.
- Rendered inspection PNG: `/mnt/data/letterhead-preview/header-preview.png`, 96 KB.
- Extracted logo PNG: `/mnt/data/image1.png`, 99 KB.

**GO-LIVE BLOCKER:** The approved PDF and its extracted original artwork were not retrievable from the current session/Library or Git repository. R2, Firebase Storage and Google Drive archive contents could not be inspected with available connected tools. Do not replace the placeholder with the defective draft or a logo-only asset. The shared letterhead must remain a go-live blocker until the approved source is recovered and visually checked.

### 2.3 Preview limitation

The available preview is a diagnostic rendering of the draft DOCX, not the approved original PDF and not a production-generated IRPA document. It must not be used as proof of approved letterhead.

## 3. Stamp handoff — verified architecture defect

### 3.1 Issuance storage contract

Inspected `drive-gateway/src/documentLifecycle.mjs`:
- `POST /api/document-lifecycle/attach-issued-pdf` uploads the generated PDF to Google Drive.
- It stores the returned Drive ID in `fileId`.
- It sets `fileUrl` to `drive://<fileId>`.
- It sets `status: "WORKING"` and `issuanceStatus: "ISSUED"`.
- It stores the PDF SHA-256 in `sha256`.

### 3.2 Active stamp route contract

Inspected `drive-gateway/src/router.mjs`, `drive-gateway/src/stampRoutes.mjs`, and `drive-gateway/src/adapters.mjs`:
- `router.mjs` dispatches `routeStampRequest` from `stampRoutes.mjs`.
- `stampRoutes.mjs` accepts `POST /api/documents/:documentId/stamp` and `POST /api/documents/:documentId/remove-stamp`.
- `stampDocument` rejects records unless `status === "Stored"` and `primaryStorageId` is present.
- It reads bytes using `ctx.storage.get(primaryStorageId)`; the active esign context storage adapter is R2-backed.
- It writes stamped and original objects to the R2-backed storage adapter and updates `primaryStorageId`.
- It preserves the pre-stamp original and SHA-256, creates `STAMP` / `REMOVE_STAMP` audit records, verifies restoration, and restricts the routes through `authorizeStampUser` to the ED.

This is not the same storage contract as document issuance. The mismatch is not just a field alias: the lifecycle download path expects a Google Drive `fileId`, while stamp processing expects R2 bytes addressed by `primaryStorageId`. Changing only the field name would risk broken retrieval and archive integrity.

### 3.3 Required safe implementation, not performed

A correct fix requires a single explicit storage-reference abstraction with provider and immutable object key/ID, used by:
- issuance PDF attachment;
- document read/download and register retrieval;
- stamp apply/remove;
- original preservation and SHA-256 verification;
- archive and signed-document pathways.

The migration must be idempotent and non-destructive: read and verify the existing Drive original, write/read-back the canonical object, verify its hash, atomically update the Firestore reference with an audit entry, and retain the old Drive archive object. It must not delete or overwrite the original. Existing signature, Word-signing and stamp routes require regression coverage before release.

**No document migration was run.** No production data was read or changed.

## 4. Versioned electronic-stamp module flag

Source evidence:
- `drive-gateway/wrangler.toml`: production `ELECTRONIC_STAMP_MODULE_ENABLED = "true"`; staging is false.
- `.github/workflows/cloudflare-gateway-deploy.yml`: production deployment passes `ELECTRONIC_STAMP_MODULE_ENABLED:true`.
- `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml`: production deployment passes `ELECTRONIC_STAMP_MODULE_ENABLED:true`.
- `drive-gateway/src/featureModuleDispatcher.mjs`: when the flag is not exactly `"true"`, the versioned module dispatcher returns HTTP 404 before constructing the module context.
- `drive-gateway/src/router.mjs`: separately dispatches the Administrative Profiles stamp-profile routes and the stored-document stamp routes.

Therefore the versioned module is configured ON by source/deploy configuration. The Administrative Profiles stamp is a separate route family and is not disabled merely by setting the versioned module flag OFF.

**No flag was changed and no production HTTP 404 probe was run.** Turning it OFF safely requires updating every production deployment path and its expected canary behavior, then deploying once under the serialized Gateway deployment workflow and probing both route families.

## 5. Production E2E and deployment

### Production browser tests

NOT RUN. The requested role-based Playwright matrix requires isolated, authenticated ED, Board Secretary, Finance and Procurement fixture sessions and browser execution against the real portal. The available GitHub connection can inspect source and Actions records but does not provide a live authenticated browser session or a workflow-dispatch action in this execution. No fake login, guessed credentials or real office-holder session was used.

No screenshots were captured. No `DOC-*-CANARY-*` records were created, and no production records were cleaned up.

### Build, test, merge and deploy

NOT RUN. No application code was changed, so no PR or deployment was appropriate. No workflow was cancelled or bypassed. No Firestore rules, production settings, secrets, Cloudflare variables or Worker deployments were changed.

## 6. Remaining human / infrastructure requirements

1. Restore the approved `ITPA_Letter_to_ILRI_PRM_Training_Request.pdf` or its extracted original logo/watermark into an accessible repository or connected Library location; validate the actual artwork before replacement.
2. Provide a supported read-only route for the authorized engineer/workflow to inspect production R2, Firebase Storage and Drive archive metadata before designing the migration. No destructive migration should run without a verified inventory and rollback evidence.
3. Ensure isolated fixture identities and browser-session setup are available to a repository-owned Playwright workflow for ED, Board Secretary, Finance and Procurement. Do not use real user credentials in test artifacts.
4. Keep production deployment gated by green checks, the existing production reviewer, serialized Worker deployment and post-deploy evidence. No bypass or direct manual flag override was used.

## 7. Five-line ED acceptance checklist (after the fixes are deployed)

1. Sign in to the production portal with the real Executive Director account and select the verified **Executive Director** access authority.
2. Open **Portal navigator → Administrative Profiles & Archives → Executive Director electronic stamp**; upload/replace the approved stamp PNG/JPEG and verify the stored-image preview and enabled status.
3. Open **Finance Portfolio → Cash Receipt**, complete a clearly marked test receipt with authorized test values, save/issue it, and confirm the UID and Document Register entry.
4. From the issued-document approval workflow, open that Cash Receipt PDF, apply the ED stamp, then retrieve the stamped copy and verify its audit/hash evidence.
5. Scan the QR code on the issued PDF using a separate device/browser and confirm the public verification page reports the correct IRPA reference and current status.

**Final verdict:** BLOCKED. The letterhead source is not retrievable from available files; the Drive/R2 storage-reference mismatch is confirmed but not migrated; the versioned module remains configured ON; production browser E2E, merge and deployment were not performed. The branch contains this report only.
