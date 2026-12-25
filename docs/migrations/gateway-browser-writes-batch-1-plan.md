# Gateway Browser-Write Migration — Batch 1 Plan

**Status:** PLAN ONLY — no implementation, rules publication, deployment, data migration, or flag change is authorised by this document.  
**Baseline:** `main` at `8147368ea61d6cdfae2a6ace8847835f677f4b54`.

## Objective

Move browser-originated writes for the selected Batch 1 workflows behind authenticated Drive Gateway routes. The browser may request an operation; only the Gateway validates authority, applies the state transition, persists the record, and appends the audit event. Browser reads remain unchanged unless a separate route/read-scope decision is approved.

## Batch 1 boundaries

1. Start with a read-only inventory of browser SDK writes: `setDoc`, `addDoc`, `updateDoc`, `deleteDoc`, `writeBatch`, transactions, and direct storage writes. Record the exact file, collection/document path, operation, caller, data class, current Firestore rule, audit behavior, and any dependent portal.
2. Prioritise high-risk workflow writes: signature drafts/envelopes and lifecycle transitions; authorization requests/decisions; staff-form submission/completion; Finance payment state; document issuance/archive metadata. Keep unrelated portal writes out of the first implementation slice.
3. For each operation, define one Gateway command with a strict schema, authenticated Firebase identity, active institutional-profile/office resolution, server-side role and delegation checks, environment gate, record ownership, idempotency key, optimistic concurrency/version check, and append-only audit.
4. Keep Drive/PDF operations server-side. The browser receives only the exact operation result and a route to the authorised view; it must not receive privileged source files or service credentials.
5. Migrate one operation family at a time. For each family: add Gateway route and negative/positive tests; switch the browser caller; prove no browser write remains for that operation; then propose the minimum Firestore rule change separately.

## Minimum Firestore rules principles

- Do not publish rules as part of this plan.
- For a migrated collection, deny direct browser create/update/delete once the Gateway route and all dependent callers are proven complete.
- Preserve only the exact browser reads required by the UI, with owner/role/record-scope predicates; do not broaden collection reads to compensate for removed writes.
- Do not grant client write access to audit events, signature evidence, payment state, issuance records, archive pointers, authority/delegation state, or lifecycle status.
- Unknown callers, unclassified collections, missing authority context, and incomplete route coverage block a rules proposal.
- Any future rules edit requires a separate exact owner approval, emulator negative tests, compiled-size check, production/live-source comparison, and the repository's required approval label before publication.

## Director of Internal Oversight (DIO) access

- DIO is read-and-comment only for Batch 1 migrated workflows: authorised GET/read operations plus append-only comments through a dedicated Gateway comment operation.
- DIO comments are separate immutable records with actor UID, office/capacity, timestamp, target record/version, and comment hash.
- DIO cannot create or edit the underlying business record, approve/reject, change workflow state, sign, issue, mark paid, delete, or alter another user's comment.
- The Gateway must reject browser SDK writes and direct state-transition requests from DIO even if the UI hides those controls.
- For confidential payment sheets, DIO's read access to the full source is a separate visibility entitlement; it does not confer payment, editing, signing, or lifecycle authority unless independently assigned by the workflow.

## Concurrency, retries, and audit

- Use deterministic operation IDs/idempotency keys and conditional updates on the record version.
- Append an immutable audit event in the same logical transaction as the state transition where supported; otherwise persist a recoverable operation state and reconcile without duplicating the transition.
- A failed request must not partially mutate unrelated rows or participants.
- Retry only transient failures and only with the same idempotency key. Never retry a non-idempotent side effect blindly.
- Keep the failure register as the single record of expected/actual behavior, first failing assertion, cause class, owner, and resolution evidence.

## Acceptance gates per operation family

1. Positive tests for every authorised role and exact record scope.
2. Negative tests for unauthenticated, inactive, unrelated, wrong-office, revoked-delegation, self-approval, DIO write/transition, and cross-owner access.
3. Duplicate submission/retry and simultaneous-update tests.
4. Audit completeness, idempotency, concurrency, and no-partial-write tests.
5. Browser-source scan proving the migrated caller no longer writes directly.
6. Emulator rules tests proving browser writes are denied while required reads remain available.
7. Full required CI and portal lock tests on the final PR head.

## Delivery sequence

- **B1.0 — Inventory only:** produce the exact write matrix and dependency map; no code or rules changes.
- **B1.1 — Gateway contract:** implement one low-risk operation family behind a Gateway route with tests; no rules publication.
- **B1.2 — Browser cutover:** change only that operation's browser caller and prove no direct write remains.
- **B1.3 — Rules proposal:** prepare the minimum rules diff and emulator evidence as a separate review; wait for explicit owner approval before any publication.
- **B1.4 — Repeat:** expand to the next operation family only after B1.1–B1.3 acceptance is complete.

## Explicit exclusions

No bulk rewrite, schema migration, production/staging data mutation, Drive migration/deletion, Firestore rules publication, role/claim change, feature-flag change, deployment, merge, or removal/weakening of tests. Payment-sheet signing is a separate urgent workstream and must not wait for this migration plan.
