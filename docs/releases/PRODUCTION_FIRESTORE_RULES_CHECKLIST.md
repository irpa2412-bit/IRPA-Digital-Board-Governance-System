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

For the no-write guarantee, the preferred configuration is a **custom project role** containing only these read permissions:

- `datastore.entities.get` and `datastore.entities.list` — required by the aggregate field-source audit.
- `datastore.schemas.get` and `datastore.schemas.list` — Firestore index metadata read operations (the older `datastore.indexes.*` names are aliases).
- `datastore.databases.getMetadata` — database metadata read.
- `resourcemanager.projects.get` and `resourcemanager.projects.list` — project metadata read.
- `firebaserules.releases.get` and `firebaserules.rulesets.get` — the preview's two direct GET requests.

The workflows do not need Firestore entity writes, index changes, Rules API publishing, Cloud Functions, Hosting, Storage, or Cloudflare permissions. If a predefined role is operationally necessary, the minimum practical pair is `roles/datastore.viewer` plus `roles/firebaserules.viewer`. **Important:** `roles/datastore.viewer` permits read access to all Firestore documents in the project; it is read-only, not collection-scoped. The Admin SDK used by the audit bypasses Firestore Security Rules, so IAM is the effective access boundary. Do not reuse the production deployment service account.

Do not add `serviceusage.services.use`, token-creation, or other permissions unless a specific documented permission error proves they are required; review any proposed addition before granting it.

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


## Google Cloud IAM review gate — do not run either workflow until verified

1. Open **Google Cloud Console → IAM & Admin → Service Accounts** and select project `irpa-digital-board-governance`.
2. Identify the exact service account whose JSON key is stored in GitHub Actions secret `FIREBASE_READONLY_AUDIT_SERVICE_ACCOUNT`. Do not paste or disclose the JSON/private key. Confirm its `project_id` is `irpa-digital-board-governance` and note its `client_email`.
3. Open **IAM & Admin → IAM** for the project. Search for that exact service-account principal. Record every direct role and whether it is inherited.
4. Inspect inherited grants at the parent folder and organisation levels, plus any group-based grants. Use Policy Troubleshooter / Policy Analyzer to check the effective permissions, not only the project-level row.
5. Inspect every custom role assigned to the account. Confirm it contains only the read permissions listed above and no `create`, `update`, `delete`, `write`, `publish`, `admin`, or index mutation permissions.
6. Inspect the service account's own IAM policy and key list. Confirm no unexpected principals can impersonate it and no unnecessary key exists. The workflow's JSON-key authentication does not require granting the service account Owner, Editor, Service Account Admin or Token Creator.
7. Confirm there are no broad or write-capable roles, including `roles/owner`, `roles/editor`, `roles/datastore.owner`, `roles/datastore.user`, `roles/datastore.admin`, `roles/datastore.indexAdmin`, `roles/firebaserules.admin`, `roles/firebase.admin`, `roles/firebase.developAdmin`, `roles/cloudfunctions.admin`, `roles/firebasehosting.admin`, or equivalent custom roles.
8. Save a screenshot or written record of the role names and effective-permission review with private keys, email addresses not needed for the review, and other secrets redacted. Do not send credentials.
9. Stop if any unexpected inherited permission, custom write permission, or impersonation path is found. No workflow should run until the issue is resolved by the authorised cloud administrator and you separately approve the run in writing.

**This checklist is review guidance only. No IAM role, service account, key, GitHub secret or environment is changed by these PRs.**