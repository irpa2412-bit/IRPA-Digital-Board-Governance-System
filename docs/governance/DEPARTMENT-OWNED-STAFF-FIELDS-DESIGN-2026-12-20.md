# Design note — Department-owned fields and review pop-ups for staff application forms

**Status:** DESIGN ONLY — awaiting the owner's explicit chat approval before any code  
**Prepared:** 20 December 2026  
**Scope:** staff application workflows; no code, schema migration, Firestore rules change, or deployment is authorised by this note.

## 1. Binding owner decisions

The following are requirements, not design options:

1. Applicants never enter technical or confidential data that belongs to a reviewing department.
2. Finance exclusively owns and completes: Budget line, funding source, available balance, existing commitments, ledger reference and Finance verification notes.
3. Each department owns its technical fields. The application routes to the responsible department/office and that department completes its fields in a pop-up over the original application document.
4. The initiator retains all rights to their own application, including read access to the submitted application, supporting evidence, status and decision history, and the ability to withdraw or respond where workflow policy permits. Department ownership does not transfer ownership of the application.
5. There is one approval record per operation. Department field completion is a verification/assessment event, not an additional approval record.
6. No additional rules or complexity is to be added to `firestore.rules`. Server-side authorization is enforced in the existing Gateway/service layer and existing data access pattern; Firestore rules remain unchanged by this design.

## 2. Inventory of staff forms, fields, storage and processing

### 2.1 Current staff form inventory

The current Employee Payments UI and Gateway workflow router identify these form types:

| Form key | Current display label | Applicant-originated fields / current UI fields | Department-owned fields proposed |
|---|---|---|---|
| `FUNDS_AVAILABILITY_CONFIRMATION` | Funds Availability Confirmation | amount, currency, period, programme/activity, justification, supporting reference | Finance: budget line, funding source, available balance, existing commitments, ledger reference, verification notes. Programme/activity technical classification may route to owning programme department if required. |
| `EMERGENCY_LOAN_REQUEST` | Emergency Loan Request | amount, currency, period, urgency justification, requested repayment period, supporting reference | HR: eligibility and policy checks. Finance: verified repayment schedule and monthly recovery calculation. ED Office: decision. |
| `SPECIAL_LOAN_REQUEST` | Special Loan Request | amount, currency, period, loan purpose, loan/recovery terms, urgency justification, requested repayment period, supporting reference | HR: eligibility/employee standing. Finance: affordability and verified recovery schedule. ED Office: decision. |
| `SALARY_REQUEST` | Salary / Payroll Payment | amount, currency, payroll month/period, justification, supporting reference | HR: employee/payroll eligibility and period validation. Finance: payroll computation and ledger controls. |
| `SALARY_ADVANCE_REQUEST` | Salary Advance Request | amount, currency, period, requested recovery months, applicant-provided context, justification, supporting reference | HR: eligibility. Finance: verified repayment schedule and monthly recovery. |
| `ALLOWANCE_REQUEST` | Allowance Request | amount, currency, period, allowance category, payment category, justification, supporting reference | Owning department: duty/entitlement facts. HR: eligibility where applicable. Finance: budget/payment verification. |
| `PER_DIEM_REQUEST` | Per Diem Request | amount, currency, period, duty station/destination, travel dates, justification, supporting reference | Travel/programme owner: trip purpose, approved activity and itinerary verification. Finance: applicable rate, budget and calculation. |
| `REIMBURSEMENT_REQUEST` | Reimbursement / Expense Claim | amount, currency, period, expense category/date, receipt reference, justification, supporting reference | Department owner: business purpose/activity confirmation. Finance: receipt/ledger/tax and amount verification. |
| `TRAVEL_EXPENSE_CLAIM` | Travel / Expense Claim | amount, currency, period, expense category/date, receipt reference, justification, supporting reference | Travel/programme owner: trip/activity verification. Finance: eligible costs and reconciliation. |
| `OTHER_EMPLOYEE_PAYMENT` | Other Employee Payment | amount, currency, period, payment category, payee/beneficiary, justification, supporting reference | HR/owning department: entitlement and basis. Finance: payment and ledger verification. |
| `LEAVE_APPLICATION` | Staff Leave Application | leave category, leave start/end dates, working days, handover officer/notes, justification, supporting reference | HR: leave balance, eligibility and policy verification. Supervisor/department: handover and operational coverage. |
| `SPECIAL_LEAVE_FORM` | Special Leave Form (display alias) | special leave category, date range, working days, handover officer/notes, justification and supporting reference | HR: eligibility and policy; supervisor/department: coverage. It maps to `LEAVE_APPLICATION`; Gateway FORM_TYPES and EmployeePayments contain no separate Special Leave workflow key. It remains a display/template alias only. |
| `LEAVE_EXTENSION_REQUEST` | Leave Extension Request | leave category, revised date range, working days, handover, original leave reference, justification | HR: revised balance/eligibility; supervisor: coverage. |
| `LEAVE_CANCELLATION_REQUEST` | Leave Cancellation Request | original leave reference, cancellation reason/justification and supporting reference | HR: balance restoration; supervisor: operational coverage. |
| `RETURN_FROM_LEAVE_NOTICE` | Return from Leave / Resumption Notice | original leave reference, actual return date, supporting reference | HR: return-to-duty register and payroll/attendance reconciliation where required. |

The list is source-derived. Applicants may enter business/application information only; every technical or confidential value is department-owned. Legacy UI fields do not grant applicant write authority; the Gateway must reject department-owned values in applicant payloads.

### 2.2 Current storage and processing path

Observed implementation path:

1. Applicant-facing UI: `src/pages/EmployeePayments.jsx`. It presents staff forms, calls the Gateway, loads the applicant's requests and the per-form workflow configuration, and displays request status.
2. Gateway route: `drive-gateway/src/staffFormWorkflowRouter.mjs`, under `/api/staff-form-workflow`. It authenticates Firebase identity, requires a selected access-authority session, resolves the active Employee Register profile/current appointment, configures sequential approval stages, and handles request submission/transitions.
3. Workflow configuration is persisted in Firestore collection `staffFormWorkflowConfigs`, keyed by form type.
4. Staff requests are persisted in the existing `staffFormWorkflowRequests` collection, confirmed by the Gateway E2E fixture.
5. Immutable workflow audit events are written by `auditEvent` to `staffFormWorkflowAudit`.
6. The UI obtains the request list through `GET /api/staff-form-workflow/requests`; applicant/assigned-reviewer views are derived from returned rows and assignment fields.

No new collection is proposed. Before implementation, trace the complete router to record the exact request collection, document ID scheme, update preconditions, history fields and any secondary finance handoff. Existing collections and transaction/update semantics must be reused.

## 3. Per-form configuration schema

Proposed declarative configuration (stored alongside existing workflow configuration or in a versioned sub-object; exact persistence placement is a decision for implementation review):

```json
{
  "formType": "FUNDS_AVAILABILITY_CONFIRMATION",
  "version": 1,
  "fields": {
    "amount": { "owner": "APPLICANT", "stage": "INITIATION", "visibility": ["APPLICANT", "ASSIGNED_REVIEWERS", "ED_OFFICE"] },
    "currency": { "owner": "APPLICANT", "stage": "INITIATION", "visibility": ["APPLICANT", "ASSIGNED_REVIEWERS", "ED_OFFICE"] },
    "period": { "owner": "APPLICANT", "stage": "INITIATION", "visibility": ["APPLICANT", "ASSIGNED_REVIEWERS", "ED_OFFICE"] },
    "programmeActivity": { "owner": "APPLICANT", "stage": "INITIATION", "visibility": ["APPLICANT", "ASSIGNED_REVIEWERS", "ED_OFFICE"] },
    "justification": { "owner": "APPLICANT", "stage": "INITIATION", "visibility": ["APPLICANT", "ASSIGNED_REVIEWERS", "ED_OFFICE"] },
    "supportingReference": { "owner": "APPLICANT", "stage": "INITIATION", "visibility": ["APPLICANT", "ASSIGNED_REVIEWERS", "ED_OFFICE"] },
    "budgetLine": { "owner": "FINANCE", "stage": "FINANCE_VERIFICATION", "applicantVisibility": "LOCKED_TO_COMPLETE" },
    "fundingSource": { "owner": "FINANCE", "stage": "FINANCE_VERIFICATION", "applicantVisibility": "LOCKED_TO_COMPLETE" },
    "availableBalance": { "owner": "FINANCE", "stage": "FINANCE_VERIFICATION", "applicantVisibility": "STATUS_ONLY" },
    "existingCommitments": { "owner": "FINANCE", "stage": "FINANCE_VERIFICATION", "applicantVisibility": "STATUS_ONLY" },
    "ledgerReference": { "owner": "FINANCE", "stage": "FINANCE_VERIFICATION", "applicantVisibility": "STATUS_ONLY" },
    "verificationNotes": { "owner": "FINANCE", "stage": "FINANCE_VERIFICATION", "applicantVisibility": "READ_ONLY", "feedback": true }
  },
  "departmentAssignments": [
    { "departmentId": "finance", "stage": "FINANCE_VERIFICATION", "required": true, "assigneeMode": "ACTIVE_APPOINTMENT_OR_DELEGATE" }
  ],
  "workflow": { "approvalRecordMode": "ONE_PER_OPERATION", "initiatorRights": "PRESERVE" }
}
```

Every field definition must include: stable field key, display label, data type, requiredness, owner office/department, completion stage, allowed actor/authority, visibility policy, validation, masking/redaction rule, and audit classification. Configuration is versioned and snapshotted when the application is submitted so later edits do not silently alter in-flight ownership.

## 4. Funds Availability Confirmation ownership matrix

| Field | Applicant may enter? | Owner / responsible office | Completion stage | Applicant visibility | Decision / clarification |
|---|---:|---|---|---|---|
| Amount | Yes | Applicant | Initiation | Full | Confirm currency/decimal precision in existing contract. |
| Currency | Yes | Applicant | Initiation | Full | Keep supported currencies consistent with current form. |
| Period | Yes | Applicant | Initiation | Full | Define accepted date/period format. |
| Programme / activity | Yes | Applicant | Initiation | Full | If technical coding is needed, department owner may supplement; do not make applicant enter restricted internal coding. |
| Justification | Yes | Applicant | Initiation | Full | Keep user-authored text and initiator edit/withdraw rules. |
| Supporting reference | Yes | Applicant | Initiation | Full | Applicant uploads/links evidence; validate access and file type. |
| Budget line | **No** | Finance | Finance verification | Redacted or status-only unless Finance/ED authorises disclosure | Owner decision: what level of budget-line detail can applicant see? |
| Funding source | **No** | Finance | Finance verification | Redacted or status-only | Owner decision: show source name, category, or only verification status? |
| Available balance | **No** | Finance | Finance verification | Redacted or status-only | Owner decision: whether numeric balance may be shown to applicant. |
| Existing commitments | **No** | Finance | Finance verification | Redacted or status-only | Owner decision: whether aggregate commitment figure may be shown. |
| Ledger reference | **No** | Finance | Finance verification | Hidden from applicant by default | Owner decision: whether a masked reference is appropriate. |
| Verification notes | **No** | Finance | Finance verification | Hidden from applicant by default | Owner decision: whether a separate applicant-facing explanation is required. |

**Applicant field allowlist is closed:** amount, currency, period, programme/activity, justification and supporting reference. Any other field must be department-owned or explicitly approved by the owner before implementation.

## 5. Generic department pop-up over the application document

Proposed component: `DepartmentFieldReviewPopover`.

- Opens from the original application document without navigating away or creating a separate draft/application.
- Shows the form title, request ID, route banner, assigned department, current stage, allowed fields and evidence relevant to that department.
- Renders only fields assigned to the active department and current stage; all other fields are read-only or omitted according to visibility policy.
- Supports Save Verification, Return for Clarification (reason required), and Complete Department Fields. It does not create a second approval decision.
- Save is concurrency-safe using the existing document update precondition/version. Completion is idempotent.
- Closing the pop-up preserves the original document location and returns focus to the same record.
- No standalone drafts list and no duplicate application record.

## 6. Applicant UI, route banner and labels

- The applicant sees only the six allowed Funds Availability fields and their ordinary supporting evidence controls.
- A persistent route banner explains the current owner, e.g. **Finance verification required** or **Programme department technical review required**. It shows the stage/status and expected next office without exposing restricted values.
- Department-owned fields are labelled **Completed by Finance** / **Completed by [Department]** and are not editable by the applicant.
- The initiator retains read access to their own submitted application, evidence, progress, return reasons and final decision. Applicant cannot overwrite department-owned fields.
- A returned application preserves all prior field values and audit history. Any permitted applicant correction applies only to applicant-owned fields.

## 7. Server-side enforcement, read filtering and assignment

All enforcement occurs in the existing Gateway/service layer; this design does not add Firestore rules.

1. Authenticate Firebase identity and validate the current access-authority session and active Employee Register appointment.
2. Resolve field ownership from the immutable submitted configuration snapshot, not from caller-supplied owner/department values.
3. For every field write, validate the actor's current office/department or valid delegation, current workflow stage, explicit assignment, field allowlist, type/length/range and update precondition.
4. Reject direct API writes to department-owned fields from applicants, unrelated departments, stale delegates and self-completing actors. Return stable error codes without echoing confidential values.
5. Prevent an assigned department reviewer from completing their own application or a request where they are the applicant/conflicted party. Route conflicts to an alternate office/delegate under the institutional succession policy.
6. Assignment is to a department/office plus a named current eligible assignee/delegate. The queue must not depend on one person; when an assignee is unavailable, use current office holders, delegates and alternate office.
7. Read filtering is field-level. Applicant receives applicant-owned values and permitted status only; Finance receives its owned fields and relevant applicant context; technical departments receive their own fields and the minimum applicant context needed; ED Office receives the full authorised decision view; DIO remains read-only full-content oversight with access logged.
8. Preserve initiator rights and one approval record. Department field completion is an auditable workflow event and must not create another approval record.
9. Do not change Firestore security rules or add listeners/queries that increase Firestore load. Use existing Gateway endpoints and bounded reads.

## 8. Per-field audit in existing immutable history

Every field completion/change records an immutable event in the existing history mechanism:

- operation/request ID and form type;
- stable field key(s) changed (not confidential values in ordinary logs);
- prior/new value hashes or approved protected snapshots, according to current audit policy;
- actor UID, selected authority, office/department and delegation reference;
- stage, assignment and configuration version;
- timestamp, action (save/complete/return/reject), reason and request version;
- source channel and correlation ID.

The audit record is append-only. Corrections create a new event; no history row is overwritten or deleted. Access to confidential values is separately logged. Audit payloads must not leak secrets or unnecessary personal data into CI logs.

## 9. Test plan

- Schema contract: every staff form has explicit field owner, stage, validation and visibility; unknown fields fail closed.
- Funds Availability allowlist: applicant can submit only the six permitted fields; every Finance-owned field is rejected from applicant payloads.
- Emergency Loan: HR eligibility, Finance schedule/monthly recovery, ED Office decision, max 60-month requested period; applicants cannot supply Finance calculations.
- Department ownership: correct office can save/complete only assigned fields at the assigned stage.
- Cross-department attempts, expired delegation, revoked delegation, inactive appointment and wrong selected authority are rejected.
- Self-completion and applicant-as-reviewer conflicts are blocked and rerouted.
- Read filtering: applicant, Finance, department owner, ED Office and DIO receive the correct field sets.
- Concurrency/idempotency: stale update rejected; retry does not duplicate audit or approval records.
- Initiator rights: original application/evidence remains accessible; applicant corrections limited to applicant fields.
- Pop-up UI: field ownership labels, route banner, focus return, responsive layout and no draft-list addition.
- Audit: each field operation appends immutable event; confidential values are not exposed in logs.
- Firestore rules regression: assert `firestore.rules` unchanged and no new rules/index requirements.
- Emulator E2E: applicant submits, Finance/department completes in pop-up, ED Office decides, initiator sees permitted status and final result.

## 10. Rollback

- Feature remains disabled until owner approval and successful staged acceptance.
- Rollback is a code/configuration switch to the previous staff-form workflow; no data deletion.
- In-flight applications retain their original route/configuration snapshot. Do not silently reassign or rewrite field ownership during rollback.
- Any incomplete department assessment remains visible as pending and is resumed after restoration.
- Preserve immutable audit history; never delete field events or approval records.
- Rollback must not require a Firestore rules publication or migration.
- Re-enable only after owner approval, compatibility checks and evidence from emulator/staging.

## 11. DECISIONS APPLIED — source and configuration path

This section supersedes every earlier provisional option, question, or conflicting applicant-visibility statement in Sections 2–10. No owner questions remain.

1. **Special Leave:** display/template alias of LEAVE_APPLICATION, not a separate workflow type. Gateway FORM_TYPES and EmployeePayments contain LEAVE_APPLICATION and no separate Special Leave workflow key. The template alias maps to LEAVE_APPLICATION. Change only alias display metadata; never create a second request/workflow.
2. **Emergency Loan and Special Loan:** HR employment/eligibility → Finance balance, commitments, ledger and verified recovery schedule → configured approver/ED Office. HR-first is the default applied where no explicit order exists; stage arrays are configurable, but applicants cannot reorder or skip.
3. **Department assignment:** current Employee Register appointments/effective dates are authoritative. Administrative Profiles is used only for ED delegation. Change ownership through versioned form-to-directorate configuration and Employee Register appointments.
4. **Feedback transparency:** all feedback is read-only visible to the applicant on their own application. Finance verification notes are feedback, not restricted figures. Visibility modes are EDITABLE, LOCKED_TO_COMPLETE, READ_ONLY and HIDDEN_UNTIL_APPROVAL; feedback defaults READ_ONLY and cannot be hidden or applicant-edited/deleted. Available balance, existing commitments and ledger reference are STATUS_ONLY: applicant sees “Finance check: pending/completed”, never raw values.
5. **Technical ownership:** responsible directorate/unit owns technical fields for the activity, determined from the Employee Register directorate and current appointment structure. Multiple departments may be sequential owners. The versioned per-form mapping is the configuration path.
6. **Programme/activity:** applicant enters the programme/activity label. Finance classifies the budget line separately. Any additional technical verification is department-owned.

## 12. Per-form department ownership and stage map

| Form | Technical owner / stage | Finance owner / stage | HR owner / stage | Route |
|---|---|---|---|---|
| Funds Availability Confirmation | None by default; applicant supplies programme/activity. | Budget line, funding source, balance, commitments, ledger and verification notes. | None by default. | Finance → ED Office/valid delegate. |
| Emergency Loan Request | HR employment/eligibility. | Affordability, balance, commitments, ledger and verified recovery schedule/monthly recovery. | First stage. | HR → Finance → approver/ED Office. |
| Special Loan Request | HR employment/eligibility. | Affordability, balance, commitments, ledger and verified recovery schedule. | First stage. | HR → Finance → approver/ED Office. |
| Salary / Payroll Payment | HR employment, payroll period and entitlement. | Payroll computation and ledger/payment checks. | First stage. | HR → Finance → approver/ED Office. |
| Salary Advance Request | HR eligibility/policy. | Affordability and verified recovery schedule. | First stage. | HR → Finance → approver/ED Office. |
| Allowance Request | Requesting directorate owns duty/activity/entitlement facts. | Rate, budget and payment verification. | Eligibility where required. | Technical owner → HR if required → Finance → approver. |
| Per Diem Request | Travel/programme directorate owns itinerary/duty verification. | Applicable rate and calculation. | Eligibility where required. | Travel owner → HR if required → Finance → approver. |
| Reimbursement Request | Requesting directorate owns business purpose/activity. | Receipt, policy, tax, ledger and amount checks. | None by default. | Technical owner → Finance → approver. |
| Travel Expense Claim | Travel/programme directorate owns trip/activity verification. | Eligible costs and reconciliation. | None by default. | Travel owner → Finance → approver. |
| Other Employee Payment | HR/requesting directorate owns entitlement and basis. | Payment, budget and ledger verification. | HR where entitlement applies. | HR/technical owner → Finance → approver. |
| Staff Leave / Special Leave alias | Supervisor/current directorate owns handover and coverage. | None. | Leave balance, eligibility and policy. | Supervisor/directorate → HR → approver. |
| Leave Extension Request | Supervisor/directorate owns coverage. | None. | Revised balance and eligibility. | Supervisor/directorate → HR → approver. |
| Leave Cancellation Request | Supervisor/directorate owns coverage impact. | None. | Balance restoration/register update. | Supervisor/directorate → HR → approver. |
| Return from Leave Notice | Supervisor/directorate confirms resumption where configured. | None. | Return-to-duty and attendance/payroll reconciliation. | Supervisor if required → HR. |

The form-to-directorate map is configuration data resolved against current Employee Register appointments, not applicant-selected free text. Multiple technical owners create distinct ordered stages. No applicant can select, skip or reorder a stage.

## 13. Implementation plan — scoped PRs in order

1. Schema/compatibility contract: versioned per-form field/stage config and pure validation/route helpers; no UI, no rules, default OFF.
2. Gateway enforcement: field-owner/stage checks, Employee Register assignment, read filtering, self-completion block and immutable audit in existing collections; unconfigured forms retain legacy processing.
3. Funds Availability: six-field applicant allowlist, Finance completion, status-only figures and visible Finance notes.
4. Emergency/Special Loan: HR → Finance → approver with verified repayment schedule.
5. Remaining staff forms: technical directorate, HR and Finance ownership from the matrix.
6. Department pop-up: applicant section read-only, owned fields editable, required-field gate, prefill/override reason, save/return/pass.
7. Applicant UI: route banner, locked labels, Feedback and decisions panel, unmissable return notice and applicant-only submit validation.
8. Emulator E2E/release gate: acceptance tests, in-flight compatibility, rollback and unchanged firestore.rules; feature remains OFF pending release approval.

No code for this workstream may begin until the owner types **approved** in this chat. This design note does not authorise merge, deployment, feature enablement or Firestore publication.
