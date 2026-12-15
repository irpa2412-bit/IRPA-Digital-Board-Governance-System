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
- The review PDF and three PNG previews remain local review attachments. They have not been committed as base64 text; neither has the source DOCX or extracted `image1.png`. The GitHub connector can create base64 blobs, but this connector session cannot read the local attachment bytes to encode or hash them. The exact blocked files are `docs/letterhead-preview/cash-receipt-preview.png`, `docs/letterhead-preview/purchase-order-preview.png`, `docs/letterhead-preview/payment-voucher-preview.png`, `docs/letterhead-preview/IRPA-letterhead-document-previews-20261215.pdf`, `docs/letterhead-source/A Letter Head Draft.docx`, and `docs/letterhead-source/image1.png`. No replacement or guessed hashes were committed.
- Byte identity between the extracted emblem and `public/irpa-logo.jpg` has not been established.

## Stamp module flag

- Production Wrangler config: OFF.
- Primary Gateway deploy workflow: previously OFF (as recorded in PR #1215).
- Secondary no-secret-sync production workflow: main had an explicit ON override; this branch changes it to OFF.
- No deployment has been run from this branch. Therefore this report does not claim the live Worker has the new branch's effective flag.
- The production stamp canary was revised in commits `007e81fa2d90532e547dfcf66eb3210691044359` and `f95ee6d4ad59b27676de2453b7dec4e3b5f28836`: it now expects the versioned `/api/electronic-stamp` route to return disabled (404/410), verifies the Administrative Profiles stamp image remains readable by the ED, and checks non-ED denial. A source-level regression assertion was added in `d7d9dbb5c64b2654f145c8932b1dc9084d9f290b`. The revised canary has not been executed against production.

## Storage abstraction and migration

Not implemented or run in this release pass:
- Provider-aware Drive/R2 storage reference. The active stamp route uses the `ctx.storage` R2 adapter and expects `documents.status === "Stored"` plus `primaryStorageId`; issued-document lifecycle records are stored in Firestore with Drive `fileId` and different issuance/status fields. The runtime stamp context currently exposes Drive-backed `ctx.storage` only for the legacy e-sign storage adapter, and the issuance route does not attach that adapter to the new stamp route. A safe implementation needs an explicit provider adapter plus transactional Firestore document/audit integration; no storage mutation was attempted.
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

No migration counts or screenshot artifact paths exist. The PR checks for the latest commit `d7d9dbb5c64b2654f145c8932b1dc9084d9f290b` were still queued/in progress at the last poll; the `Authorization Functions Integration Gate` completed successfully, and `Staging Gateway E2E and Deploy` was skipped. Latest Actions run links: [PR 1179 contract probe](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49467076808), [Authentication and Identity Parity Tests](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49467076780), [IRPA Security Baseline Gate](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49467076761), [PDF E-Signature Tests](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49467076969). These are PR CI runs, not deployment, migration, E2E or canary evidence.

## Additional canary changes

- `drive-gateway/scripts/stamp-production-canary.cjs`: versioned module must be disabled (404/410); non-ED must be refused by the Administrative Profiles stamp-image endpoint.
- `drive-gateway/tests/stamp-production-canary-script.test.mjs`: source contract assertions for the revised canary.
- Commits: `007e81fa2d90532e547dfcf66eb3210691044359`, `f95ee6d4ad59b27676de2453b7dec4e3b5f28836`, `d7d9dbb5c64b2654f145c8932b1dc9084d9f290b`.

## Files changed in this branch

- `.github/workflows/cloudflare-production-gateway-no-secret-sync.yml`: set the Wrangler override to `ELECTRONIC_STAMP_MODULE_ENABLED:false`.
- `docs/letterhead-source/README.md`: record Executive Director approval dated 2026-12-15.
- `public/assets/letterhead.svg`: remove draft/not-approved wording and mark the shared asset approved.
- `drive-gateway/scripts/stamp-production-canary.cjs`: revised production flag and ED/non-ED checks.
- `drive-gateway/tests/stamp-production-canary-script.test.mjs`: canary source contract assertions.
- `docs/GO-LIVE-REPORT-20261215.md`: this report.

## Connector-blocked file inputs

The binary-to-base64 step is blocked because the connector exposes repository text files and Git objects, not the local bytes of the six review attachments listed above. The required workflow cannot safely verify the MANIFEST hashes or pixel-compare the source emblem until those exact bytes are available to the GitHub connector as base64 input. No retry using another tool was made.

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
