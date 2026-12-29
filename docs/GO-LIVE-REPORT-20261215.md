# IRPA-DBGS Go-Live Evidence Report — 2026-12-15

**Repository:** `irpa2412-bit/IRPA-Digital-Board-Governance-System`  
**Verified production release commit:** `8edb679c23c1386c642f840f2459da738986b598` (PR #1217)  
**Follow-up verification branch:** `fix/documents-go-live-workflow-triggers-20261215`  
**Executive Director letterhead approval:** YES, 15 December 2026.  
**Disposition:** PR #1217 deployed successfully. Migration workflow ran safely with zero eligible source records. Production smoke tests passed. The dedicated 13-document production E2E and revised stamp canary were skipped by an incorrect workflow_run trigger name; this branch corrects both triggers and adds workflow_dispatch for the E2E. Live stamp canary and full document E2E remain unverified until the corrected workflows run.

## 1. Merge and PR #1216 scope

- PR #1217 merge commit: `8edb679c23c1386c642f840f2459da738986b598`.
- Commit URL: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/8edb679c23c1386c642f840f2459da738986b598
- PR #1217 was not reopened or repeated.

PR #1216 requested items present in the merged commit:
1. **Provider-aware storage abstraction:** Drive `fileId` and R2 `primaryStorageId` references are normalized through `drive-gateway/src/storageReference.mjs`; document retrieval, stamp and restore paths use the provider adapter. R2 retrieval SHA-256 regression coverage is included.
2. **Migration workflow:** `.github/workflows/issued-document-storage-migration.yml` and `drive-gateway/scripts/migrate-issued-document-storage.cjs` are present. The workflow requires `LETTERHEAD_APPROVED=YES`, verifies source and read-back hashes, writes audit records on actual migrations, and never deletes originals.
3. **Production E2E workflow:** `.github/workflows/documents-go-live-production-e2e.yml` and `playwright.documents-go-live.config.mjs` are present. Its original trigger incorrectly listened for `Deploy IRPA Google Drive Gateway`, while the active deployment workflow is named `Deploy IRPA Gateway to Cloudflare Production (No Secret Sync)`. That trigger is corrected on this follow-up branch; production E2E has not yet run.
4. **Revised stamp canary:** `drive-gateway/scripts/stamp-production-canary.cjs` checks versioned stamp-module disabled responses, ED Administrative Profiles stamp-image access, non-ED denial, PDF/DOCX stamping and restoration. Its workflow trigger had the same obsolete workflow name and is corrected on this branch. Live canary execution remains pending.
5. **Stamp flag OFF:** production `drive-gateway/wrangler.toml` sets `ELECTRONIC_STAMP_MODULE_ENABLED = "false"`; `cloudflare-gateway-deploy.yml` passes false explicitly; `cloudflare-production-gateway-no-secret-sync.yml` passes false explicitly; `cloudflare-production-gateway.yml` deploys the default config; and the narrow document-issuance deploy preserves the config value while changing only issuance/pathway flags. The deployed Gateway run used the explicit false override. The live endpoint behavior still requires the revised canary.

No PR #1216 feature item is absent from the PR #1217 source diff. The two production verification workflow triggers were defective and are corrected in this follow-up branch.

## 2. Production deployment evidence

- Gateway deployment run: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49479125358 — **success**.
  - Worker: `irpa-google-drive-gateway`
  - Version: `64c6a029-f32d-4c47-9bb7-56d603fc1700`
  - Live `/health`: HTTP 200.
  - Returned commit: `8edb679c23c1386c642f840f2459da738986b598`.
  - Production pathway: V2=true, mode=all-users, canaryCount=0.
  - Gateway production data canary: PASS; five category refusals passed.
- Frontend deployment run: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49479125298 — **success**.
  - Worker: `irpa-digital-board-governance-frontend`
  - Version: `0d773b08-bb98-40c2-8534-708b5288d3a8`
  - Live HTML build identity: `8edb679c23c1386c642f840f2459da738986b598`.
  - All 9 emitted static assets matched build output SHA-256.
  - Frontend Worker health: `{"ok":true,"service":"IRPA-DBGS frontend static assets","backendMode":"firebase-auth-and-firestore-retained"}`.
- Production Chromium smoke run: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49479367966 — **success**.
  - Firebase Hosting and Cloudflare frontend: HTTP 200.
  - Build commit matched on both.
  - Six viewport widths passed: 360, 390, 768, 1024, 1366, 1920.
  - Browser page errors: 0.
  - Document Lifecycle module chunk: HTTP 200 and local/live SHA-256 matched.

## 3. Stamp flag and canary

- Production Wrangler default: OFF.
- Active deployment workflow explicit override: OFF.
- Secondary no-secret-sync deployment explicit override: OFF.
- Narrow document-issuance deployment preserves the default OFF value.
- Gateway deployment run 49479125358 succeeded with the false override.
- Revised stamp canary run: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49479131840 — **skipped** because its workflow_run trigger referenced the obsolete workflow name. The follow-up branch corrects this trigger.
- Therefore, the source and deployment configuration establish OFF, but the requested live HTTP proof that `/api/electronic-stamp` returns 404/410 and that Administrative Profiles stamp access is ED-only is **pending the corrected canary**. No live status is claimed here.

## 4. Migration evidence

Migration run: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49479125491 — **success**.

- Production Gateway precondition: HTTP 200 and exact commit match.
- Executive Director letterhead approval input: `YES`.
- Dry-run: success.
  - Eligible/to migrate: **0**
  - Skipped: **0**
  - Failed: **0**
- Real migration: success, automatically proceeded because dry-run failed=0 and approval=YES.
  - Migrated: **0**
  - Skipped: **0**
  - Failed: **0**
- Audit records created: **0**, because there were no eligible records to migrate.
- Original Drive objects deleted: **0**.
- No Firestore records were changed by the migration.

A zero-eligible result is not evidence that existing documents were migrated; it means the current production query found no eligible issued PDF records matching the migration filter.

## 5. Production E2E and smoke evidence

- General production browser smoke: PASS, run 49479367966.
- Dedicated 13-document E2E: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49479368045 — **skipped** because the workflow listened for the obsolete Gateway deployment workflow name. Corrected trigger and manual dispatch support are on this follow-up branch.
- Dedicated stamp canary: run 49479131840 — **skipped** for the same obsolete workflow-name reason; corrected trigger is on this follow-up branch.
- Production 13-document assertions therefore remain unexecuted: role-menu screenshots, each document form/save/PDF, UID and parallel uniqueness, approved letterhead/logo, register, QR, ED void, Board Secretary read-only, stamp/remove, and non-ED refusal.
- Screenshot artifact paths: **none yet**; the dedicated E2E did not execute.
- Canary cleanup: no dedicated E2E fixture IDs were created by the skipped run, so there were no such records to clean up.

## 6. Follow-up workflow correction

Branch: `fix/documents-go-live-workflow-triggers-20261215`.

- Corrects the production E2E and stamp-canary `workflow_run` subscriptions to the actual active Gateway workflow name.
- Adds `workflow_dispatch` support to the dedicated E2E workflow.
- Extends the active Gateway deployment workflow path filters so these workflow corrections cause a fresh protected production Gateway deployment; that successful deployment will trigger the corrected canary and E2E workflows.
- The follow-up PR and its checks/deployment/E2E are not yet verified. Do not treat the production canary or 13-document E2E as passed until their new run links are green.

## 7. ED five-line live checklist

1. Open the IRPA-DBGS application and sign in as Executive Director; navigate to **Administrative Profiles & Archives**.
2. Upload or replace the authorised IRPA stamp image and confirm the stored image is visible.
3. Issue one **Cash Receipt** through the normal Documents workflow.
4. Open that Cash Receipt and apply the stored ED stamp; confirm the stamped PDF opens.
5. Scan its QR code and confirm the verification page identifies the same Cash Receipt.

**Actions requiring the Executive Director:** (a) upload/replace the authorised stamp image — the actual approved image and ED-authenticated administrative session are required; (b) issue one live Cash Receipt and stamp it — this is a real authorised business transaction, not a synthetic test fixture; (c) scan its QR using a device camera — requires the ED's physical device. All automated verification evidence must be green before treating these as release acceptance steps.
