# Institutional Authority Redesign — V4 design note

**Status:** Design only. No implementation, data migration, rule publication, merge or deployment is authorised by this note.

**Decision authority:** Owner decisions D1–D22 in `docs/governance/decision-register.md` are binding. This note applies them; it does not create new policy or supersede them.

## 1. Institutional authority model

Every department, directorate, unit and office is an institutional authority. Authority attaches to the office, not to a named person, email address, Firebase UID, role string or client-supplied claim.

A person may act only through one currently valid capacity:
1. current appointment holder of the office; or
2. current delegate with an approved, in-scope, in-date and unrevoked delegation; or
3. an alternate office acting under the approved succession route when the primary office is unavailable or conflicted.

Each action records the office, actor, capacity (holder/delegate/alternate office), delegation or appointment reference, scope, effective dates and decision timestamp. Revocation is immediate. Existing records retain their historical actor/capacity evidence.

Initiators retain their own read, draft, edit, attachment and tracking rights throughout the workflow, except for fields owned by another office. An initiator does not acquire authority to write another office's verification or decision fields.

## 2. D7–D10 oversight, escalation, fallback and in-flight records

### D7 — DIO oversight

The Office of the Director of Internal Oversight has read-only access to full content throughout the workflow, including L3 content by office designation. Every DIO read is logged. A conflict routes the matter away from the conflicted officer/office under the approved route. DIO approves only when configured as the final stage. Read-only oversight does not grant field-editing, initiation or routine approval rights.

### D8 — service deadlines

- Standard: acknowledge within one business day; complete within two business days.
- Urgent: acknowledge within four business hours; complete within one business day.
- Business calendar: Monday–Friday excluding Tanzanian public holidays; maintained by the Office of the Executive Director.

Deadline monitoring must be based on the maintained calendar, not a fixed 24-hour assumption. Escalations are ledgered and do not silently change the approval route.

### D9 — final fallback

The final fallback is the Office of the Executive Director. If that office is the applicant or is conflicted, fallback is the Board through its designated office. Board Secretary status alone confers no approval authority. The fallback is an office route, not an email or named-person exception.

### D10 — in-flight items

An in-flight operation retains its route snapshot unless an explicit migration decision applies. The snapshot preserves the route/office configuration that governed the operation at initiation. Revocations apply immediately even where a route snapshot is retained. No silent re-routing, mutation or historical rewrite is permitted.

## 3. D12 — Primary Administrator staged conversion

The Primary Administrator conversion is a staged continuity migration, not an email-literal replacement performed in one step:

1. **Inventory:** enumerate all remaining Primary Administrator email/identity shortcuts across Gateway, frontend, Functions, rules, workflows, tests and configuration. Record each occurrence, enforcement point, dependency, risk and owner.
2. **Shadow:** resolve the equivalent office-appointment path in parallel, without granting or removing live authority. Compare decisions, denials, recovery paths and audit evidence.
3. **Switch:** after parity and continuity evidence, make the office-appointment path authoritative with a documented recovery procedure that prevents administrative lockout.
4. **Remove:** remove legacy email literals only after the new path is live, verified and recoverable.

CI policy: report-only for already-existing violations; blocking for newly introduced violations. Reports identify file and line/context but must not reproduce UID, email or person-name values. No migration step may disable the last working administration/recovery route.

## 4. D20 — withdrawn authority concepts

The following are withdrawn and must not be reintroduced as active design:
- materialized grants;
- “named reviewer”;
- “named assignee”;
- declarations that block the archive seal.

Assignment may route work to an available officer, but it does not create authority. The authoritative basis remains office appointment or valid delegation. Declarations are scoped, non-blocking and handled under D18.

## 5. D19 — outage and recovery

During an outage, approvals queue and resume automatically after service recovery. Alert the Office of the Executive Director after 30 minutes. If a manual continuity procedure is necessary, every action is ledgered afterwards with the office, actor, capacity, time, action, reason and reconciliation reference. Recovery must be idempotent: an operation is not approved twice and its single approval record is not duplicated.

The recovery procedure must preserve the D10 route snapshot and immediately apply revocations. A prolonged outage does not authorise an unrecorded named-person bypass.

## 6. D6 and rules budget

Measure worst-case Firestore rules expression count on main before considering rules slimming. Slim only if the worst-case count exceeds 700 of 1,000. Any production rules publication remains an owner action through the Firebase console after reviewer diff review. This design does not add per-field form-governance logic to `firestore.rules`.

## 7. D21 — one publisher per resource

The dedicated confirmed production Firestore workflow is the sole publisher of Firestore rules and indexes. Firebase Hosting and Cloudflare crawler workflows do not publish them. This boundary is implemented separately in the D21 workflow PR and must be verified before that PR is accepted.

## 8. Domain migration and cutover

The pilot order is fixed by D11:
1. Document Governance.
2. Finance.
3. Staff forms.
4. Signing.
5. Rest.

Each domain receives a separate migration record:
- source and target office/authority model;
- initiator and existing permissions preserved;
- appointment/delegation resolution and succession;
- self-approval, conflict and revocation cases;
- one approval record per operation;
- audit evidence and in-flight route snapshot handling;
- compatibility tests against existing workflows and records;
- rollback trigger, rollback procedure and post-rollback reconciliation.

Do not migrate multiple domains in one indivisible cutover. Do not disable an existing approval path until the equivalent Gateway-enforced path passes parity tests and the required human approval gates. The order beyond the five D11 categories is not further specified here; do not invent a more granular sequence.

## 9. Required validation and rollback

Required validation includes:
- current holder, valid delegate, expired delegate, revoked delegate, out-of-scope delegate and unavailable office;
- alternate-office succession and conflicted Office of the ED fallback to the Board's designated office;
- initiator rights retained, but non-owned fields rejected server-side;
- DIO full-content read-only access with an audit record for every read, including L3;
- DIO conflict rerouting and final-stage-only approval;
- standard and urgent deadline calculations against the ED-office holiday calendar;
- in-flight route snapshot retained while revocation takes immediate effect;
- outage queue/resume idempotency and 30-minute ED-office alert;
- no materialized grant, named reviewer/assignee or blocking declaration path;
- Primary Administrator shadow parity and recovery from failed cutover;
- report-only CI output for pre-existing person/identity literals and blocking failure for new occurrences.

Rollback restores the last verified domain-specific route and access configuration without deleting records, duplicating approval records or restoring revoked authority. Preserve the migration ledger and reconcile any operations processed during the rollback window.

## 10. Explicit non-actions and human gates

This is a design note only. It does not:
- change code, tests, Firestore rules, Gateway policy, workflows or live authority;
- create or materialize grants;
- remove Primary Administrator email literals;
- migrate in-flight operations;
- publish rules or indexes;
- merge or deploy.

Owner approval is required for any implementation/cutover decision. Production Firestore rules remain subject to D6 and the owner-console publication gate. The principles PR #1438 is outside this workstream and is not touched.
