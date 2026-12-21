# Gateway identity lookup capacity recovery — Change Record

- **Change ID:** IRPA-GW-IDENTITY-CAPACITY-2026-12-22-01
- **Owner approval:** Explicit owner instruction in the ChatGPT conversation on 2026-12-22: resolve the Signature Portal controlled-document upload/retrieval identity-capacity error.
- **Affected service:** Drive Gateway shared identity-profile lookup used by authenticated controlled-document upload and download.
- **Production baseline:** `5088521ecfc3ed9b1b98086d639394195bf744f5` (PR #1496 rollback; verified production Gateway build).
- **Repair window:** 2026-12-22 13:00 UTC through 2026-12-25 13:00 UTC (72 hours).
- **Changed runtime file:** `drive-gateway/src/identityResolver.mjs`.
- **Regression file:** `drive-gateway/tests/identity-resolver.test.mjs`.

## Defect and bounded repair

The authenticated Gateway currently performs identity-profile reads through Firestore and classifies quota/RESOURCE_EXHAUSTED responses as temporary capacity failures. A transient capacity response aborts identity resolution immediately, causing authenticated upload and controlled-document retrieval to return HTTP 503 even when a short retry could succeed.

The repair retries the existing read-only identity-profile lookup at most twice after the initial attempt, with bounded 100 ms and 250 ms delays, and only when the existing Firestore-capacity classifier identifies a quota/capacity failure. All other failures are returned immediately. Exhaustion remains fail-closed.

## Immutable security and data boundaries

- Do not change Firebase authentication, UID/email binding, profile sources, activation criteria, role/authority decisions, document authorization, token/session behavior, or access-control semantics.
- Do not cache an activation or authorization decision. Existing raw-profile cache behavior and 15-second TTL remain unchanged.
- Do not create, infer, or grant an identity when profile reads fail or return no active profile.
- Do not modify Firestore rules, production documents, Drive files, envelopes, signer assignments, signatures, tokens, audit trails, archive records, stamps, PDF/hash/certificate logic, SMTP, secrets, Worker bindings, or deployment configuration.
- No document, signature, envelope, signer assignment, or audit record is to be mutated by this repair.

## Required verification

1. A transient RESOURCE_EXHAUSTED response followed by a successful profile read resolves the existing identity.
2. Persistent capacity failure stops after three total attempts and is not cached.
3. Non-capacity failures are not retried.
4. A successfully retrieved inactive profile remains inactive after retry; no authorization is granted.
5. Existing identity activation, role-policy, upload and controlled-document retrieval regression suites pass.
6. Merge only after required branch-protection checks pass. Production release requires the existing no-secret-sync Gateway workflow and a live authenticated upload/download verification; health endpoints alone are insufficient.

## Release status

- Implementation: in progress.
- Required CI and PR checks: pending.
- Production deployment: not authorised by this Change Record alone.
- Authenticated production upload/download verification: pending.
