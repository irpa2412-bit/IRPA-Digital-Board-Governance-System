# Document Recovery V2 implementation notes

## Feature flag and scope

- Server-side flag: `IRPA_DOCUMENT_RECOVERY_V2`.
- V2 is selected only when the Gateway environment value is exactly `true`; absent, malformed, empty, or any other value selects the existing implementation.
- No flag value is added to production or staging configuration by this PR. It remains OFF by default.
- V2 owner checks compare the authenticated UID with the envelope owner UID fields; administrator status alone is not sufficient.
- V2 requires both Gateway runtime and envelope data environment to resolve to TRIAL, including linked source-draft verification.
- The V2 stage log is persisted only in the new `documentRecoveryLogs` collection. It never writes to the envelope, signer, stamp, audit, cryptographic evidence, certificate, or archive records.
- Diagnostic timestamps are read from existing records. Missing timestamps are returned as `NOT RECORDED`; no current timestamp is generated.
- The preserved-copy helper no longer substitutes `ctx.now()` when `archivePending.createdAt` is missing.

## Read-path parity

V2 dispatches evidence assessment through the existing assessment logic with access-event recording disabled, then writes a separate recovery stage log. Preserved-copy retrieval reads the existing `archivePending.storageId`, checks environment and both recorded SHA-256 values, and returns the same bytes/hash/name. The stage log is the only permitted write.

The finalisation diagnostic builds a PDF in memory only. It does not call `createCryptographicEvidence`, `sealAndPersist`, audit appenders, archive probes, storage writes, or email transports. Certificate, archive and distribution checks are explicitly `NOT_CHECKED`, not simulated as successful.

## Archive-again — proposed new capability, not implemented

No separate archive-again endpoint was found in the baseline inventory. It is therefore not claimed as parity and is deliberately not implemented in this PR.

Proposed future owner action: `POST /api/recovery/envelopes/{id}/archive-again`, separately feature-flagged and owner-only, TRIAL-only. It may archive only an already verified output whose bytes match a recorded SHA-256; it must not rerun signing, regenerate the PDF, alter the envelope, or rewrite `archivePending`.

Idempotent destination rules for a future PR:

1. Compute the SHA-256 of the exact source bytes before any write and require equality with the approved recorded hash.
2. Derive a canonical destination key from envelope ID, operation version, environment and source SHA-256; never use a timestamp, random suffix, fuzzy filename search or "latest" selection.
3. Look up that exact destination before writing. If it exists, read it back and reuse it only when its SHA-256 exactly matches.
4. If the deterministic destination exists with different bytes or metadata identity, fail closed with a destination-collision error; never overwrite it.
5. If absent, create it conditionally once, then read it back and verify SHA-256 after the write.
6. Persist only the attempt/result in `documentRecoveryLogs`; never update the envelope, `archivePending`, signers, stamps, audit chain or cryptographic evidence.
7. Concurrent or repeated requests with the same canonical key must converge on one destination; if the storage adapter cannot provide conditional create/claim semantics, stop without writing.

Archive-again requires its own PR, tests for double-click/concurrency/partial write/hash mismatch/collision, and explicit owner approval after Phase 3 acceptance.
