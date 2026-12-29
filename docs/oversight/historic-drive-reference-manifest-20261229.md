# J7 — Historic Drive reference recovery manifest

**Prepared:** 2026-12-29  
**Purpose:** Preserve the available historic document references for the Internal Oversight recovery diagnostic.  
**Mode:** Evidence-only; no production or Drive writes.

## Available document references

The prior J7 diagnostic identified the following twelve IRPA document UIDs:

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

## Verified diagnostic boundary

- The prior read-only diagnostic reported HTTP 404 for the Drive metadata/download lookup for all twelve references.
- The available reference set contains the IRPA document UIDs above. It does **not** contain the corresponding Drive file IDs, verified owner UIDs, or restored Drive URLs.
- Repository code search for these exact document UIDs returned no matches. No Drive file ID or URL is inferred or fabricated in this manifest.
- The separate archive diagnostic issue #633 classifies missing references, trashed/404 files, metadata identity mismatches, content/hash failures, and PDF validation failures separately.
- The twelve references are an allowlisted recovery set only. The nineteen previously passing records identified by the diagnostic remain outside any write set.
- No document migration, metadata rewrite, Drive upload, file deletion, Firestore mutation, or production access test is performed by this manifest.

## Recovery acceptance requirements

For each UID, the recovery process must resolve its exact Drive file ID and owner identity from a trusted source, verify the Drive metadata and content hash, classify the result, and record evidence. Only verified recoverable records may be considered for a separately controlled recovery. Missing, trashed, identity-mismatched, or content-invalid sources remain unresolved; do not replace them with guessed links or synthetic documents.

## Related work

- [J7 Internal Oversight implementation PR #944](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/944)
- [Controlled-document integrity diagnostic issue #633](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/issues/633)
