# GIS Unit CI report — PR #1077

- PR: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1077
- Branch: `feat/gis-unit-20261204`
- Tested head before this report: `e0cf69b890622878cde1efea5a11fe995b6b1610`
- Scope: GitHub Actions pull_request runs only. No Firestore rules, staging deployment, or production deployment was performed.

## Failed jobs

| Workflow | Job | Step | Exact error | File |
|---|---|---|---|---|
| Diagnose IRPA startup crash with source maps (run [47263521353](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521353)) | startup-diagnostics | Install dependencies | `npm error code EUSAGE`; `npm ci` requires package.json and package-lock.json in sync; missing `jspdf@3.0.4`, `leaflet@1.9.4`, `proj4@2.23.0`, `shpjs@6.2.0` and transitive packages | `package-lock.json` |
| Meeting Cloudflare Migration Tests (run [47263521547](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521547)) | meeting-cloudflare-migration | Build governance application | `npm error code EUSAGE`; `npm ci` requires package.json and package-lock.json in sync; same four GIS dependencies and transitive packages missing | `package-lock.json` |
| Signature Envelope Refresh and Delivery Regression (run [47263521603](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521603)) | signature-regressions | Install application dependencies | `npm error code EUSAGE`; `npm ci` requires package.json and package-lock.json in sync; same four GIS dependencies and transitive packages missing | `package-lock.json` |
| Organisational Structure and Signature Matrix Validation (run [47263521566](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521566)) | application-and-signature; administrator-and-research-rules | Install application dependencies | `npm error code EUSAGE`; `npm ci` requires package.json and package-lock.json in sync; same four GIS dependencies and transitive packages missing | `package-lock.json` |
| Readability CI (run [47263521355](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521355)) | Build and token contrast | Clean dependency install | `npm error code EUSAGE`; `npm ci` requires package.json and package-lock.json in sync; same four GIS dependencies and transitive packages missing | `package-lock.json` |

## Separate non-GIS policy failure

The existing **IRPA Security Baseline Gate** (run [47263521432](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521432)), job `security-baseline`, step `Enforce protected portal repair policy with live run verification`, failed with the exact reason: `Protected changes must be split into one-portal PRs; multi-portal changes are blocked.` The step listed affected portals Board Members, Communication and Media, GIS Unit, Grants Intelligence, Invitation, Meeting, Members and Employees, and Signature. It listed `docs/portal-protection/portal-register.json`, `drive-gateway/src/gisUnit.mjs`, `src/App.jsx`, `src/pages/GISUnitPortal.jsx`, `src/styles/gis-unit.css`, and `tests/gis-unit-worker.test.mjs`. This is a PR-scope protection-policy failure, not a GIS runtime/test assertion; it was not altered.

## Lockfile regeneration

`package.json` declares `leaflet ^1.9.4`, `proj4 ^2.19.10`, `shpjs ^6.2.0`, and `jspdf ^3.0.4`; the root `package-lock.json` root dependency set and package entries do not contain them. CI resolves `proj4` to `2.23.0`. Do not hand-edit the lockfile. The repository workflow `.github/workflows/staging-gateway-e2e.yml`, job `local-e2e`, step `npm install --no-audit --no-fund`, is an existing npm-based regeneration step; however, its branch guard excludes `feat/gis-unit-20261204`, and the workflow does not commit the generated root lockfile back to the branch. A dedicated authorized CI lockfile-generation/commit step is therefore still required.

## Trigger and staging observations

- `Global Workspace Search and GIS CI` is configured for pull requests targeting `main` (path-filtered to source, tests, package manifests, and related files). Its PR run [47263521546](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521546) was **cancelled**, not skipped for draft status; its concurrency group has `cancel-in-progress: true`.
- `Staging Gateway E2E and Deploy` was observed as **skipped** for PR run [47263521382](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521382). Although the PR path filter includes `drive-gateway/**`, its job branch guards do not include `feat/gis-unit-20261204`. Its staging deploy jobs are guarded to specific named branches or a manual `workflow_dispatch` with explicit staging opt-in; this GIS branch is not in the allowed branch list. No staging deployment ran.
- `Production Promotion Gate` was skipped by its promotion conditions. No workflow was observed to be skipped specifically because PR #1077 was a draft; the PR was left draft.

## Remediation boundary

No application or workflow fix was committed in this pass. The dependency lockfile must be regenerated by npm in CI (not edited through the GitHub contents/tree API). The multi-portal protection failure requires PR-scope separation and was not changed. No retry/round can make the current GIS checks green while the root lockfile remains stale.
