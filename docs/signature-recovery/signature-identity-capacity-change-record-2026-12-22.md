# Signature Portal identity-read capacity resilience — Change Record

- **Change ID:** IRPA-SIGNATURE-IDENTITY-CAPACITY-2026-12-22-02
- **Owner instruction:** 2026-12-22 request to revisit the signature rollback after the Email-link E-signature Portal stopped showing the owner's signing workflows.
- **Baseline:** `ebeb67e04e9116bc3e9059c420240fc4d336223a` (PR #1498 merged).
- **Affected runtime:** `drive-gateway/src/identityResolver.mjs`.
- **Regression coverage:** `drive-gateway/tests/identity-resolver.test.mjs`.
- **Scope:** bounded retry for transient Firestore identity-profile reads only.

## Observed production evidence

The production electronic-stamp canary and issued-document read-only migration both reported gRPC `8 RESOURCE_EXHAUSTED: Quota exceeded` on the post-rollback commit. The Signature Portal's authenticated envelope-list route depends on the same Gateway identity resolver. The client currently turns a failed envelope-list request into an empty envelope array, which can present as zero workflows rather than a visible retrieval error.

## Narrow repair

- Retry the existing read-only identity-profile lookup at most twice after the initial attempt: 3 total attempts maximum, exponential backoff with a 100 ms base, 0.5–1.5 jitter, a 250 ms per-delay cap, and a 400 ms total-wait cap.
- Retry only transient capacity failures, including numeric gRPC code 8, `RESOURCE_EXHAUSTED`, HTTP 429 and the existing capacity classifiers. Explicit hard quota messages (`Quota exceeded`, daily/per-day quota or billing quota) stop immediately without retry.
- Do not retry permission, authentication, invalid-token, inactive-profile or other errors.
- Preserve the existing 15-second raw-profile cache. Never cache an authorization decision or a failed/missing identity.
- After three failed transient-capacity attempts, fail closed with the real redacted diagnostic reason. Credential-like bearer tokens and API-key strings are redacted; HTTP status and gRPC code are preserved. Hard quota errors return that same redacted reason on the first attempt.

## Access and data invariants

- No changes to authentication, UID/email binding, profile source, activation criteria, authority/category gates, role resolution, document authorization, signing rules, email-link token/session semantics, resend rules or signer identity.
- No Firestore Rules, secrets, SMTP settings, environment variables or Worker bindings changed.
- No production documents, Drive objects, envelopes, signer assignments, invitations, signatures, audit events, hashes, PDFs, stamps, certificates or archives are mutated.
- All existing required CI, portal-protection, email-signing contract, security and full-regression gates remain enabled and required.
- Per GitHub work-tracker announcement #839, production user login is not part of acceptance. Verify using GitHub Actions, emulator, mocked Gateway tests and public-page checks only.

## Required verification

1. Transient gRPC 8/RESOURCE_EXHAUSTED followed by successful profile reads resolves the same verified identity.
2. Persistent capacity failure stops after three total attempts and is not negatively cached.
3. Hard quota failures stop after one attempt and return a redacted reason with status/code preserved.
4. Transient RESOURCE_EXHAUSTED uses exponential backoff with bounded jitter and a 400 ms total-wait cap.
5. Non-capacity failures are not retried.
4. Inactive profiles remain inactive after a successful retry.
5. Email-signing contract, identity/authorization parity, signature portal smoke, security baseline, integrity, readability/independent verifier and full regression pass on the final PR head.
6. Production deployment, if released through the existing protected workflow, must report the expected commit and preserve all current access gates. No gate bypass.

## Release status

- Implementation: submitted for review in this PR.
- Required CI: pending.
- Production deployment: not performed by this Change Record.
- Authenticated user-session testing: not performed; excluded by issue #839.
