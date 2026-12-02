# Production Firestore rules and indexes release checklist

This is a separately authorized production operation. A normal frontend or application release does **not** publish Firestore rules or indexes.

## What the manual workflow publishes

Workflow: **Deploy production Firestore rules and indexes (no Cloud Functions)**  
File: `.github/workflows/firestore-production-no-billing.yml`  
Project: `irpa-digital-board-governance`

It runs only from **Actions → Deploy production Firestore rules and indexes (no Cloud Functions) → Run workflow**. The required input is:

- Input name: `confirm_production_firestore_rules_deployment`
- Exact value: `DEPLOY RULES` (uppercase, with one space)

Any other value fails the workflow's confirmation step. Do not type this value unless you intend to publish both configuration files.

## Exact files and scope

- `firestore.rules` — the complete Firestore Security Ruleset checked into the selected branch (normally `main`).
- `firestore.indexes.json` — the complete composite-index and field-override configuration checked into the selected branch.

The command is restricted to `firestore:rules,firestore:indexes`. It does **not** deploy Cloud Functions, Hosting, Storage rules, Cloudflare Workers, or application code.

At the reviewed repository revision, `firestore.indexes.json` contains an empty `indexes` array and an empty `fieldOverrides` array. Therefore this revision declares no composite indexes or field overrides; it does not request deletion of unrelated Firebase services. Confirm the exact branch and commit shown by the workflow before dispatch.

## Rules changes versus live production

The repository ruleset includes authenticated profile/role gates, the actual-data write gate, administrative-profile access restrictions, research clearance/custodian checks, and GIS field-entry controls. GIS field entries are readable by the authorized GIS unit/roles; create is constrained by role, WGS84 coordinate ranges, provenance and actual/trial markers; update and delete are denied.

**Important:** the live production ruleset was not retrieved during preparation. Therefore no honest line-by-line claim can be made here about differences between the checked-in rules and the currently published production rules. The workflow verifies the resulting live ruleset identifier and timestamp, but it does not produce a semantic before/after rules diff. Review the checked-in `firestore.rules` against the current production rules before dispatch if you need a change-by-change approval record.

## Operator steps

1. Open the repository's **Actions** tab.
2. Select **Deploy production Firestore rules and indexes (no Cloud Functions)**.
3. Select **Run workflow** and branch `main` (unless a separately approved release branch is intended).
4. Enter exactly `DEPLOY RULES` in `confirm_production_firestore_rules_deployment`.
5. Start the workflow.
6. Wait for the **Publish and verify Firestore configuration** job to complete successfully.
7. Record the run URL, deployed ruleset resource, ruleset creation timestamp, and composite-index readiness output.
8. If the workflow fails, do not assume the deployment succeeded. Share the run URL and failed step for diagnosis.

## Post-release checks

- Confirm the workflow reports the expected Firebase project: `irpa-digital-board-governance`.
- Confirm a live ruleset resource and creation timestamp are printed.
- Confirm every configured composite index is `READY`; the workflow fails if an index is `NEEDS_REPAIR` or remains pending beyond 20 minutes.
- Run the emulator-equivalent GIS rules test suite from the matching commit before live manual role checks.
- No historical field records are imported or copied by this workflow.
