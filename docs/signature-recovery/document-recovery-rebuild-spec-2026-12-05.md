# Document Recovery Rebuild — Inventory and Target Specification

- Date: 2026-12-05
- Baseline: `main` at `80fe05e564bffbb8b137cafc9e06cdfbe4089849`
- Branch: `rebuild/document-recovery-spec-20261205`
- Scope: inventory and design only; no runtime behaviour or production configuration changes.
- Isolation: this rebuild is independent of PR #926 and envelope `ENV-4b06e60941f8eb1d`. It does not modify PRs #917, #918, #926, or that envelope.
- Existing recovery implementation remains intact until the owner explicitly approves retirement after parity is demonstrated.

## 1. Existing capability inventory

Line numbers below refer to the baseline commit above.

| Capability | Existing implementation | Inputs and reads | Outputs and writes | Known failure modes / limits |
|---|---|---|---|---|
| Owner evidence assessment | `drive-gateway/src/signatureRecovery.mjs:85-196`; owner UI `src/pages/SignatureRecoveryOwnerPanel.jsx:24-47` | Authenticated user, envelope ID; envelope, document, audit events, signers, fields, source storage, finalisation record, `completion.archivePending` | Sanitised evidence report, stamp results, source/audit/archive diagnostics. Optional access telemetry is written to separate `recoveryAccessEvents`; envelope/signing evidence is not intentionally changed. | Storage read failures, absent or invalid source hash, missing/ambiguous stamp evidence, incomplete stage record. |
| Diagnose finalisation | `drive-gateway/src/finalisationDiagnostics.mjs:14-`; owner UI `src/pages/SignatureRecoveryOwnerPanel.jsx:55-59`; existing endpoint `POST /api/envelopes/{id}/diagnose-finalisation` | Owner identity and envelope ID; envelope, source PDF, fields, signers, audit head, archive targets, crypto key provider and distribution transport availability | Returns diagnostic steps and field checks. It builds an in-memory PDF and report. It calls `ctx.now()` for `report.generatedAt` and PDF `completedAt`. When a key provider exists, `buildEvidence` calls `createCryptographicEvidence`, which constructs and signs an evidence object in memory. It does **not** persist that object: `meta.create("cryptographicEvidence", ...)` at `cryptographicGate.mjs:406` is inside `sealAndPersist`, which the diagnostic does not call. It also does not append a cryptographic audit event. The archive permission probe is a read-only Drive capability lookup. | `FINALISATION_STAGE_NOT_RECORDED`; newly generated in-memory timestamps; cryptographic signing work may occur in memory; invalid or incomplete diagnostic response. No cryptographicEvidence/document write is performed by this code path. V2 must avoid the in-memory timestamp generation and key operation. |
| Preserved completed-copy retrieval | `drive-gateway/src/courtRecoveryCopy.mjs:18-58`; dispatch in `drive-gateway/src/signatureRecovery.mjs:500-514`; owner UI line 89 | Owner, envelope ID; `completion.archivePending.storageId`, recorded hash, completion hash, environment and stored PDF bytes | Returns stored PDF bytes only after environment and dual-hash checks; no envelope or archive write. | `PRESERVED_COPY_MISSING`, `PRESERVED_COPY_ENV_MISMATCH`, `PRESERVED_COPY_UNREADABLE`, `HASH_MISMATCH`. When `pending.createdAt` is absent, line 53 synthesizes `generatedAt` using `ctx.now()`; V2 must not reproduce that fallback timestamp. |
| archivePending handling | `drive-gateway/src/signatureRecovery.mjs:162-196`; `drive-gateway/src/courtRecoveryCopy.mjs:31-50` | Envelope completion metadata, pending storage ID, final hash, file name, creation metadata and environment; reads pending bytes to verify integrity | Assessment classification or verified byte retrieval; no repair of the original `archivePending` record. | Missing record/reference, invalid hash, missing object, read failure, mismatch or environment mismatch. |
| Retry finalisation | Owner UI `src/pages/SignatureRecoveryOwnerPanel.jsx:49-53`; existing normal endpoint `POST /api/envelopes/{id}/retry-completion` | Owner, envelope ID, current envelope and normal completion prerequisites | Invokes the existing normal finalisation path; may write through normal finalisation/archive machinery. It is not read-only. | Completion can fail again at a recorded stage; must not bypass normal verification or set Completed directly. |
| archive-again | No distinct `archive-again` endpoint or separately named recovery capability was found in the baseline code search. | Not established. | Not established. | Do not infer or fabricate a current capability. Phase 3 must map any archive retry hidden inside normal finalisation before claiming parity. |
| Emergency retrieval (#926 lineage) | `drive-gateway/src/signatureRecovery.mjs:278-389` (builder); route dispatch `450-543`; owner UI `src/pages/SignatureRecoveryOwnerPanel.jsx:92` | Owner, envelope ID; source PDF, existing stamp evidence, audit chain, source hash, certificate evidence and environment | Builds and returns a clearly non-authoritative emergency PDF; output hash is returned for client verification. It does not make the envelope Completed or archive the output. | Source/audit/hash/certificate verification failures; incomplete evidence; storage read failures. |
| Gateway access and failure mapping | `drive-gateway/src/signatureRecovery.mjs:450-543`; `drive-gateway/src/esignPathPolicy.mjs` recovery route policy | HTTP method/path, authenticated identity, envelope and request context | Owner-scoped queue/evidence/copy/retrieval responses; controlled HTTP errors. | Non-owner 403; missing record 404; ineligible state 409; historical thread reported `RECOVERY_REQUEST_FAILED` / HTTP 500 for a recovery GET. That 500 is historical context, not a reproduced failure in this inventory. |

### Inventory interpretation

- The baseline has separate evidence assessment, diagnosis, preserved-copy retrieval and emergency-copy construction paths; it is not one unified service.
- The owner panel invokes diagnosis with POST, while evidence and PDF retrieval are separate requests.
- Source review found two existing timestamp-generation paths: finalisation diagnosis (`finalisationDiagnostics.mjs:36,44`) and preserved-copy response fallback (`courtRecoveryCopy.mjs:53`). The diagnostic's `createCryptographicEvidence` call is in-memory only; the persistence call at `cryptographicGate.mjs:406` is inside `sealAndPersist` and is not reached by diagnosis. V2 must remove the generated timestamps and must not perform even the in-memory cryptographic signing work; the old path remains live and unchanged.
- The preserved-copy path reads an existing pending artifact; it must not create another Drive object.
- The existing emergency-retrieval lineage is retained as a parity target, not authorised to operate on production data.
- Existing code is not deleted, renamed, disabled or rewritten as part of this design PR.

## 2. Target architecture

### 2.1 One Gateway service, compatibility dispatch

Introduce a new Gateway-only module, provisionally `drive-gateway/src/documentRecoveryServiceV2.mjs`, with a single orchestration entry point and explicit stage handlers. Existing public owner actions and endpoint purposes remain stable. Existing routes select the new service only when the server-side feature flag is explicitly enabled; otherwise they continue through the existing implementation without behavioural change.

Feature flag: `IRPA_DOCUMENT_RECOVERY_V2`. It is OFF when absent, empty, malformed or any value other than the exact enable value `true`. It is read only by the Gateway. There is no frontend flag, credential, admin token, secret, or client-side authority decision. The flag is not enabled in any deployed environment by this work.

### 2.2 Server-side authorization and environment fence

- Authenticate every request at the Gateway.
- Resolve the envelope from the authoritative metadata source and compare its owner UID to the authenticated UID on every request. This new service is owner-only; an administrator role does not bypass the owner check.
- Signed-out requests return 401; authenticated non-owners return 403; absent records return 404.
- Require both the Gateway runtime and the envelope's authoritative data-environment marker to resolve to `TRIAL`. Reject ACTUAL/PRODUCTION, TEST, missing, conflicting or unrecognised environment values before reading or writing recovery artifacts.
- Do not accept an environment supplied only by the browser or request body.
- No production run, production data access, production deploy, or feature-flag enablement is included in this work.

### 2.3 Explicit stages and durable attempt log

The service uses a fixed, versioned stage order. Each attempt persists its stage log in a dedicated operational collection (for example `documentRecoveryAttempts`), never in the envelope, signer records, signing events, stamp records, certificate records or authoritative archive metadata.

Initial stages:

1. `AUTHORIZE` — authenticate and verify exact owner.
2. `ENVIRONMENT` — prove runtime and envelope are TRIAL.
3. `LOAD_ENVELOPE` — load the existing envelope and read-only evidence.
4. `VERIFY_AUDIT` — verify the existing audit chain without appending to it.
5. `VERIFY_SOURCE` — read source bytes and compare all applicable recorded SHA-256 values.
6. `VERIFY_STAMPS` — classify existing stamp evidence without changing it.
7. `VERIFY_FINALISATION` — inspect recorded finalisation stages; report missing stage records explicitly.
8. `LOOKUP_ARCHIVE` — deterministically locate an existing preserved destination and pending record; never create a second object merely because a request was repeated.
9. `READ_OR_BUILD_COPY` — return the verified preserved bytes or build the existing non-authoritative emergency output according to the requested owner action.
10. `VERIFY_OUTPUT` — hash the complete output and compare it to the expected hash before returning it.
11. `COMPLETE` — persist the final attempt result and verify the attempt record read-back.

Every stage has exactly one status: `PASS`, `FAIL`, or `NOT_CHECKED`, plus a stable stage code and the exact error string when it fails. V2 diagnosis must use only existing recorded timestamps if an in-memory PDF dry-run requires a completion-time field; if no suitable recorded timestamp exists, report `RECORDED_TIMESTAMP_MISSING` and do not synthesize one. It must not call the existing `createCryptographicEvidence` write path. Stages not reached after a failure are `NOT_CHECKED`. The attempt log is append/replace-controlled operational metadata, isolated from signing evidence.

No new timestamps are generated by recovery. Stage ordering is represented by a monotonically increasing sequence number within the attempt; existing source timestamps are reported as read, never rewritten. Attempt identity is derived from a caller-supplied idempotency key and a server-verified tuple; the server must not silently invent a time-based identity.

### 2.4 Write and hash contract

- Recovery does not mutate signatures, signature images/values, stamps, signer identities, signer status, signing sessions/tokens, the signing audit chain, finalisation records, certificates, the original envelope, or the original document.
- Recovery does not set envelope status to Completed and does not create signing/finalisation timestamps.
- Every permitted write is limited to a separate operational attempt record or a clearly segregated non-authoritative recovery-output destination in TRIAL.
- Before every permitted write, compute and retain the SHA-256 of the exact bytes/value being written. After the write, read the same object back and recompute SHA-256. A mismatch fails the stage and prevents the output from being reported as verified.
- Never overwrite an existing destination. Deterministic destination lookup uses the stable envelope identity, operation kind, verified source hash and output hash. If an exact matching object already exists, verify and reuse it; if the destination exists with different bytes, fail closed with a collision error.
- The service must not create or alter the authoritative `completion.archivePending` record. It may read it and report its absence or inconsistency.

### 2.5 Deterministic lookup and idempotency

- Define a canonical recovery key from envelope ID, owner UID, operation kind, source SHA-256 and caller idempotency key. Validate all fields server-side.
- Resolve an existing attempt by the canonical key before beginning work. A repeated request with the same key returns the recorded result after verifying the referenced bytes again; it does not duplicate a Drive file or append a second logical attempt.
- Resolve the archive destination by deterministic metadata and content identity, not by fuzzy filename search or "latest file" selection.
- A double-click or concurrent duplicate request must converge on one attempt and one output. Use conditional create/claim semantics supported by the metadata adapter; if atomic claim is unavailable, fail closed rather than run two writers.
- Partial writes are not silently accepted. The next run inspects the persisted attempt, verifies every existing object, records the exact failed stage and either safely resumes from a verified boundary or stops for owner review.

### 2.6 Output labels and owner-facing compatibility

- Preserve the existing owner-facing actions and their purpose: assess evidence, diagnose finalisation, retrieve a preserved completed copy, and request emergency retrieval. The retry action remains the normal finalisation operation and is not redefined as a read-only recovery operation.
- Keep archive retry behaviour disabled until Phase 1 source mapping proves whether it exists as a separate action or as a normal-finalisation substage.
- Never label an output `recovered`, `sealed`, or `final` unless that exact status is proven at generation time by the authoritative normal workflow.
- Emergency output must remain explicitly non-authoritative and not archived. It must not imply envelope completion.
- No signing URLs, tokens, admin credentials, or full signer addresses are exposed to the browser.

## 3. Phase 3 parity acceptance contract

Run identical deterministic fixtures through the old and new paths and compare the owner-visible response contract, output bytes/hash where applicable, status codes, error codes, and source classification. Differences must be documented; do not weaken the old contract to make the comparison pass.

Required fixtures:

1. Baseline owner assessment with complete evidence.
2. `FINALISATION_STAGE_NOT_RECORDED`.
3. Source and output hash mismatch.
4. Missing `completion.archivePending` record.
5. Non-owner request (403) and signed-out request (401).
6. Double-click / concurrent duplicate request; one logical attempt and no duplicate Drive object.
7. Partial write followed by retry; exact persisted error and safe resume/fail-closed behaviour.
8. Missing preserved bytes, invalid recorded hash, unreadable bytes and environment mismatch.
9. Audit-chain mismatch and missing source hash.
10. Emergency retrieval with verified and unverified certificate text extraction.

Test requirements:

- Run the Gateway's existing Node test suites.
- Run tests inside the Cloudflare Workers runtime (workerd/Wrangler), including PDF generation and hash verification. Node-only success is insufficient; browser/DOM globals such as `DOMMatrix` must not be assumed in the Workers runtime.
- Assert complete before/after equality for the envelope, signers, stamps, audit events, tokens, hashes, finalisation record and authoritative archive metadata.
- Assert every stage has PASS/FAIL/NOT_CHECKED and exact error content; assert stage logs are separate from signing audit records.
- Assert feature flag defaults OFF and old behaviour is selected when absent or invalid.
- Assert no production binding, secret, environment or data is accessed by tests.
- Maximum two fix-and-test cycles per phase. After the second failed cycle, stop and report the exact failing command, test, assertion and error; do not continue to another phase.

## 4. Phase boundaries and owner gates

- Phase 1 inventory and Phase 2 specification are recorded in this document.
- Phase 3 is a separate implementation PR. It may implement only the V2 service, its server-side OFF-by-default dispatch, and parity/runtime tests needed to prove the Phase 1 contract.
- Stop at PR green. Do not merge, deploy, enable the feature flag, run production requests, or delete the old recovery implementation.
- Phase 4 is explicitly not included in Phase 3. After the owner accepts Phase 3, each advanced feature requires its own PR and its own independent feature flag: (a) evidence pack, (b) owner dashboard, (c) CompletionFailed pre-flight diagnosis, (d) stage alerts, and (e) read-only PDF hash verification.
- Existing recovery code may be retired only after the owner separately approves removal and parity evidence demonstrates that every accepted capability is preserved.

## 5. Out of scope / hard prohibitions

No work on PRs #917, #918 or #926; no access to or mutation of envelope `ENV-4b06e60941f8eb1d`; no production operations; no feature enablement; no signature, stamp, signer, audit-chain, token, certificate, authoritative archive, original document, Firestore rules, secrets or credentials changes; no removal of existing recovery code; no Phase 4 feature implementation.
