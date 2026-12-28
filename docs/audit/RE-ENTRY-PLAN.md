# IRPA-DBGS re-entry plan

No feature is authorized to re-enter, be restored, be migrated, or have code written under this document. Each feature requires a separate written owner approval of its complete plan before implementation.

## Global release rules

- Baseline reference: `26cc7ff4a9b8cb5aa6ba7c3067cd0e0762fc90a2`.
- Archived forensic reference: `868fdbe4df351d0122f8188aa012f7dffc96f107`.
- Do not cherry-pick or restore archived code merely because it is present in the archive.
- No data deletion. No Firestore rules deployment without separate explicit approval.
- One feature per PR/re-entry step. Every earlier feature's full contract suite must be green before the next feature is started.
- Every feature requires a kill switch defaulting to the safe state, versioned shared contracts, a recorded Worker version ID and web commit rollback point, and a verified rollback procedure.
- Every feature plan must state: exact scope/files/routes; collections and Storage namespaces read/written; historical schema compatibility; authorization model; contract tests; feature flag; deployment order; smoke tests; rollback target; and data-retention implications.
- Cross-feature reads/writes must be through versioned contracts. Feature modules may not import another feature's internals.
- A feature is not complete until the full protected-feature suite (including untouched features) passes on the final PR head and post-deploy smoke tests pass.

## Ordered candidate sequence

The sequence is a planning proposal only; it is not permission to implement. The owner may reorder or reject it.

| Order | Feature | Plan required before code | Data scope to declare | Minimum contract tests | Kill switch / rollback |
|---:|---|---|---|---|---|
| 0 | Shared contracts and compatibility harness | Define contract versioning, schema readers, import boundaries, route registry and gate policy without changing production behavior. | Read-only schema inventory only; no writes. | Contract compatibility tests against both baseline and archive fixtures; import-boundary negative tests; full current suite. | Global migration gate remains off; rollback to exact baseline commit. |
| 1 | Documents / lifecycle | Define document identity, ownership, file reference, hash/page-count and storage adapters. | Existing `documents` and related lifecycle collections; list all before approval. | Read old/new document fixtures; missing-file references; hash/page count; owner access; no mutation. | Documents flag; previous Worker version + web commit. |
| 2 | Signature Recovery / Retrieval Vault | Define compatibility adapters before any new signing route. | All existing envelopes, signers, tokens, completed copies, recovery/vault and audit collections; read-only first. | Every legacy record decodes; owner isolation; admin authorization; GET leaves all records unchanged. | Recovery flag; previous Worker version + web commit. |
| 3 | PDF email-link signing | Define clean isolated module and owner-specified signer lifecycle. | New records only after approval; read historical records via compatibility adapter. | Full E2E, registered/unregistered signers, signer order, reusable link, resend, reviewer preview, revoke, submit, placed fields, server signing time, rotation, archive, audit-chain integrity, negative auth/file-type tests. | PDF-signing flag; previous Worker version + web commit. |
| 4 | Electronic stamp | Define neutral shared DOCX validation package and isolated stamp routes. | Existing stamp assets and metadata; preserve PDF/DOCX support. | PDF and DOCX stamp upload/placement/render/preview/read-back; no signing regression. | Stamp flag; previous Worker version + web commit. |
| 5 | Meetings | Define meeting contracts independent of signing internals. | All meeting collections and linked documents/attendance; no deletion. | Real/trial isolation; quorum; attendance; minutes; document access; no-delete; full suite. | Meetings flag; previous Worker version + web commit. |
| 6 | Approval / resolutions / voting | Define approval/decision contracts and authorization boundary. | Existing approval, resolution, vote and decision collections. | Role/authority tests, vote integrity, decision linkage, no self-approval escalation. | Approval flag; previous Worker version + web commit. |
| 7 | Members / Employees / Invitations / Board | Define identity and access contracts. | Members, employees, invitation and role/authority records. | Auth/member reconciliation, invite token lifecycle, role self-assignment denied, stable UID invariants. | Identity-feature flags; previous Worker version + web commit. |
| 8 | Finance / Procurement / Administrative Profiles | Define least-privilege sensitive data access. | Payroll, bank, procurement and personnel records; read-only audit first. | Unauthorized read/write denied; no sensitive fields in broad portal responses; audit evidence. | Separate flags; previous Worker version + web commit. |
| 9 | GIS | Define GIS record and geospatial file contracts. | GIS collections, uploaded KML/KMZ/GeoJSON/GPX assets. | Import validation, ownership, route auth, geometry invariants. | GIS flag; previous Worker version + web commit. |
| 10 | Communication / Media | Define media ownership and provider integration contracts. | Communication/media metadata and external provider credentials by secret name only. | Role access, provider-token isolation, publish/archive lifecycle. | Communications flag; previous Worker version + web commit. |
| 11 | Grants Intelligence | Define crawler/portal boundary and provenance. | Separate crawler D1 data and grant pipeline records. | No writes into finance/donor records; provenance and crawler isolation. | Grants flag; previous Worker version + web commit. |
| 12 | Release Readiness / Dashboard / Research / PCU / Policies | Define operational read-only contracts and navigation registry. | Declare each portal's own collections; diagnostics must remain read-only. | Navigation, role visibility, diagnostics no-mutation, full regression suite. | Per-feature flags; previous Worker version + web commit. |

## Approval record

For each row, the owner must approve a separate plan in writing before source changes begin. This document records no such approval and does not authorize implementation.
