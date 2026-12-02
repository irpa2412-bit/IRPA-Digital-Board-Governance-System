# Production Firestore rules and indexes release checklist

This is a separately authorized production operation. A normal frontend or application release does **not** publish Firestore rules or indexes.

## What the manual workflow publishes

Workflow: **Deploy production Firestore rules and indexes (no Cloud Functions)**  
File: `.github/workflows/firestore-production-no-billing.yml`  
Project: `irpa-digital-board-governance`

It runs only from **Actions → Deploy production Firestore rules and indexes (no Cloud Functions) → Run workflow**. Use the following two-stage process.

### Stage 1 — read-only preview (required first)

- Branch: `main` (after this PR is merged).
- `preview_only`: `true`
- `confirm_production_firestore_rules_deployment`: leave the default `no`.

This run reads the currently published Firestore ruleset and composite-index inventory, compares the live rules text with the checked-in `firestore.rules`, and publishes the exact rules diff plus index counts in the workflow summary and artifact. It does **not** deploy or modify production.

Review the rules diff and index inventory before proceeding. If the diff is unexpected or live indexes are not represented by the repository file, stop and share the preview run link; do not run the publishing stage.

### Stage 2 — publishing (only after reviewing the preview)

- Branch: `main` (or a separately approved release branch).
- `preview_only`: `false`
- `confirm_production_firestore_rules_deployment`: type exactly `DEPLOY RULES` (uppercase, one space).

Any other confirmation value fails the workflow. The publishing step is gated on both `preview_only=false` and the exact confirmation. Do not enter the confirmation unless you intend to publish both configuration files.

## Exact files and scope

- `firestore.rules` — the complete Firestore Security Ruleset checked into the selected branch.
- `firestore.indexes.json` — the complete composite-index and field-override configuration checked into the selected branch.

The deploy command is restricted to `firestore:rules,firestore:indexes`. It does **not** deploy Cloud Functions, Hosting, Storage rules, Cloudflare Workers, or application code.

At the reviewed repository revision, `firestore.indexes.json` contains an empty `indexes` array and an empty `fieldOverrides` array. Therefore this revision declares no composite indexes or field overrides. The actual live composite-index inventory is not known until the read-only preview runs.

The deploy command uses `--non-interactive` and does not use `--force`. If live indexes or field overrides are missing from the checked-in configuration, Firebase CLI may stop with an index mismatch rather than deleting them. Do not add `--force` to bypass that protection. Reconcile the preview output into the index file before attempting Stage 2.

## Rules represented in the checked-in file

The repository ruleset includes authenticated profile/role gates, the actual-data write gate, administrative-profile access restrictions, research clearance/custodian checks, and GIS field-entry controls. GIS field entries are readable by authorized GIS roles/units; create is constrained by role, coordinate ranges, provenance and actual/trial markers; update and delete are denied.

**Important:** before Stage 1, the live production ruleset has not been retrieved. The preview workflow now retrieves it and publishes the exact diff. Until that preview is run, no line-by-line claim is made about differences between checked-in rules and currently published production rules.

## Operator steps

1. Open the repository's **Actions** tab.
2. Select **Deploy production Firestore rules and indexes (no Cloud Functions)**.
3. Run Stage 1 with `preview_only=true` and confirmation `no`.
4. Review the live rules diff and index inventory in the run summary/artifact.
5. If the diff is approved and the index configuration is reconciled, run Stage 2 with `preview_only=false` and confirmation exactly `DEPLOY RULES`.
6. Wait for the **Publish and verify Firestore configuration** job to complete successfully.
7. Record the run URL, deployed ruleset resource, ruleset creation timestamp, and composite-index readiness output.
8. If the workflow fails, do not assume the deployment succeeded. Share the run URL and failed step for diagnosis.

## Post-release checks

- Confirm the workflow reports the expected Firebase project: `irpa-digital-board-governance`.
- Confirm a live ruleset resource and creation timestamp are printed.
- Confirm every configured composite index is `READY`; the workflow fails if an index is `NEEDS_REPAIR` or remains pending beyond 20 minutes.
- Run the emulator-equivalent GIS rules test suite from the matching commit before live manual role checks.
- No historical field records are imported or copied by this workflow.
