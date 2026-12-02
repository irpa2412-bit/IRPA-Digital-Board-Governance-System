# Production Firestore rules and indexes release checklist

This release is separate from frontend, Cloudflare Worker, Cloud Functions and Storage releases.

## Stage 1 — read-only preview (no production writes)

Workflow: **Read-only production Firestore rules and indexes preview**  
File: `.github/workflows/firestore-production-preview.yml`  
Project: `irpa-digital-board-governance`

1. Open **Actions → Read-only production Firestore rules and indexes preview → Run workflow**.
2. Select branch `main`.
3. Enter `PREVIEW ONLY` exactly in `confirm_read_only_preview`.
4. Review the live Firestore ruleset diff and composite-index inventory in the run summary/artifact.

This workflow contains only GET/LIST operations against Firestore Rules and Firestore index APIs. It contains no Firebase deploy command, Firestore create/update/delete command, Cloud Function deployment or record-writing operation. It authenticates with the dedicated `FIREBASE_READONLY_AUDIT_SERVICE_ACCOUNT` secret in the `production-readonly` environment.

For the no-write guarantee, that service account must be granted only read permissions (at minimum Firestore/Datastore Viewer and Firebase Rules Viewer as required by the APIs), not Editor, Owner or a Firebase deployment role. Do not reuse the production deployment service account.

## Stage 2 — publish (separate write-capable workflow)

Workflow: **Deploy production Firestore rules and indexes (no Cloud Functions)**  
File: `.github/workflows/firestore-production-no-billing.yml`  
Project: `irpa-digital-board-governance`

Only run this after reviewing Stage 1 and approving the exact diff.

1. Open **Actions → Deploy production Firestore rules and indexes (no Cloud Functions) → Run workflow**.
2. Select branch `main`.
3. Enter exactly `DEPLOY RULES` in `confirm_production_firestore_rules_deployment`.
4. Wait for the ruleset timestamp verification and composite-index readiness check.

This workflow is intentionally write-capable, but only after the exact confirmation. It publishes the complete checked-in files:
- `firestore.rules`
- `firestore.indexes.json`

The deployment command is restricted to `firestore:rules,firestore:indexes`. It does **not** deploy Cloud Functions, Hosting, Storage rules, Cloudflare Workers or application code. It uses `--non-interactive` and does not use `--force`.

At the reviewed repository revision, `firestore.indexes.json` declares zero composite indexes and zero field overrides. The live production index inventory remains unknown until Stage 1 runs. If the live indexes are not represented in the repository file, stop and reconcile the configuration before Stage 2.

## Rules represented in the checked-in file

The repository ruleset includes authenticated profile/role gates, actual-data write gates, administrative-profile access restrictions, research clearance/custodian checks and GIS field-entry controls. GIS entries are readable by authorized GIS roles/units; create is constrained by role, coordinate range, provenance and actual/trial markers; update and delete are denied.

The live production ruleset has not yet been retrieved. Do not assume the checked-in file is identical to production until Stage 1 provides the comparison.

## Manual verification

- Stage 1 must report the expected project and the active ruleset resource.
- Stage 1 must complete with `READ_ONLY_COMMAND_AUDIT=PASS`.
- Stage 1 must use the dedicated read-only service account; verify its IAM roles do not include write or deployment permissions.
- Stage 2 must report a new live ruleset resource and timestamp.
- Every configured composite index must reach `READY`; the workflow fails if an index needs repair or remains pending beyond 20 minutes.
- Run the emulator-equivalent Firestore rules tests from the same commit before live role acceptance checks.
- No historical field records are imported or copied by either workflow.
