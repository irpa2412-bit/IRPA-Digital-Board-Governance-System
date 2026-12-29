# Gateway authority-chain runtime

## Ordered institutional path

The runtime carries context and action-specific authority evidence through the owner-defined sequence:

1. **PCU** is the source of organisational positions, reporting relationships, mandates, duties and source-linked delegation context.
2. **Administrative Profiles & Archives** links that context to verified personnel and records current appointments. Its profile projection is informational and does not activate permissions or authority.
3. **Authorization & Approvals** requests a decision for a specific action immediately before an approval or rejection transition.

## Gateway boundary

Cross-portal inquiries use the authenticated Gateway endpoint:

`POST /api/integration/authority-chain/inquiry`

The Gateway derives the actor from verified Firebase authentication, validates tenant and exact UID bindings, checks the source portal's authorization, applies requested-field limits, and preserves source provenance in audit records. The browser does not read another portal's Firestore records directly.

An Authorization & Approvals inquiry must include the exact Position UID and action context (`actionKey`, `actionScope`, and `actionRef`). The Gateway evaluates current appointment and source-linked delegation evidence. Missing, ambiguous, stale, or unsupported evidence is refused or returned as indeterminate; it is never inferred from a name, title, reporting line, duty assignment, or profile placement.

## Appointment evidence

Administrative appointment records bind the exact Person UID, Position UID, Appointment UID, effective dates, scopes, limits, status, and the system-stamped Document UID of the registered appointment letter. The Gateway verifies the letter reference against the existing Documents register. It does not create or replace a Document UID stamp.

Existing free-text designation fields and archived documents without a verified system Document UID are not treated as appointment evidence. No real personnel or appointment records are seeded by this implementation.

## Release and activation boundary

The master, owner-release, and per-connection switches remain OFF by default. Merging or deploying the code does not activate the authority chain. No Firestore rules, production flags, secrets, production records, or production authentication settings are changed by this implementation.

Activation requires the separate owner-controlled release process and real, verified institutional records. Profile distribution alone never grants portal access, delegation, signature authority, or approval power.

## Appointment compliance grace period — owner decision 29 December 2026

The one-time compliance window opens at **29 December 2026, 00:00 East Africa Time (UTC+03:00)** and closes at **28 January 2027, 00:00 East Africa Time**. The closing instant is exclusive: at or after it, an appointment missing its system-UID-stamped Appointment Letter Document UID no longer authorizes appointed-officer actions. The Gateway authority evaluator returns `DENY / APPOINTMENT_COMPLIANCE_GRACE_EXPIRED`, suspending those appointment-scoped functions until the missing letter UID is correctly linked.

**Reason recorded by IRPA:** the one-month period accommodates the review of IRPA payment policies and the contracts of the officers currently serving voluntarily. It is not a declaration that these officers are salaried employees, does not establish a salary or allowance entitlement, and does not pre-approve any payment. Contract status remains under review until IRPA records the applicable outcome.

This is a compliance window, not an authority shortcut. The authenticated Firebase Person UID, exact PCU Position UID, current appointment status/effective dates, stable Appointment UID, exact action scope and reviewable limits remain required throughout. It does not revive revoked, expired, future, ambiguous or self-authorising appointments; it does not create new authority; it does not waive authoriser sign-in or separation of duties. Delegated authority also remains subject to the current delegator appointment and exact scope. A correctly linked system-stamped letter restores normal evaluation only after its source is verified.

