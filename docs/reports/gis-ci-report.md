# GIS Unit CI report — PR #1077

- PR: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1077
- Branch: `feat/gis-unit-20261204`
- Current tested head: `e82463f49b89bb43af081475315969de144b2d68`
- Lockfile workflow: [47265323395](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47265323395) — completed successfully.
- Lockfile blob: `a08e9acf15fa67f31ed20cc9209e749e2cddd97c`; npm regenerated it and the four declared GIS dependencies (leaflet, proj4, shpjs, jspdf) are present.
- Main merge: merge commit `e82463f49b89bb43af081475315969de144b2d68`; main head `e80420d495b84c7faf24f114a64542cf5ccb12a9`; merge base `1a85d4593929233c5ff2047602477afbc3902982`; no overlapping changed paths were found between main and GIS branch.
- No Firestore rules, staging workflow guards, production deployment, or security policy were changed.

## CI results on prior pre-lockfile head

The following earlier failures were caused only by the stale root lockfile and are now **RESOLVED at source** by the successful npm regeneration. Their historical run results remain failures; they are not retroactively relabelled as passing.

| Workflow | Historical run | Step | Exact error | File | Current classification |
|---|---:|---|---|---|---|
| Diagnose IRPA startup crash with source maps | [47263521353](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521353) | Install dependencies | `npm error code EUSAGE`; `npm ci` package.json/package-lock.json out of sync; missing jspdf@3.0.4, leaflet@1.9.4, proj4@2.23.0, shpjs@6.2.0 and transitives | `package-lock.json` | RESOLVED — lockfile regenerated |
| Meeting Cloudflare Migration Tests | [47263521547](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521547) | Build governance application | `npm error code EUSAGE`; same four missing GIS dependencies and transitives | `package-lock.json` | RESOLVED — lockfile regenerated |
| Signature Envelope Refresh and Delivery Regression | [47263521603](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521603) | Install application dependencies | `npm error code EUSAGE`; same four missing GIS dependencies and transitives | `package-lock.json` | RESOLVED — lockfile regenerated |
| Organisational Structure and Signature Matrix Validation | [47263521566](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521566) | Install application dependencies | `npm error code EUSAGE`; same four missing GIS dependencies and transitives | `package-lock.json` | RESOLVED — lockfile regenerated |
| Readability CI | [47263521355](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521355) | Clean dependency install | `npm error code EUSAGE`; same four missing GIS dependencies and transitives | `package-lock.json` | RESOLVED — lockfile regenerated |

## Remaining policy blocker

The earlier **IRPA Security Baseline Gate** failure [47263521432](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47263521432) reported:

`Protected changes must be split into one-portal PRs; multi-portal changes are blocked.`

The current policy script rejects the requested combination of shared `src/App.jsx` and `src/styles/gis-unit.css` with GIS-specific frontend source. It also classifies `docs/portal-protection/portal-register.json` as a protection file affecting all registered portals. The script's shared-file branch explicitly rejects shared-file changes combined with portal-specific source changes, and rejects unrelated policy owners. Therefore the requested single GIS frontend PR containing all three of those files plus GIS frontend source cannot pass the unchanged policy. No policy was weakened and no PR split was fabricated.

## PR #1077 changed-file classification (policy script)

| File | Policy classification |
|---|---|
| `.github/gis-lockfile-trigger.txt` | Not a protected portal path |
| `.github/workflows/gis-lockfile.yml` | Not a protected portal path |
| `docs/portal-protection/portal-register.json` | Protection file; all registered portals |
| `docs/reports/gis-ci-report.md` | Not a protected portal path |
| `drive-gateway/src/gisUnit.mjs` | GIS Unit Portal |
| `drive-gateway/src/index.js` | Not mapped by the policy script's `registry.shared` or portal `paths` (the register's `sharedDependencies` field is not evaluated by this script) |
| `package-lock.json` | Not a protected portal path |
| `package.json` | Not a protected portal path |
| `src/App.jsx` | Shared: Invitation, Grants Intelligence and Funding Opportunities, Signature, Board Members, Members and Employees, Communication and Media, Meeting |
| `src/pages/GISUnitPortal.jsx` | GIS Unit Portal |
| `src/styles/gis-unit.css` | Shared: Invitation, Grants Intelligence and Funding Opportunities, Signature, Board Members, Members and Employees, Communication and Media, Meeting |
| `tests/gis-unit-worker.test.mjs` | GIS Unit Portal |

## Queue and deployment

- Lockfile run [47265323395](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47265323395) completed successfully at 2026-12-04T04:23:42Z.
- The available GitHub connector exposes read operations and workflow reruns, but no cancel-workflow-run API action. No queued or in-progress run was cancelled.
- PR checks have not yet been observed on the post-merge head in this report.
- Staging deployment remains unavailable through the existing branch guards; those guards were not changed.
- Production remains blocked pending explicit user approval and all required checks green on the final head.
