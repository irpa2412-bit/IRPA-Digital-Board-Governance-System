# Production Firestore call inventory and reduction proposal — 2026-12-22

## Scope and method

This is a source-only inventory. No Firebase or Google Cloud console, production Firestore endpoint, production login, or authenticated production route was accessed while preparing it. Counts below are source-derived SDK/REST operations per workflow run, not measured production usage.

For collection queries, Firestore document reads equal the number of returned documents (N), not one read merely because the source has one `.get()` call. Calls made by Worker routes are marked variable because each route performs its own authorization and record lookups. The table does not claim an exact total where a route's internal reads depend on the selected record and identity.

## Workflows that access production Firestore document data

| Workflow | Trigger | Direct Firestore operations per run | Write behaviour |
|---|---|---|---|
| `.github/workflows/issued-document-storage-migration.yml` | Pushes touching the migration workflow/script; `workflow_run` after successful production Gateway deployment; manual dispatch | Default dry-run performs one full `documents` collection query: N document reads. Apply mode adds, per eligible document E, one document readback and one audit readback (2E reads). | Dry-run: 0. Apply mode: one batch with 2E writes (document tombstone/update + audit record per eligible document). |
| `.github/workflows/stamp-production-canary.yml` | `workflow_run` after successful production Gateway deployment; manual dispatch | Direct Admin SDK setup performs 3 document reads (admin profile and two member profiles). Worker route calls add variable reads/writes for stamp, upload, issue, attach and cleanup checks. | Direct setup includes 1 admin-profile write plus up to 2 fixture creates; cleanup adds 1 admin restore/delete and up to 2 fixture deletes. Worker route writes are additional and record-dependent. |
| `.github/workflows/cloudflare-document-pathway-canary.yml` | Push touching the workflow or committed canary request; manual dispatch | When the V2 canary is enabled and the allowlist is empty, direct setup reads one `signatureProfiles/{uid}` and one `members/{uid}` document. It also calls shared-document list twice on the create path. | Up to 2 fixture creates (signature profile and non-canary member) plus one shared-document upload route. Current production health reports V2 disabled and canary count 0, so the guarded fixture path is not active. |
| `.github/workflows/stamp-403-production-readonly-check.yml` | Manual dispatch and its explicit production-check marker push | One direct `adminProfiles/{edUid}` read; authenticated Worker probe reads are variable. | No direct Firestore write in the script. |
| `.github/workflows/meeting-real-record-protection-canary.yml` | Owner-initiated manual dispatch / authorised issue-comment path; PR validation is non-production | Normal canary path has two collection queries plus five document reads (7 reads total, excluding Worker route reads). | One `meetingRecords` update in the normal path; up to two compensating writes if the test must restore a prior fixture state. No real meeting deletion is intended. |
| `.github/workflows/member-profile-role-audit.yml` | Manual dispatch | Two collection scans; N member reads plus G grant reads. | 0 Firestore writes. Report output is stored as a CI artifact/summary. |
| `.github/workflows/production-access-verification.yml` | Manual dispatch only | Branch-dependent REST GET probes of member and admin profile documents; source contains at least 8 possible GET sites, but not all execute on every branch. | One allowed self-profile update probe and separate denied-write probes; no production data is intentionally retained by the verification flow. Owner-only. |
| `.github/workflows/firebase-deploy.yml` | Push to main on application paths; manual dispatch with `authorize_production_data_migration=yes` | Ordinary push deploy does not run the four production data-migration blocks. The manual migration path scans `signatureEnvelopes` (E reads) and `signatureProfiles` (P reads), plus variable collection scans for UID synchronisation. | Manual migration can write admin profiles, UID links, envelope metadata and signer identities. Per-record writes depend on eligible records; this is not a routine deployment step. |
| `.github/workflows/documents-go-live-production-e2e.yml` | Push/PR source validation; full production E2E only with manual `RUN_FULL_SUITE` confirmation | For each of four synthetic identities, fixture setup reads `members/{uid}` and `adminProfiles/{uid}` (2 reads per identity); E2E Worker routes add variable reads. Cleanup reads those two documents again. | Setup writes one member profile per identity and an admin profile for the ED fixture; cleanup deletes only run-owned TRIAL fixtures. Full suite is manual-only. |
| `.github/workflows/targeted-finance-documents-production-e2e.yml` | Push/PR source validation; full production E2E only with manual `RUN_TARGETED_SUITE` confirmation | One `members/{uid}` read on setup and one on cleanup. Worker route reads are variable. | One synthetic TRIAL member write on setup and one conditional delete on cleanup. Full suite is manual-only. |
| `.github/workflows/backup-irpa-production-accounts.yml` | Manual dispatch with exact owner confirmation | One full `members` collection scan (N reads), plus paginated Firebase Auth `listUsers` calls. | 0 Firestore writes; encrypted backup is written to the designated Drive destination. |
| `.github/workflows/finance-production-reset.yml` | Manual dispatch with exact destructive confirmation | Collection-tree scans and verification reads for selected collections; exact reads depend on the collections and record counts present. | Deletes selected records in batches and writes a reset audit record. Destructive; retain owner-only manual control. |
| `.github/workflows/pcu-backup-recovery-preflight.yml` | Manual dispatch | Read-only profile and PCU record probes; count depends on the configured profile/collection list. | 0 Firestore writes. |

## Firestore Rules/configuration API workflows (not document reads/writes)

- `firestore-production-no-billing.yml`: manual-only Firestore Rules/index deployment. It changes or reads Rules/index configuration, not application documents.
- `firestore-compiled-rules-size-audit.yml`: manual-only Rules API inspection and temporary ruleset operations. It does not scan application document collections.
- `live-production-health-readonly.yml` and `document-governance-live-readonly.yml`: health/CORS checks; no Firestore document reads or writes.
- `cloudflare-production-gateway-no-secret-sync.yml`: normal Worker deployment and `/health` verification do not require document reads/writes. The separate document-pathway fixture path is gated by V2 state; production currently reports V2 disabled.

## Recommended call reduction (proposal only; not applied here)

1. **Remove automatic post-deploy execution of the stamp canary.** Change `stamp-production-canary.yml` from `workflow_run` after every production Gateway deployment to manual dispatch. Keep the complete canary and its assertions; the owner can run it when a release needs this evidence.
2. **Make issued-document migration manual-only.** Remove the push and post-deploy triggers from `issued-document-storage-migration.yml`. Keep dry-run as the default and require the existing explicit apply input for writes. Preserve all migration and readback checks.
3. **Make document-pathway and 403 canaries manual-only.** Remove marker-push triggers from `cloudflare-document-pathway-canary.yml` and `stamp-403-production-readonly-check.yml`; retain their full test bodies and manual inputs.
4. **Keep destructive and broad production operations manual-only.** Do not schedule finance reset, account backup, profile audit, meeting canary, production access verification, or E2E fixture setup/cleanup.
5. **Do not reduce test coverage.** PR, emulator, mocked Gateway, fixture, signature, security, integrity, and full consolidated-register checks remain unchanged. Only production invocation frequency is proposed to change.
6. **No scheduled production writes.** If the owner later wants periodic evidence, consider a daily read-only audit only after separate review of its exact query cardinality and quota impact.

## Owner review required

This PR is documentation only. It does not edit workflow triggers, scripts, application code, Firestore Rules, data, secrets, bindings, or deployment configuration. The trigger changes above are recommendations, not implemented changes.