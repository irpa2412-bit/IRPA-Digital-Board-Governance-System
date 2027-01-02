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

## PCU Position UID issuance — owner decision 29 December 2026

PCU Position UIDs are a newly introduced institutional identifier approach effective 29 December 2026. The PCU baseline import must backfill a generated UID for each existing canonical position record whose Position UID is absent, without replacing an existing UID or rewriting the source job description. Each generated value is namespaced as an IRPA PCU Position UID, stored on the canonical PCU job-description/position record, and accompanied by generation time, generating actor and scheme version. The operation is idempotent: repeat imports preserve already-issued identifiers.

The Executive Director position receives a permanent PCU Position UID and is explicitly marked as IRPA's enduring organisation/system-owner identity. The permanent identifier belongs to the institutional position; it is not a Firebase Authentication UID, Person UID, Appointment UID or appointment-letter Document UID, and it must never be copied into another officer's identity.

The PCU Position UID alone is not an authentication credential. System-owner authority is established by the conjunction of (1) the canonical Executive Director PCU position record carrying the permanent UID and the exact owner designations above, (2) one active, current Employee Register appointment explicitly linked to that Position UID, and (3) an authoritative identity field linking that Employee Register record to the authenticated Firebase account. The Gateway resolves this identity server-side and returns the Executive Director as OFFICE_HOLDER / system owner, not as a delegate. The ED does not require an ED-issued delegation or a separate appointment-letter Document UID to prove the ED's own originating office. Missing, duplicate or mismatched position, appointment or identity links fail closed with an explicit reconciliation reason; no other officer is substituted.

This verified system-owner identity is the ED's system-wide IRPA-DBGS administrative authority anchor. It is not a blanket override of Board-reserved collective decisions, DIO's independent oversight, payment separation-of-duties, external bank mandates, or action-specific statutory/policy controls. It enables the ED's own administrative powers across the system without converting the ED's office into personal ownership of IRPA assets.

## Appointment evidence

Administrative appointment records bind the exact Person UID, Position UID, Appointment UID, effective dates, scopes, limits, status, and the system-stamped Document UID of the registered appointment letter. The Gateway verifies the letter reference against the existing Documents register. It does not create or replace a Document UID stamp.

Existing free-text designation fields and archived documents without a verified system Document UID are not treated as appointment evidence. No real personnel or appointment records are seeded by this implementation.

## Release and activation boundary

The master, owner-release, and per-connection switches remain OFF by default. Merging or deploying the code does not activate the authority chain. No Firestore rules, production flags, secrets, production records, or production authentication settings are changed by this implementation.

Activation requires the separate owner-controlled release process and real, verified institutional records. Profile distribution alone never grants portal access, delegation, signature authority, or approval power.

## Appointment compliance grace period — owner decision 29 December 2026

The one-time compliance window opens at **29 December 2026, 00:00 East Africa Time (UTC+03:00)** and closes at **28 January 2027, 00:00 East Africa Time**. The closing instant is exclusive: at or after it, an ordinary appointed-officer record missing its system-UID-stamped Appointment Letter Document UID no longer authorizes appointment-scoped actions. This compliance condition does not apply to the ED's own system-owner office, which is verified through the permanent PCU Position UID, the current Employee Register appointment linked to that position, and the authenticated account identity link described above. It does not remove the appointment-letter requirement for other officers.

**Reason recorded by IRPA:** the one-month period accommodates the review of IRPA payment policies and the contracts of the officers currently serving voluntarily. It is not a declaration that these officers are salaried employees, does not establish a salary or allowance entitlement, and does not pre-approve any payment. Contract status remains under review until IRPA records the applicable outcome.

This is a compliance window, not an authority shortcut. For officers other than the ED, the authenticated Firebase Person UID, exact PCU Position UID, current appointment status/effective dates, stable Appointment UID, system-stamped appointment-letter Document UID, exact action scope and reviewable limits remain required under the applicable appointment policy. For the ED's own office, the ED-specific system-owner verification above applies instead: a unique active Employee Register appointment bound to the permanent ED Position UID and the authenticated Firebase account is required, but no ED-issued delegation or appointment-letter Document UID is required. Neither path revives revoked, expired, future, ambiguous or self-authorising appointments, creates substitute authority, waives authoriser sign-in, or bypasses separation of duties. Delegated authority remains subject to the current delegator appointment and exact scope.

