# IRPA-DBGS Go-Live Work Report — 2026-12-15

**Branch:** `release/documents-go-live-20261215`  
**Base:** `main` at `79a9ff40a81e97aaf3f70844062dca3db5d9bf87`  
**Repository:** `irpa2412-bit/IRPA-Digital-Board-Governance-System`  
**Executive Director approval:** `LETTERHEAD APPROVED`, received 2026-12-15 04:50:33Z.  
**Disposition:** approval recorded; code release and production migration gates remain open pending implementation and verification.

## Verified starting state

- PR #1215 was merged into main at `79a9ff40a81e97aaf3f70844062dca3db5d9bf87`.
- `drive-gateway/wrangler.toml` on main sets production `ELECTRONIC_STAMP_MODULE_ENABLED = "false"`.
- The secondary production workflow `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml` on main explicitly passed `ELECTRONIC_STAMP_MODULE_ENABLED:true` to Wrangler. This was a live source-level deployment-path conflict. The release branch changes that argument to `false`.
- The source currently routes Administrative Profiles stamp endpoints separately from the versioned stamp module dispatcher. This is source inspection, not a live production HTTP probe. Live Worker flag state and Administrative Profiles availability have not yet been verified.

## Letterhead approval and shared asset

- Executive Director approval received: 2026-12-15.
- `public/assets/letterhead.svg` is the shared A4 asset referenced for the document UI. Its title and description now record approval and the 13-type shared use.
- `docs/letterhead-source/README.md` records approval date and source provenance.
- The approved shared asset is intended to be consumed by all 13 document types; an automated 13-type render/use matrix has not yet been executed.
- The review PDF and three PNG previews remain local review attachments. They have not been committed as repository binary assets in this change. The source DOCX is likewise not committed.
- Byte identity between the extracted emblem and `public/irpa-logo.jpg` has not been established.

## Stamp module flag

- Production Wrangler config: OFF.
- Primary Gateway deploy workflow: previously OFF (as recorded in PR #1215).
- Secondary no-secret-sync production workflow: main had an explicit ON override; this branch changes it to OFF.
- No deployment has been run from this branch. Therefore this report does not claim the live Worker has the new branch's effective flag.
- Revised production stamp canary has not yet been implemented. It must expect versioned `/api/electronic-stamp` disabled while separately verifying the Administrative Profiles stamp route is available and ED-only.

## Storage abstraction and migration

Not implemented or run in this release pass:
- Provider-aware storage abstraction supporting Drive `fileId` and R2 `primaryStorageId`.
- Dry-run migration workflow with `dry_run` and `letterhead_approved=YES` inputs.
- Read-back SHA-256 verification, durable audit records, and migrated/skipped/failed counts.
- Proof that original Drive/R2 objects are never deleted.

**Migration counts:** migrated: NOT RUN; skipped: NOT RUN; failed: NOT RUN. No records were migrated or deleted.

The real migration must not execute until the provider-aware path is implemented and tested, the dry-run has zero failures, every candidate has verified source and read-back hashes, and an audit record is confirmed.

## Production E2E and deployment

Not run:
- Playwright production E2E for all 13 document types, roles, UID uniqueness/parallel issuance, QR, void, stamp, stamp removal, and non-ED refusal.
- Role-menu screenshots and test artifact capture.
- Cleanup of `DOC-*-CANARY-*` records (no canary records were created in this pass).
- Migration dry-run or real migration.
- Worker/frontend deployment, production smoke test, or final canary.

No Actions run links, migration counts, or screenshot artifact paths are claimed because no corresponding runs have been triggered or completed.

## Files changed in this branch

- `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml`: set the Wrangler override to `ELECTRONIC_STAMP_MODULE_ENABLED:false`.
- `docs/letterhead-source/README.md`: record Executive Director approval dated 2026-12-15.
- `public/assets/letterhead.svg`: remove draft/not-approved wording and mark the shared asset approved.
- `docs/GO-LIVE-REPORT-20261215.md`: this report.

## Remaining release gates

1. Implement and test provider-aware Drive/R2 storage references without deleting originals.
2. Add and run the guarded migration dry-run; only run real migration automatically after zero dry-run failures and hash/read-back/audit validation.
3. Implement the revised stamp canary and production Playwright E2E, then run them in the requested order.
4. Confirm all required checks green before merge; deploy Worker and frontend only through the existing protected workflows.
5. Run production smoke test and final canary, then publish actual Actions links, counts, and screenshot artifact paths.

## ED post-release verification checklist

1. Sign in using the Executive Director account; confirm the ED-only menu is present.
2. Open Administrative Profiles & Archives and upload/replace the authorised stamp image.
3. Issue one Cash Receipt through the normal workflow.
4. Apply the stored ED stamp and confirm the stamped document opens.
5. Scan the Cash Receipt QR and confirm it resolves to the correct verification record.

**Human action remaining:** after the automated release gates are green, the ED must perform the five live-account checks above because the production identity, stamp image, and camera/QR scan are specific to the ED's authenticated device/session.
