# J7 — Historic Drive reference recovery manifest

**Prepared:** 2026-12-29  
**Purpose:** Preserve the twelve system-generated IRPA document UIDs for the Internal Oversight recovery diagnostic.  
**Mode:** Evidence-only; no production or Drive writes.

## Available system-generated document UIDs

The following twelve identifiers are the existing IRPA-DBGS document UIDs. They are system-generated identifiers and are the authoritative keys for resolving the corresponding records in IRPA's own document register and Gateway/archive metadata. They are not missing user-supplied references and must not be recreated, replaced, or manually re-entered.

1. `IRPA-2596C4CCD1844C3AA6EEEF20`
2. `IRPA-267D076237FC42869798EDD8`
3. `IRPA-34544F3D49B84B65A2CA78BB`
4. `IRPA-59AAC89D8A4247E6A6451858`
5. `IRPA-6CCC463410304BF7BE55A1BF`
6. `IRPA-B196CA9707BD45C094DBA9F2`
7. `IRPA-B2AB4882A05C4A70BC10C377`
8. `IRPA-B5912F06B0B14ED8A76ED2E7`
9. `IRPA-BA9C775BE572425AB2D64ABC`
10. `IRPA-BD5C9E1D409144949112BC39`
11. `IRPA-C0C72A97013D40BFAF7B8C49`
12. `IRPA-F47E79806F724B24BC10A8B3`

## Diagnostic interpretation

- The prior read-only diagnostic reported HTTP 404 when attempting Drive metadata/download lookup for these twelve UIDs.
- A Drive 404 is evidence that the attempted Drive target could not be resolved by that lookup. It is **not** evidence that the system-generated UID source is missing, nor does it invalidate the UID.
- The previous diagnostic did not surface the matching internal document-register rows or their linked Drive file IDs/owner UIDs. That is a record-resolution gap to investigate through IRPA-DBGS's own document register and controlled Gateway/archive metadata—not a reason to ask for or invent another UID source.
- Repository source confirms the controlled-document flow obtains a system reference through the authenticated Gateway `/api/documents/next-reference` endpoint, allocates a distinct Firestore document record ID, and registers the document record through the controlled Gateway. The system reference and Firestore record ID are distinct identifiers; preserve and resolve the UID supplied in this recovery set exactly as stored.
- The separate archive diagnostic issue #633 classifies missing references, trashed/404 files, metadata identity mismatches, content/hash failures, and PDF validation failures separately.
- The twelve UIDs are the allowlisted recovery set. The nineteen previously passing records identified by the diagnostic remain outside any write set.
- No document migration, metadata rewrite, Drive upload, file deletion, Firestore mutation, or production access test is performed by this manifest.

## Recovery procedure and acceptance requirements

For each supplied UID, first resolve the exact corresponding record from the system's authoritative document register and Gateway/archive metadata. Retrieve the stored Drive file ID, owner identity, archive metadata, and recorded integrity values from those linked system records; do not infer them from the UID string or a Drive URL. Then verify the Drive metadata and content hash, classify the outcome (available, missing, trashed, identity mismatch, content/hash failure, or other validation failure), and preserve evidence. Only records whose original source and integrity are verified may be considered for a separately controlled recovery. Do not change the UID, synthesize a replacement document, or broaden the write set.

## Related work

- [J7 Internal Oversight implementation PR #944](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/944)
- [Controlled-document integrity diagnostic issue #633](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/issues/633)
