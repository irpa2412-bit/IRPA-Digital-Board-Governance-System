# IRPA-DBGS data recovery and retention list

Audit date: 2026-12-10.
Mode: READ-ONLY. No records, Storage objects, Auth users, rules or secrets were changed.

## Verified findings

| Category | Verified count | Record IDs | Status |
|---|---:|---|---|
| Duplicate file SHA-256 | Not measured | Not available | Pending read-only Storage + metadata inventory |
| Orphan records (metadata without file) | Not measured | Not available | Pending |
| Orphan files (file without metadata) | Not measured | Not available | Pending |
| Unreadable `firestore-emergency://` references | Not measured | Not available | Pending |
| `MISSING_FILE_REFERENCE` | Not measured | Not available | Pending |
| TRIAL / ACTUAL cross-contamination | Not measured | Not available | Pending |
| Envelope state inconsistencies | Not measured | Not available | Pending |
| Completed envelope missing final hash | Not measured | Not available | Pending |
| Voided/revoked lifecycle anomalies | Not measured | Not available | Pending |
| Token lifecycle anomalies | Not measured | Not available | Pending |
| Members without Firebase Auth account | Not measured | Not available | Pending |
| Missing SHA-256 / page counts | Not measured | Not available | Pending |
| Records written by removed/absent code | Not measured | Not available | Pending |

No production collection was queried during this audit. Therefore “not measured” must not be interpreted as zero or clean.

## Required bounded read-only collection sequence

The production diagnostic must make one request per collection, sequentially—not a fan-out request and not a multi-collection batch that risks Firestore/Worker subrequest limits. For each collection, record only:
- collection name and request timestamp;
- total documents and pagination completeness;
- record IDs and schema/version classification where required;
- lifecycle state counts;
- Storage object path existence and size metadata;
- SHA-256 duplicate groups (hash + record IDs, never file contents);
- unreadable reference codes and record IDs;
- whether the read completed without mutation.

A request must be bounded and paginated. If any page fails, mark that collection incomplete and do not extrapolate a total. Never write a diagnostic marker into production data.

## Retention / cleanup policy

- No deletion is authorized by this audit.
- No real meeting record may be deleted.
- Other records may be considered for cleanup only with explicit Executive Director authorization and a separately documented retention basis.
- Preserve signed PDFs, completed copies, envelopes, signer evidence, token audit trails, certificates, hashes, recovery/vault records and meeting-linked evidence.
- Any orphan or duplicate is an investigation candidate, not an automatic deletion candidate.
- A record referencing a missing file must be retained until its source and recovery path are established.
- No data repair, re-linking, deduplication, migration or status normalization may occur under this read-only authorization.

## Status

This file is a pending-work register, not a completed data audit. A production Worker diagnostic interface and authorized read-only access are required to fill in counts and IDs.
