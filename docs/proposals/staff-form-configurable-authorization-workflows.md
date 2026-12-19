# Staff form authorisation and Finance handoff — implementation contract

Status: implementation specification; not evidence that the workflow is active.

## Scope

Implement secure electronic submission, profile-based routing, sequential approvals, audit history, notifications, and Finance handoff for these three existing A4 forms:

- Salary Advance Request
- Funds Availability Confirmation
- Emergency Loan Request

The A4 form presentation and branding are retained. A printed/downloaded form is a document copy, not an electronic submission or approval.

## Workflow configuration

The Executive Director configures each form's approval route from Administrative Profiles. Configuration is an ordered, unbounded list of approval stages rather than a hard-coded list of role names or a fixed number of approvers.

Each stage records stage sequence and human-readable stage name; selected active Employee Register profile / UID and current appointment; required decision type (verification, recommendation, authorisation, certification); form scope (one, several, or all three staff forms); effective-from and optional effective-to dates; whether the stage is mandatory; and configured fallback/escalation target, if any.

The selector is populated from current, active organisational profiles and current appointments, not arbitrary text or client-supplied role labels. The UI must allow adding, removing, reordering, and editing as many stages as the organisation requires. All Documents / wildcard semantics must remain distinct from an explicit per-form selection; adding a new form type must not silently bypass the configured route.

A configuration change applies only to future submissions. Every submitted request snapshots the complete route version, stage list, assignees, appointment evidence, and effective dates so later profile edits cannot rewrite an in-flight approval trail.

## Separation of duties and authority

- The requester cannot approve, verify, certify, or process their own request.
- An officer must have an active, current appointment and explicit eligibility for the relevant form and decision stage at assignment and again at decision time.
- Board Secretary status alone confers no approval or Finance processing authority.
- The Executive Director's accounting-officer approval is preserved; an ED-originated request must route to the most senior eligible director other than the requester for the required independent authorisation.
- A stage cannot be skipped, self-assigned, reassigned by an unauthorised actor, or marked approved by editing client data.
- Rejection terminates the route; return sends the request to the originator with reason and preserves all previous events. Resubmission creates a new route snapshot/version and retains the prior history.
- Finance payment processing is a separate post-authorisation activity and is not itself an approval.

## End-to-end request lifecycle

1. Employee opens the relevant form from their authenticated Employee Profile, with identity and appointment details resolved from the register.
2. Employee completes required fields and uploads supporting evidence; submission creates a server-side request reference and immutable initial audit event.
3. The request enters the first configured stage and appears in that officer's task inbox with a notification.
4. Each assigned officer records Approve/Verify, Return, or Reject with actor UID, selected authority, appointment snapshot, timestamp, decision, and mandatory reason where applicable.
5. The Worker advances only to the next configured stage after a valid decision. All required stages must complete before Finance handoff.
6. On final approval, the Worker creates the Finance work item linked to the original request, full route snapshot, approval events, supporting documents, and system-generated reference. No payment is implied.
7. Finance receives the task in its processing queue, checks the approved authority trail, records payment/settlement reference and evidence, and closes the Finance stage.
8. The requester and authorised profile owners can see status and the full read-only timeline. Auditors can trace every transition.

## Form-specific validation

- Salary Advance Request: validate requested amount, repayment period, payroll recovery details, and any policy-required outstanding-balance checks before submission.
- Funds Availability Confirmation: record the originating programme/activity, budget line, period, requested amount/currency, funding source, balance check, and Finance certification. A confirmation is not an instruction to pay.
- Emergency Loan Request: record urgency justification, amount, repayment/recovery terms, HR eligibility check, Finance affordability check, and the configured authorisation route.

The system must not invent monetary thresholds or eligibility rules. Such rules must be configurable and explicitly approved by IRPA.

## Technical and release constraints

- Enforce identity, authority, stage transitions, route snapshotting, and audit writes in the Cloudflare Gateway. UI-only checks are insufficient.
- Use the existing Gateway/Cloudflare architecture; do not introduce a Firebase Cloud Functions dependency.
- Do not modify or deploy Firestore security rules as part of this implementation without a separately reviewed rules diff and explicit approval.
- Do not enable broad actual-data access, governance flags, or unrelated feature flags.
- Do not delete requests or audit history. Corrections use return, supersede, or void-with-reason semantics.
- Keep the existing finance payment reference control server-generated and separate from bank/payment transaction references.
- Preserve the current A4 letterhead, readable controls, and print layout.

## Required acceptance tests

1. All three forms submit from an authenticated Employee Profile and persist as electronic requests, not merely printable templates.
2. ED can configure zero-to-many ordered approval stages independently for each form and choose active eligible profiles from the live register.
3. New form types can be added to the route selector without a hard-coded UI limit; wildcard/all-form scope remains explicit.
4. A route change after submission does not alter the in-flight route snapshot.
5. Requester self-approval, inactive profiles, stale appointments, wrong form scope, Board Secretary-only authority, skipped stages, and client-forged decisions are rejected server-side.
6. Sequential approvals, return/resubmission, rejection, reassignment, escalation, and notification inboxes are tested.
7. Finance handoff is impossible until every mandatory configured authorisation stage is complete.
8. Finance processing is a distinct stage; payment completion requires a transaction reference and evidence.
9. ED-originated requests route to the most senior eligible independent director; no requester self-approval is possible.
10. End-to-end tests cover all three forms from profile submission through every approval stage into Finance and final settlement, with immutable audit evidence.
11. Existing document, procurement, finance, login, and signing pathways remain regression-tested.
12. No Firestore rules or production feature flags are changed by this work without separate approval.

## Current-state note

The existing EmployeePayments.jsx still presents the three forms as printable templates and explicitly says electronic submission and sequential approval routing are not activated. Its current generic payment queue uses a fixed HR → Finance → Executive Authorisation → Finance sequence; that is not a substitute for three independently configurable staff-form routes.