# IRPA-DBGS Go-Live Work Report — 2026-12-15

**Branch:** `fix/documents-stamp-enforce-20261215`  
**Repository:** `irpa2412-bit/IRPA-Digital-Board-Governance-System`  
**Review gate:** no production letterhead use, issuance, or migration before the exact reply `LETTERHEAD APPROVED`.  
**Current disposition:** REVIEW DRAFT COMMITTED; production deployment and migration NOT RUN.

## 1. Work completed in this continuation

| Item | Verified result |
|---|---|
| A4 letterhead source | Added `public/assets/letterhead.svg` as one shared, replaceable A4 review asset. It references the repository's existing IRPA logo asset and contains the contact lines transcribed from the Library draft. |
| Layout review | Generated one 3-page PDF and three page PNGs locally. Visually inspected Cash Receipt, Purchase Order, and Payment Voucher. Logo, organization name, contact block, and rule do not overlap; faint watermark uses the same emblem. |
| Source provenance | Added `docs/letterhead-source/README.md` with original DOCX filename, SHA-256, extracted emblem SHA-256, source limitations, and approval status. |
| Preview provenance | Added `docs/letterhead-preview/README.md` explaining the review-only render and the limitation on committing binary previews through the available GitHub file interface. |
| Replacement guidance | Added README instructions for replacing the single shared asset with approved artwork and validating the full 13-type matrix. |
| Production module config | Changed `drive-gateway/wrangler.toml` production `ELECTRONIC_STAMP_MODULE_ENABLED` to `false`. |
| Production deploy workflow 1 | Changed the deployment argument in `.github/workflows/cloudflare-gateway-deploy.yml` to pass `ELECTRONIC_STAMP_MODULE_ENABLED:false`. |
| Production deploy workflow 2 | NOT changed. An attempted update to `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml` was blocked by the connected GitHub write safety gate. Its existing deploy step still explicitly passes `ELECTRONIC_STAMP_MODULE_ENABLED:true`. |
| Real migration | NOT RUN. No migration dry-run workflow/script was added or dispatched, so counts are unavailable. |
| Production E2E | NOT RUN. No new production records or fixture accounts were created. |
| Production deployment | NOT RUN. No merge, deployment, secrets, Firestore rules, or production data changes were made. |

## 2. Letterhead preview

The locally generated review PDF is:

- `/mnt/data/irpa-letterhead-review/IRPA-letterhead-document-previews-20261215.pdf`
- `/mnt/data/irpa-letterhead-review/cash-receipt-preview.png`
- `/mnt/data/irpa-letterhead-review/purchase-order-preview.png`
- `/mnt/data/irpa-letterhead-review/payment-voucher-preview.png`

SHA-256:
- PDF: `e50f212ce466009674f37e3da90e9a625438768adbdc3d671e5993f00fed4f`
- Cash Receipt PNG: `b83ad0cf44585c0bc4686804835079675767b0f1f4857c34964ea9de9d8efab0`
- Purchase Order PNG: `d6d02730889f55238d35a2e9fb3855c45db92cf2ec3cba7bf31c9a7df514f377`
- Payment Voucher PNG: `dbfbdf7c3de88de1aa028734868cb2df7d94b5ae460f9123ee074fc918d21043`

The two embedded images in `A Letter Head Draft.docx` were visually inspected and are identical copies of the IRPA emblem. The draft header supplies:
- Sokoine Road, House No. 1, Longido, Arusha, Tanzania
- irpa.or.tz
- info@irpa.or.tz
- +255 784 777 760

The earlier referenced `ITPA_Letter_to_ILRI_PRM_Training_Request.pdf` was not available in the current mounted files or searchable Library results. The original draft DOCX binary was not copied into the repository because the connected GitHub file interface used here supports UTF-8 text writes only; its exact source filename and SHA-256 are recorded in `docs/letterhead-source/README.md`. The draft does not contain separate watermark artwork; the preview uses the same emblem at low opacity.

**Approval state: NOT APPROVED.** The preview is for review only and is not used to issue any production document. Binary PDF/PNG previews are available as verified local attachments in the task response, but were not committed to GitHub. The committed preview directory contains the provenance README, not those binary files.

## 3. Stamp handoff and migration

The previously inspected architecture mismatch remains unresolved:
- Document issuance writes PDFs to Google Drive and stores a Drive `fileId` / `drive://...` reference.
- The active stored-document stamp route requires `status === "Stored"` and an R2 `primaryStorageId`, then reads and writes through the R2 storage adapter.
- These are different storage contracts. A field rename alone is not a safe migration.

No provider-aware storage-reference abstraction, data migration, or migration dry-run was implemented in this continuation. No production document was read, modified, moved, deleted, or re-issued. No SHA-256 migration counts are available.

**Dry-run counts:** to migrate: NOT MEASURED; skipped: NOT MEASURED; failed: NOT MEASURED. These are not zero counts. The real migration remains prohibited until `LETTERHEAD APPROVED`.

A safe implementation still needs to: read each original from its actual provider; verify the recorded SHA-256; write a canonical provider-qualified reference without deleting the Drive original; read back and verify the canonical object; atomically update metadata with an audit record; and prove apply/remove-stamp, signing, Word-signing, and archive retrieval regressions.

## 4. Versioned electronic-stamp module

Source changes committed:
- `drive-gateway/wrangler.toml`: production flag is now `false`.
- `.github/workflows/cloudflare-gateway-deploy.yml`: deployment argument is now `false`.

Remaining blocker:
- `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml` still passes `ELECTRONIC_STAMP_MODULE_ENABLED:true`. The connector blocked the attempted file update. Therefore the production flag is not consistently OFF across all deployment paths and this branch is not safe to merge/deploy yet.

The Worker dispatcher source returns HTTP 404 when the flag is not exactly `"true"`. The main router separately dispatches the Administrative Profiles stamp-profile route and the stored-document stamp route before the versioned feature-module dispatch. This is source-level evidence only. A live HTTP probe could not be completed: the execution environment could not resolve the production Worker hostname. No claim is made that production currently returns 404 or that the Administrative Profiles route has been live-probed.

Additional incompatibility: the existing production stamp canary currently expects `/api/electronic-stamp` to be live and returns PASS only when the versioned module accepts an ED session. That canary must be revised to expect the versioned module to be disabled while independently proving the Administrative Profiles stamp route remains live, before a production deployment is safe.

## 5. Production E2E, merge and deployment

NOT RUN:
- no authenticated Playwright production session was available through the connected GitHub tools;
- no ED, Board Secretary, Finance, or Procurement canary fixtures were created;
- no 13-type role/menu, save, PDF, UID, register, QR, void, or read-only matrix was executed;
- no parallel UID test, amount-in-words test, stamp/remove test, or non-ED refusal test was executed;
- no role screenshots or E2E artifacts were captured;
- no `DOC-*-CANARY-*` production records were created or cleaned up;
- no migration dry-run was dispatched;
- no production deploy or post-deploy smoke test was run.

A live production GET probe to the Worker hostname also failed at DNS resolution in this execution environment. This is an environment connectivity failure, not evidence of an application HTTP response.

## 6. Review pull request

Draft PR #1215 is open against `main`: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1215. It is intentionally draft and not merged. CI has started on head commit `2d2310c0428221cc97a117ec1cd9f66c19c06674`. At last inspection: [PWA validation #3977](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49462389188) queued; [Release Build #9666](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49462389269) queued; [Signature Portal Migration Build Test #8203](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49462389308) pending; [Firestore Rules Change Approval #8429](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49462389315) queued; [PDF E-Signature Tests #5015](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49462389338) in progress; [Mail Invitation Tests #5171](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49462389293) in progress; Staging Gateway E2E #5680 skipped. No conclusion is yet available for the active checks. Merge/deploy is withheld because the secondary deployment workflow and production stamp canary still conflict with the requested OFF state.

## 7. Commits made on the branch

- `874bf83c834d829462b518891f78d477f4a3c977` — initial evidence report.
- `c9961e3a5c346c736e59a440cdcc5d7f0b1e922b` — shared A4 letterhead review asset.
- `ed8961248d87387c4f3168c47bf2dd685ddbacc3` — production Worker config flag set false.
- `1a3d0dcb971da2b92108d5d0c5c7431215d60882` — primary Gateway deploy workflow passes false.
- `cc2003fd12e3aee3ae8677dcb555e616a548da65` — letterhead source provenance.
- `df1d5b3807d1317b54e90adf3fa97ba0b3ed1212` — preview provenance.
- `6bb16cfb3293492d080906e9f2b541e3f8e748db` — README replacement procedure.
- This report is updated in the current branch after these changes.

## 8. Items requiring human action and exact reason

1. Review the three attached letterhead previews and reply exactly `LETTERHEAD APPROVED` only if the artwork and contact details are correct. This is the explicit gate for the real migration and production issuance using the new asset.
2. Supply or restore the referenced ILRI letter PDF if its specific artwork/text must be incorporated; it was not available to this execution.
3. Approve the production PR only after the second deployment workflow and stamp canary are corrected and all required CI checks are green. Current production configuration paths are inconsistent.

## 9. ED hand-back checklist (after code and deployment gates are green)

1. Sign in to production with the verified Executive Director authority.
2. Open Administrative Profiles & Archives and verify the stored ED stamp image and enabled state.
3. Open a clearly marked canary document created through the normal approval workflow and confirm its original PDF opens.
4. Apply the ED stamp, retrieve the stamped copy, and verify the before/after SHA-256 and audit record.
5. Remove the stamp and verify the restored original SHA-256; confirm a non-ED receives HTTP 403.

**Final disposition:** review letterhead draft committed; letterhead previews rendered and visually checked locally; two production source paths set to disable the versioned module, but one deploy workflow still explicitly enables it; stamp storage abstraction and migration dry-run remain unimplemented; no production E2E, merge, deployment, or migration performed.