# Document Recovery V2 — Archive-again design (approval required)

**Status:** Design only. Not implemented. No archive-again storage adapter is enabled by this document.
**Parent specification:** [PR #1091 — authoritative V2 target design](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1091)
**Implementation review:** [PR #1092](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1092)
**Environment:** TRIAL only. Independent OFF-by-default feature flag required.
**Approval gate:** Do not implement until the owner explicitly approves this design.

## Purpose and boundary

Archive-again may copy an already-preserved PDF to its deterministic archive destination. It must not rebuild or re-sign a PDF, rerun finalisation, alter signers, signatures, stamps, audit-chain entries, cryptographic evidence, source documents, or `completion.archivePending`. It must not label the object final, sealed, or recovered.

Proposed owner action: `POST /api/recovery/envelopes/{envelopeId}/archive-again`. Server-side authentication and exact envelope-owner UID authorization are mandatory. Reject non-TRIAL runtime or envelope data.

## Required stage sequence

1. **AUTHORIZE_OWNER** — authenticate the caller and verify exact owner UID on the server.
2. **VALIDATE_TRIAL** — verify both runtime and envelope data are TRIAL.
3. **READ_PRESERVED_REFERENCE** — read the existing `completion.archivePending` reference and recorded SHA-256; fail if absent or malformed.
4. **READ_PRESERVED_BYTES** — retrieve the exact referenced bytes without changing the reference or source.
5. **VERIFY_PRESERVED_BYTES** — calculate SHA-256 before any archive write. Require equality with the preserved record hash and the envelope's recorded completion hash. Any mismatch fails before lookup/write.
6. **LOOKUP_DESTINATION** — derive the deterministic key from the exact tuple `(envelopeId, sha256)`, and look up that destination. No timestamp, random suffix, fuzzy filename, or "latest" query is allowed.
7. **VERIFY_EXISTING_DESTINATION** — if the destination exists, read its bytes and calculate SHA-256. If the hash matches, reuse it. If it differs, record a destination/hash mismatch and fail closed. Never overwrite an existing destination.
8. **WRITE_ONCE_IF_ABSENT** — only when lookup proves the destination absent, issue one conditional write using the deterministic key as the idempotency key. Do not blindly repeat a write after timeout or ambiguous response.
9. **RE-READ_DESTINATION** — read the exact destination returned by the write (or found by reconciliation).
10. **VERIFY_ARCHIVED_BYTES** — calculate SHA-256 after the write and require equality with the preserved source hash.
11. **MARK_ARCHIVE_OPERATION_COMPLETE** — only after successful read-back verification, update the recovery-owned attempt/result state to `ARCHIVED`. Do not update the envelope, `archivePending`, completion status, signatures, stamps, signers, audit chain, or cryptographic evidence.

Every stage must be persisted as `PASS`, `FAIL`, or `NOT_CHECKED`, with its exact safe error. Stages after a failure are `NOT_CHECKED`. The attempt log contains no generated timestamps.

## Deterministic destination and concurrency

Canonical destination identity is exactly envelope ID plus verified SHA-256. The archive adapter must support lookup by this identity and conditional create/claim semantics. Concurrent requests with the same identity must converge on one destination. If the provider cannot guarantee a conditional single create, fail closed before writing.

For an interrupted or ambiguous write, the next request must first look up the same deterministic destination:
- if found, read and hash it; matching bytes permit reconciliation without another write;
- if found with different bytes, fail without overwrite;
- if absent, only then may a new single write be attempted;
- never create a second destination by changing the key or filename.

## Required tests before implementation acceptance

- **Double-click/concurrent request:** two requests for the same envelope ID and hash converge on one destination and one physical write.
- **Retry after partial write/ambiguous response:** retry performs deterministic lookup, verifies any existing object, and does not duplicate the file.
- **Hash mismatch:** source mismatch fails before write; existing-destination mismatch fails without overwrite; read-back mismatch never marks the operation archived.
- **Existing matching destination:** verified reuse, zero new writes.
- **Missing destination:** exactly one conditional write, re-read and post-write verification before attempt state becomes `ARCHIVED`.
- **Non-owner and non-TRIAL:** denied before archive lookup/write.
- **Immutability:** before/after snapshots prove envelope, `archivePending`, signers, signatures, stamps, audit chain, cryptographic evidence and source document remain unchanged.

## Release controls

This document adds no endpoint implementation, storage adapter, UI, feature-flag configuration, or archive write. A future implementation must be a separate PR, behind its own OFF-by-default flag, with TRIAL-only tests. It requires explicit owner approval of this design before code is written. Phase 4 remains not started.
