# IRPA-DBGS forensic findings

Audit date: 2026-12-10 (UTC)
Scope requested: rolled-back baseline `26cc7ff4a9b8cb5aa6ba7c3067cd0e0762fc90a2` and archived post-baseline snapshot `868fdbe4df351d0122f8188aa012f7dffc96f107`.
Current branch at audit start: `main` = `fc2479bbdbf65b637ba6ca1a006ee21fdbd1b45d`.
This document records verified static evidence and explicit uncompleted procedures. It is not a claim that runtime/data/security testing passed.

## Snapshot inventory

| Measure | Baseline 26cc7ff | Archived snapshot 868fdbe |
|---|---:|---:|
| Git tree files | 941 | 970 |
| `src/pages/*.jsx` | 53 | 53 |
| `drive-gateway/src/*.(mjs|js)` | 68 | 74 |
| `.github/workflows/*.yml` | 111 | 115 |
| Tree API truncated | No | No |

The archived commit is fetchable by SHA. A branch named `archive/post-1207-868fdbe` was not found in the repository's first three branch-list pages; audit uses the exact immutable commit SHA rather than assuming that branch exists. Baseline and archive inventories were read from their own recursive Git trees.

## Findings

### F-001 — High — Worker routing is a shared-feature failure domain
- Evidence: `drive-gateway/src/router.mjs` exists in both snapshots; current main contains direct feature dispatch. Feature handlers include `signing.mjs`, `signatureRecovery.mjs`, `stampRoutes.mjs`, `documentLifecycle.mjs`, `meetingPortal.mjs`, `communicationsRoutes.mjs`, `gisUnit.mjs`, and `releaseReadinessRoutes.mjs`.
- Root cause: feature routing and shared infrastructure are co-located rather than isolated behind independent versioned contracts.
- Damage/risk: a router or shared-handler change can affect multiple portals and can create correlated release failures.
- Recommendation: introduce per-feature router modules and a mount-only root router in separately approved, gated migrations.

### F-002 — High — Signing and stamping share DOCX implementation internals
- Evidence: archived snapshot `868fdbe` contains `drive-gateway/src/docxSigning.mjs`, `stampCore.mjs`, `stampRoutes.mjs`, `stampProfileRoutes.mjs`, and `upload.mjs`. Prior source inspection established that stamp code imports DOCX package validation from the signing module.
- Root cause: a helper owned by a feature was reused by another feature instead of placed in a neutral package.
- Damage/risk: deleting or changing Word-signing internals can break DOCX stamping.
- Recommendation: move the package validator into neutral shared code only after contract tests prove PDF/DOCX stamping unchanged. Do not remove historical signing records or stamp paths.

### F-003 — High — Feature inventory and data ownership register are incomplete
- Evidence: `docs/portal-protection/portal-register.json` registers eight portals and has incomplete `collections` and `sharedDependencies` metadata for several entries. Repository contains additional portal pages including Authorization, Approval, Finance, Procurement, Research, Administrative Profiles, Release Readiness and dashboard surfaces.
- Root cause: protection registry is not a complete system architecture/data ownership catalogue.
- Damage/risk: unregistered features and collections may escape regression gates and change-impact review.
- Recommendation: inventory every frontend route, Worker route, collection and import edge before enforcing ownership boundaries.

### F-004 — High — Protected portal test gate does not prove whole-system coverage
- Evidence: `scripts/portal-protection-smoke.mjs` iterates `docs/portal-protection/portal-register.json` and executes only each registered entry's tests. Registry has eight portal entries and does not enumerate every portal page/Worker feature.
- Root cause: gate coverage is defined by a partial manually maintained register.
- Damage/risk: a PR may alter an unregistered portal without its contract suite being run by this gate.
- Recommendation: complete the register, add a completeness assertion, then make the all-feature gate required in branch protection and deploy workflows. Branch protection could not be read: GitHub API returned 403 `Resource not accessible by integration`.

### F-005 — Medium — Email-signing rebuild flag is disabled in current main
- Evidence: current main `drive-gateway/src/emailSigning/index.mjs` defines `EMAIL_SIGNING_REBUILD_ENABLED = false`; current `router.mjs` continues to dispatch legacy signing/recovery/stamp/document handlers.
- Root cause: new module exists alongside legacy route path without activation and full migration.
- Damage/risk: duplicated or divergent behavior can confuse maintenance and testing; presence of the module is not proof it is serving production requests.
- Recommendation: establish route ownership, lifecycle compatibility and end-to-end tests before enabling or replacing the legacy path.

### F-006 — Medium — Post-baseline tree expanded rather than remaining a minimal rollback baseline
- Evidence: baseline has 941 tracked files and 111 workflows; archived snapshot has 970 files and 115 workflows. Archive adds Worker modules including DOCX signing and stamp modules, absent from the baseline tree listing.
- Root cause: later work added feature code/workflows after the rollback baseline.
- Damage/risk: the larger state has additional interactions and CI/deployment surface; tree counts alone do not prove that each addition caused a production regression.
- Recommendation: build commit-to-regression attribution from workflow runs, PR check timelines and deploy records before ranking causes.

### F-007 — Medium — CI and release workflow inventory is not yet classified by trigger or gate role
- Evidence: baseline has 111 workflows; archive has 115. Current workflow set includes multiple Gateway, Cloudflare, PDF signing, DOCX signing, portal regression and deploy workflows.
- Root cause: no verified single workflow catalogue currently ties triggers, concurrency groups, required-check status, deployment targets and rollback behavior together.
- Damage/risk: duplicate trigger runs and partial deploy sequences cannot be ruled out.
- Recommendation: classify every workflow and correlate each run with its PR and production deployment. Do not infer failures from workflow names or counts.

### F-008 — High — Production data integrity remains unverified by this audit
- Evidence: no production Worker collection read, Storage inventory, or Auth-vs-members reconciliation was executed in this audit session.
- Root cause: no verified read-only, one-collection-per-request diagnostic interface and no available authorized runtime session for enumerating production records.
- Damage/risk: duplicates, orphans, unreadable legacy records, lifecycle inconsistencies and missing hashes/page counts remain unknown—not zero.
- Recommendation: run bounded read-only diagnostics through the production Worker, sequentially one collection per request, and retain record IDs/counts only in a protected audit artifact. Never mutate records.

### F-009 — High — Security review is incomplete; repository-vs-live Firestore rules comparison unavailable
- Evidence: Firestore rules were not fetched from the live Firebase project and compared to the rules files at both Git commits. Worker route authorization was not exhaustively evaluated with a static analyzer or live route matrix.
- Root cause: no verified read-only live ruleset access was available; no local analyzer execution was available.
- Damage/risk: fail-open checks, overly broad rules, missing route auth, self-assignment and data exposure have not been ruled out.
- Recommendation: compare live ruleset metadata/content with both Git snapshots using read-only credentials; run route-auth analysis and targeted authorization tests. Never deploy rules as part of this audit.

### F-010 — Medium — Requested static analyzers were not executed
- Evidence: no repository checkout/shell execution was available to run Madge, ESLint `no-undef`/`no-shadow`, duplicate-key/dead-code scans, or a complete route-auth scan against either tree.
- Root cause: the available GitHub integration exposed source/tree/commit operations but no repository shell or workflow-dispatch action for running arbitrary diagnostics.
- Damage/risk: circular imports, shadowing, undeclared variables, duplicate keys and dead code remain unquantified.
- Recommendation: add a read-only diagnostic workflow on this branch, run it on both exact SHAs, and attach raw reports before issuing a clean verdict.

### F-011 — Medium — Regression-cycle and deploy-failure ranking is not established
- Evidence: GitHub commit search surfaced signing-related history, but complete first-signing-commit-to-HEAD history, PR check timelines, deploy job logs, half-deploy outcomes and repair durations were not enumerated.
- Root cause: commit search snippets are not sufficient to attribute regressions; complete workflow and deployment event correlation is required.
- Damage/risk: top-10 damaging builds and per-feature repair-cycle ranking would be speculative if published now.
- Recommendation: correlate full commit ancestry, merged PRs, required-check snapshots, workflow run/job conclusions and Worker/web deployment events. Count a repair cycle only when a regression and its verified correction are linked.

### F-012 — Low — Archived snapshot branch alias is not present in the inspected branch listing
- Evidence: Git ref lookup for `archive/post-1207-868fdbe` returned 404; the exact commit `868fdbe4df351d0122f8188aa012f7dffc96f107` is fetchable and its tree is complete.
- Root cause: the archived state is available by commit SHA, but the named branch alias is not currently discoverable.
- Damage/risk: operators relying on the branch name may not find the snapshot; the immutable commit remains addressable.
- Recommendation: cite the SHA as the archive identifier. Do not recreate or rewrite the archive ref as part of this audit.

## Execution status and explicit limits

- Read-only Git tree inspection completed for baseline and archive.
- No source, workflow, rules, secret, production record or Storage object was modified.
- No data collection counts, duplicate hashes, orphan report, unreadable-record IDs, Auth reconciliation, live Firestore rules comparison, Madge report, ESLint report, route-auth scan, full history ranking, or deploy chronology was produced.
- No claim is made that the production data or security posture is clean.
