# Document Recovery V2 — Target Design and Phase 1 Inventory

**Status:** Phase 2 design proposal; not an implementation or deployment approval  
**Baseline:** `main` at the start of this work  
**Feature flag:** `IRPA_DOCUMENT_RECOVERY_V2_ENABLED`; absent, empty, or any value other than the exact string `true` means OFF  
**Data boundary:** TRIAL fixtures and TRIAL records only  
**Compatibility boundary:** Existing recovery implementation remains live and untouched until owner-approved parity

## 1. Phase 1 inventory (source locations)

| Capability | Existing implementation | Inputs and outputs | State read / state written | Known failures and limits |
|---|---|---|---|---|
| Owner evidence assessment | `drive-gateway/src/signatureRecovery.mjs:85-200`; UI `src/pages/SignatureRecoveryOwnerPanel.jsx:~105-145` | Authenticated user + envelope ID; returns chain, source hash, stamp, environment, finalisation and archive evidence | Reads `envelopes`, `signatureEnvelopes`, `documents`, storage, signer/field/event data and `completion.archivePending`; may append separate `recoveryAccessEvents` | Missing source/document/reference, unreadable source, missing/invalid hash, failed audit chain, missing/unverifiable stamps, inconsistent/missing stage records |
| Diagnose finalisation | `drive-gateway/src/finalisationDiagnostics.mjs:26-71`; dispatch `drive-gateway/src/router.mjs:4`; UI `src/pages/SignatureRecoveryOwnerPanel.jsx:55-63` | POST `/api/envelopes/{id}/diagnose-finalisation`; returns dry-run stage/field results | Reads envelope, source PDF, signer/field data and archive targets; builds PDF bytes in memory; calls `createCryptographicEvidence` when a key provider is configured, so the current diagnostic is NOT guaranteed write-free; uses `ctx.now()` for generatedAt/completedAt | `FINALISATION_STAGE_NOT_RECORDED`; diagnostic response invalid; stage-specific PDF/hash/archive/certificate errors; potential cryptographic-evidence writes and generated timestamps |
| Preserved completed-copy retrieval | `drive-gateway/src/courtRecoveryCopy.mjs:18-58`; route in `drive-gateway/src/signatureRecovery.mjs:499-530`; UI `src/pages/SignatureRecoveryOwnerPanel.jsx:88-90` | GET `/api/recovery/envelopes/{id}/completed-copy.pdf`; returns verified preserved PDF | Reads envelope, `completion.archivePending`, environment, storage ID, pending hash and envelope final hash; no intended record writes | `PRESERVED_COPY_MISSING`, `PRESERVED_COPY_ENV_MISMATCH`, `PRESERVED_COPY_UNREADABLE`, `HASH_MISMATCH`; falls back to emergency builder for classified preserved-copy failures |
| `archivePending` handling | Read/assessment: `drive-gateway/src/signatureRecovery.mjs:162-194`; retrieval validation: `drive-gateway/src/courtRecoveryCopy.mjs:31-50`; finalisation retry: `drive-gateway/src/signing.mjs:508-510` | Existing pending metadata contains storage ID, final hash, filename, creation metadata and environment; assessment reports integrity; retrieval serves only a double hash match | Reads envelope completion metadata and stored bytes; pending metadata is created/maintained by the existing finalisation/archive path, not by a dedicated recovery handler | Missing metadata/reference, invalid hash, environment mismatch, unreadable/mismatched bytes; exact partial-write/duplicate-destination behaviour is not yet proven |
| Retry finalisation | `drive-gateway/src/signing.mjs:508-510`; dispatch `drive-gateway/src/router.mjs:4`; UI `src/pages/SignatureRecoveryOwnerPanel.jsx:46-53` | POST `/api/envelopes/{id}/retry-completion` (also legacy `/retry`); returns completion/result | Reads envelope and signing/finalisation evidence; delegates to `finalizeEnvelope`; may write completion/archive state through the ordinary signing pipeline | Failures at PDF build, hash, archive, certificate or distribution; must not be reinterpreted as a successful completion |
| Archive-again | No distinct recovery endpoint or separately named archive-again function was found in the inspected Gateway sources. Current closest behaviour is retry-completion via `retryCompletion` → `finalizeEnvelope` (`signing.mjs:508-510`) | Same retry-completion input/output; archive is part of the normal finalisation workflow | Reads the existing envelope/completion and archive state; normal finalisation may write archive/completion state | Duplicate destination and partially completed archive writes are not demonstrated as safe/idempotent by the inspected recovery API. Phase 3 must make the new archive lookup deterministic |
| Emergency retrieval | `drive-gateway/src/signatureRecovery.mjs:353-445` (builder), `450-543` (router); UI `src/pages/SignatureRecoveryOwnerPanel.jsx:91-93` | POST `/api/recovery/envelopes/{id}/emergency-retrieval`; returns an explicitly non-authoritative PDF and stage/hash headers | Reads envelope, source document/PDF, audit chain, stamp fields/evidence, certificate and environment data; no intended writes to signing evidence | Owner/authentication failure, missing or mismatched source, failed audit/stamp checks, PDF/output hash failure, certificate-only verification failure |
| Owner controls and request handling | `src/pages/SignatureRecoveryOwnerPanel.jsx:46-100,144-145`; Gateway recovery router `drive-gateway/src/signatureRecovery.mjs:450-543`; standard route dispatch `drive-gateway/src/router.mjs:4` | Owner queue, evidence, diagnosis, retry, preserved copy, emergency copy and preview | Browser sends Firebase ID token; Gateway authenticates and loads envelope; current code includes admin/owner compatibility paths | Client-side disabled states are not authorization; current admin semantics are broader than V2's strict owner-only contract |

**Inventory qualification:** The source files above were fetched from the repository default branch and inspected directly. Router dispatch is compressed onto one source line in `router.mjs`. No standalone archive-again action was found. Important source-review finding: `diagnoseFinalisation` is not strictly read-only in all configurations: its `buildEvidence` helper calls `createCryptographicEvidence` when a crypto key provider exists, and it creates generated/completion timestamps in its in-memory diagnostic inputs. V2 must not call this function as-is; it needs a separate no-write diagnostic implementation. The thread-specific failures supplied for this rebuild are `FINALISATION_STAGE_NOT_RECORDED`, hash mismatch, missing `archivePending`, non-owner access, double-click/repeated submission and partial write. The latter two are required regression fixtures, not claims that the current implementation already handles them.

## 2. Non-negotiable invariants

1. V2 is a parallel implementation. Existing V1 routes and UI remain available while the V2 flag is OFF.
2. V2 must reject any envelope whose recorded data environment is not exactly TRIAL. It must not infer TRIAL from the Worker runtime or silently translate ACTUAL/PRODUCTION/TEST.
3. The Gateway authenticates the Firebase identity and loads the envelope before authorizing. Every V2 request requires exact owner UID equality against the envelope's established owner field(s). Admin status, email address, frontend state and caller-supplied owner IDs do not grant access.
4. Recovery must never create, update, delete or reorder signers, signature fields/stamps, signature values, signing sessions/tokens, signing events, audit-chain entries, certificate evidence or source documents.
5. V2 must not set envelope status to Completed. If a permitted owner retry invokes the existing authoritative completion pipeline, completion may only be reported when that pipeline itself confirms it; V2 may not synthesize or backfill completion evidence.
6. V2 creates no timestamps and does not update `updatedAt`, `completedAt`, `signedAt`, `createdAt` or any envelope timestamp. Attempt and stage ordering is represented by stable attempt keys and integer sequence numbers, not wall-clock fields.
7. Output labels must describe the actual generation/verification state. Never label an output "recovered", "sealed" or "final" unless that property is true at generation time. An unarchived copy must remain explicitly non-authoritative.
8. No admin credential, service credential, secret, Firebase token or privileged capability is embedded in frontend code.
9. No production reads/writes, deploys, environment changes, secret changes, Firestore-rule changes or live-envelope smoke tests are part of this work.

## 3. V2 service architecture

One Gateway-owned service module, proposed path `drive-gateway/src/documentRecoveryV2.mjs`, owns the V2 orchestration. Route adapters and the owner panel are thin callers. The service uses injected metadata, storage and archive adapters; it does not import browser APIs or privileged credentials.

### Feature-flag routing

- `IRPA_DOCUMENT_RECOVERY_V2_ENABLED` is OFF unless exactly `true`.
- When OFF, existing routes dispatch to V1 unchanged.
- When ON, only the explicitly mapped V2 recovery routes dispatch to the new service after Gateway authentication and owner authorization.
- V2's flag is independent of each Phase 4 feature flag. Phase 4 flags are not implemented in Phases 2–3.
- Tests assert absent/false flag dispatches V1 and true flag dispatches V2, without changing the production environment.

### Persisted attempts and stage log

Use a new isolated metadata collection, `documentRecoveryAttempts`, never the envelope or signing-evidence collections. A deterministic attempt key is derived from the envelope ID, operation name, and immutable input digest/idempotency key. A persisted attempt contains:
- attempt key and envelope ID;
- operation and TRIAL environment;
- idempotency key and immutable input digest;
- monotonically increasing sequence number;
- stage code, status (`PASS`, `FAIL`, `NOT_CHECKED`), exact safe error code/message;
- verified input/output SHA-256 values where applicable;
- terminal outcome and retryability.

No timestamps are stored. Stage records are appended/conditionally updated using compare-and-set/version semantics. A repeated request with the same idempotency key resumes or returns the same attempt; it must not create another archive object. Concurrent duplicate requests are serialized by an atomic claim/lease record that also has no timestamp; a bounded attempt token and compare-and-set version provide ownership. If the adapter cannot provide atomic compare-and-set, the operation fails closed rather than risking duplicate writes.

Every planned stage is present in the persisted log. A stage not reached is explicitly `NOT_CHECKED`; a thrown or returned error is `FAIL` with the exact safe error code and message. Never silently omit a stage.

### Explicit stage model

1. `AUTHORIZE_OWNER`
2. `VALIDATE_TRIAL`
3. `LOAD_ENVELOPE`
4. `VERIFY_AUDIT_CHAIN`
5. `VERIFY_SOURCE_HASH`
6. `VERIFY_STAMP_EVIDENCE`
7. `READ_ARCHIVE_PENDING`
8. `LOOKUP_ARCHIVE_DESTINATION`
9. `VERIFY_INPUT_BYTES`
10. `WRITE_ARCHIVE` (only for the permitted archive/retry operation)
11. `READ_BACK_ARCHIVE`
12. `VERIFY_OUTPUT_HASH`
13. `BUILD_EMERGENCY_COPY` (only when requested and only from verified immutable inputs)
14. `VERIFY_EMERGENCY_OUTPUT`
15. `RETURN_RESULT`

The exact stage subset is operation-specific. Non-applicable stages are `NOT_CHECKED`, not PASS. Stage failure stops dependent stages; all remaining stages are recorded `NOT_CHECKED`.

### Deterministic archive destination and write integrity

- Archive key: stable tuple `(environment=TRIAL, envelopeId, artifactKind, sourceSha256)`; never use a random filename or request-time timestamp as the deduplication key.
- Lookup by the full stable key before any write. If exactly one matching destination exists, read it and verify its bytes against the expected SHA-256; return it without creating another file.
- If no destination exists, verify source bytes SHA-256 immediately before write. Write with the stable key as the archive idempotency key / metadata property. Read the exact returned destination back and verify SHA-256 immediately after write.
- If lookup returns multiple matches, or read-back is unavailable, or any digest differs, fail closed and do not create another destination.
- A partial/ambiguous write is reconciled by looking up the same stable key and verifying the stored bytes. Never blindly repeat the write.
- Every metadata write to `documentRecoveryAttempts` also verifies the canonical payload digest before the write and reads the record back to verify its digest/version after the write. No recovery-attempt write is allowed to target envelope/signature/audit collections.
- The archive adapter must document whether its provider supports atomic idempotency and exact read-back. If not, archive write remains disabled; retrieval and diagnosis may still be tested.

## 4. Owner action parity contract

The new Gateway service must preserve the existing owner-facing intent and response semantics for:
- owner evidence assessment;
- finalisation diagnosis;
- retrieval of the preserved `completed-copy.pdf`;
- reporting and safe handling of `completion.archivePending`;
- explicit retry/finalisation request;
- archive reconciliation/retry (the new explicit equivalent of the currently coupled archive-again behaviour);
- emergency retrieval.

All actions are owner-only in V2 and server-checked. The UI may retain the existing labels and download affordances, but the V2 response must include a validated source indicator, SHA-256, operation outcome and per-stage log. The V2 retry is constrained to the existing authoritative finalisation service and may not mutate signer/stamp/audit evidence; if that invariant cannot be guaranteed by the existing finalisation path, the V2 retry action is disabled and returns a specific NOT_SUPPORTED stage rather than bypassing the invariant.

## 5. Parity and failure test contract

Run identical fixture inputs through V1 and V2 adapters and compare normalized owner-visible outputs (excluding V2-only stage-log metadata). Required cases:
- successful assessment and each retrieval source;
- `FINALISATION_STAGE_NOT_RECORDED`;
- source, preserved-copy and output hash mismatch;
- missing `archivePending` and missing storage object;
- non-owner and unauthenticated request;
- two concurrent/double-click requests with the same idempotency key;
- partial archive write with successful deterministic reconciliation;
- partial archive write with unreadable/ambiguous destination (must fail closed);
- repeated request after a successful write (must not duplicate the file);
- certificate-only emergency-copy failure and normal emergency-copy success;
- feature flag absent/OFF and ON;
- complete before/after snapshots proving no mutation to signers, fields/stamps, signatures, signing sessions/tokens, signing events, audit chain, certificate evidence, source document or envelope timestamps.

Tests must run in the actual Workers runtime (workerd/Wrangler test harness) as well as the Node unit suite. PDF-related Worker tests must include the runtime's actual PDF dependencies and DOMMatrix capability; Node-only success is insufficient.

## 6. Phase gates and change control

- **Phase 1:** inventory only; complete.
- **Phase 2:** this design document in its own PR. No implementation, no deletion, no deployment.
- **Phase 3:** separate new branch and PR implementing V2, tests and feature-flag-off routing. Run Node and Workers-runtime suites. Maximum two fix-and-test cycles; if still failing, stop and report the exact error.
- **Acceptance:** stop at PR green. Do not merge, enable the flag, deploy, run production operations, or remove V1 until the owner explicitly accepts parity and authorizes the next action.
- **Phase 4:** not part of this work. Each advanced feature requires a separate owner-approved PR and its own OFF-by-default feature flag after Phase 3 acceptance.
