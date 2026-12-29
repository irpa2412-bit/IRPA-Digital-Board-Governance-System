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
| `FUNDS_AVAILABILITY_CONFIRMATION` | Funds Availability Confirmation | amount, currency, period, programme/activity, justification, supporting reference | Finance: budget line, funding source, available balance, existing commitments, ledger reference, verification notes. Programme/activity is applicant-entered; Finance classifies the budget line separately. |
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

No new collection is proposed. Reuse staffFormWorkflowRequests, staffFormWorkflowConfigs and staffFormWorkflowAudit with the current request identity and optimistic update preconditions. Add the versioned field/stage configuration as a field on the existing staffFormWorkflowConfigs document. Preserve the existing audit append semantics and finance handoff.

## 3. Per-form configuration schema

Declarative configuration is stored as a versioned fieldConfiguration sub-object on the existing staffFormWorkflowConfigs document; no new collection is introduced.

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

Every field definition must include: stable field key, display label, data type, requiredness, requiredAtStage, owner office/department, completion stage, allowed actor/authority, applicantVisibility (EDITABLE, LOCKED_TO_COMPLETE, READ_ONLY, HIDDEN_UNTIL_APPROVAL or STATUS_ONLY), validation, masking/redaction rule, feedback classification and audit classification. `STATUS_ONLY` is a presentation mode, not a permission to hide feedback: it is reserved for non-feedback confidential figures such as available balance, existing commitments and ledger reference. Feedback fields (including Finance verification notes, stage comments, return/rejection reasons and review outcomes) are always `READ_ONLY` and visible to the applicant on their own application, regardless of other visibility settings. The default for every feedback field is `READ_ONLY`; configuration cannot change feedback to `HIDDEN_UNTIL_APPROVAL`, `EDITABLE` or `LOCKED_TO_COMPLETE`. The ordered route is derived from the field-owner stages and configured approver stage; applicants cannot select, skip or reorder it. Configuration is versioned and snapshotted when the application is submitted so later edits do not silently alter in-flight ownership.

## 4. Funds Availability Confirmation ownership matrix

| Field | Owner | Applicant may enter? | Required stage | Applicant visibility |
|---|---|---:|---|---|
| Amount | Applicant | Yes | Submission | Editable before submit; read-only after submit except permitted return correction. Existing positive-number validation is retained. |
| Currency | Applicant | Yes | Submission | Editable before submit; supported values remain TZS and USD. |
| Period | Applicant | Yes | Submission | Editable before submit; existing non-empty period validation is retained. |
| Programme/activity | Applicant | Yes | Submission | Full; Finance maps it to the budget line separately. |
| Justification | Applicant | Yes | Submission | Full; applicant-authored. |
| Supporting reference | Applicant | Yes | Submission | Applicant supplies the reference/evidence; existing access controls apply. |
| Budget line | Finance | No | Finance verification | Locked “To be completed by Finance” before completion; read-only visible after completion unless configured as restricted internal coding. |
| Funding source | Finance | No | Finance verification | Locked “To be completed by Finance” before completion; read-only visible after completion unless configured otherwise. |
| Available balance | Finance | No | Finance verification | Status-only: “Finance check: pending/completed”; numeric value never shown to applicant. |
| Existing commitments | Finance | No | Finance verification | Status-only: “Finance check: pending/completed”; numeric value never shown to applicant. |
| Ledger reference | Finance | No | Finance verification | Status-only: “Finance check: pending/completed”; raw reference never shown to applicant. |
| Verification notes | Finance | No | Finance verification | Read-only visible feedback, with Finance department/stage, author/role and timestamp. |

Applicant allowlist is closed: amount, currency, period, programme/activity, justification and supporting reference. Every other field is department-owned and rejected from applicant payloads, including legacy names budgetLine, fundingSource, availableBalance, committedAmount, confirmationBasis and availabilityNotes. Programme/activity remains applicant-entered; Finance classifies the budget line separately.

## 5. Generic department pop-up over the application document

Proposed component: `DepartmentFieldReviewPopover`.

- Opens from the original application document without navigating away or creating a separate draft/application.
- Shows the form title, request ID, route banner, assigned department, current stage, applicant section read-only, allowed department-owned fields and evidence relevant to that department.
- Renders only fields assigned to the active department and current stage; all other fields are read-only or omitted according to visibility policy.
- Supports Save, Return to Applicant with mandatory reason, and Pass to Next Stage. It does not create a second approval record.
- Required-field gate blocks completion until all fields owned by the current department/stage are valid.
- Prefills from authoritative budget/ledger data where available. Any manual override requires a reason and records source, prior value, replacement value, actor and time in immutable history.
- Save is concurrency-safe using the existing document update precondition/version. Completion is idempotent.
- Closing the pop-up preserves the original document location and returns focus to the same record.
- No standalone drafts list and no duplicate application record.

## 6. Applicant UI, route banner and labels

- The applicant sees only the six allowed Funds Availability fields and ordinary supporting evidence controls. Submit validation requires only applicant-owned required fields.
- A persistent route banner shows current department/stage, progress and expected next office. Applicants cannot choose, skip or reorder stages.
- Department-owned fields are labelled **To be completed by [Department]** until completed, then read-only. They are never editable by applicants.
- A “Feedback and decisions” panel shows all feedback on the applicant's own application: Finance verification notes, stage comments, return reasons, rejection reasons and review outcomes, with department/office, stage, actor/role and timestamp. Applicants can read but never edit/delete feedback.
- Returned applications show an unmissable notice with return reason, department/stage and timestamp. Prior values and audit history remain; permitted corrections apply only to applicant-owned fields.

## 7. Server-side enforcement, read filtering and assignment

All enforcement occurs in the existing Gateway/service layer; this design does not add Firestore rules.

1. Authenticate Firebase identity and validate the current access-authority session and active Employee Register appointment.
2. Resolve field ownership from the immutable submitted configuration snapshot, not from caller-supplied owner/department values.
3. For every field write, validate the actor's current office/department or valid delegation, current workflow stage, explicit assignment, field allowlist, type/length/range and update precondition.
4. Reject direct API writes to department-owned fields from applicants, unrelated departments, stale delegates and self-completing actors. Return stable error codes without echoing confidential values.
5. Prevent an assigned department reviewer from completing their own application or a request where they are the applicant/conflicted party. Route conflicts to an alternate office/delegate under the institutional succession policy.
6. Assignment is to a department/office plus a named current eligible assignee/delegate. The queue must not depend on one person; when an assignee is unavailable, use current office holders, delegates and alternate office.
7. Read filtering is field-level. Applicant reads their own application and all feedback but not other people's applications. Available balance, existing commitments and ledger reference are status-only. Finance reads Finance-owned fields; technical departments read their own fields and necessary applicant context; ED Office receives its authorised decision view; DIO retains logged read-only full-content oversight.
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
- Applicant cannot edit/delete feedback; all feedback is readable on their own application and inaccessible on other applicants’ records.
- Department cannot alter applicant-owned fields or another department’s fields.
- Required-field gate blocks stage advancement when any owned required field is missing or invalid.
- An applicant who holds the assigned department role cannot complete their own application stage.
- Return to applicant preserves department values and feedback, and allows correction only of applicant-owned fields.
- In-flight requests retain their snapshotted route; forms without configuration continue through the legacy workflow.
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

### 12.1 Authoritative directorate and department catalogue

The mapping uses the 13 directorates and departments in `config/org-structure-authority.json`; the Employee Register's current appointment, effective dates, department and unit determine the actual assigned office-holder. The configuration catalogue supplies the institutional destination, not a person or permission. Administrative Profiles is consulted only to resolve a valid ED delegation. Department membership alone never creates an appointment or authority.

| Directorate | Departments available as technical owners |
|---|---|
| Sustainable Rangeland Management and Climate Resilience | Rangeland Management; Climate Resilience |
| Livestock Development | Livestock Production; Animal Health and Veterinary Services |
| Market Development | Livestock and Meat Markets; By-products and Enterprise Development |
| Cross-Cutting Themes | Gender, Youth and Inclusion; Monitoring, Evaluation and Learning; Climate and Safeguards |
| IRPA Capacity Building and Institutional Growth | Institutional Development; Digital Governance |
| Finance and Administration | Finance; Procurement; Administration |
| Human Resources | Human Resources |
| Internal Oversight | Internal Audit and Assurance |
| Governance | Board Secretariat |
| Operations | Field Operations; Information Technology |
| Outreach | Communications and Media |
| Community Development | Community Mobilisation |
| Research, Statistics and Knowledge | Research Governance and Data Stewardship; Statistics and Analysis; Knowledge Management |

### 12.2 Per-form technical ownership and stage map

| Form | Technical / operational owner | HR owner | Finance owner | Default route |
|---|---|---|---|---|
| Funds Availability Confirmation | No technical stage by default. If activity verification is required, the owner is the department already responsible for that programme/activity in the institutional/project register; never the applicant's free-text choice. | None by default. | Finance and Administration → Finance: budget line, funding source, balance, commitments, ledger reference and verification notes. | Finance → ED Office / valid ED delegate. |
| Emergency Loan Request | None; HR owns employment eligibility. | Human Resources → Human Resources: employment standing and eligibility (first). | Finance and Administration → Finance: affordability, balance, commitments, ledger and verified recovery schedule/monthly recovery (second). | HR → Finance → configured approver. |
| Special Loan Request | None; HR owns employment eligibility. | Human Resources → Human Resources: employment standing and eligibility (first). | Finance and Administration → Finance: affordability, balance, commitments, ledger and verified recovery schedule (second). | HR → Finance → configured approver. |
| Salary / Payroll Payment | None; payroll entitlement/period verification is HR-owned. | Human Resources → Human Resources: employee status, entitlement and payroll period (first). | Finance and Administration → Finance: payroll computation, ledger and payment controls (second). | HR → Finance → configured approver. |
| Salary Advance Request | None; HR owns policy eligibility. | Human Resources → Human Resources: eligibility (first). | Finance and Administration → Finance: affordability and verified repayment schedule/monthly recovery (second). | HR → Finance → configured approver. |
| Allowance Request | The department that owns the recorded duty/activity/entitlement. Resolve against the registered activity owner and the 13-directorate catalogue above; examples include Rangeland Management, Livestock Production, Field Operations, Communications and Media, or Community Mobilisation as applicable. | Human Resources → Human Resources when employment eligibility is required. | Finance and Administration → Finance: rate, budget and payment verification. | Activity-owning department → HR if required → Finance → configured approver. |
| Per Diem Request | The department that owns the approved travel/programme activity and itinerary; resolve from the activity assignment, not applicant selection. | Human Resources → Human Resources only where employee eligibility is required. | Finance and Administration → Finance: applicable rate, budget and calculation. | Travel/activity owner → HR if required → Finance → configured approver. |
| Reimbursement Request | The department that owns the business purpose/activity, resolved from the existing project/activity assignment. | None by default; HR only if the entitlement is employment-based. | Finance and Administration → Finance: receipt, policy, tax, ledger and amount verification. | Activity-owning department → Finance → configured approver. |
| Travel Expense Claim | The department that owns the approved trip/activity and itinerary. | None by default; HR only if required by the entitlement. | Finance and Administration → Finance: eligible costs and reconciliation. | Travel/activity owner → Finance → configured approver. |
| Other Employee Payment | Human Resources owns employment entitlement; otherwise the recorded activity-owning department owns the technical basis. | Human Resources → Human Resources where entitlement applies. | Finance and Administration → Finance: payment, budget and ledger verification. | HR / activity owner → Finance → configured approver. |
| Staff Leave Application / Special Leave alias | The employee's current supervisor/department appointment owns handover and operational coverage. | Human Resources → Human Resources: leave balance, eligibility and policy. | None. | Supervisor's department → HR → configured approver. |
| Leave Extension Request | The employee's current supervisor/department appointment owns revised coverage. | Human Resources → Human Resources: revised balance and eligibility. | None. | Supervisor's department → HR → configured approver. |
| Leave Cancellation Request | The employee's current supervisor/department appointment owns coverage impact. | Human Resources → Human Resources: balance restoration and register update. | None. | Supervisor's department → HR → configured approver. |
| Return from Leave Notice | Supervisor's department confirms resumption only where the current workflow requires it. | Human Resources → Human Resources: return-to-duty register and attendance/payroll reconciliation. | None by default. | HR, with supervisor stage only where configured. |

### 12.3 Assignment resolution rules

1. For employee-specific stages (HR, Finance, supervisor), resolve active office-holders from Employee Register appointments and effective dates. Administrative Profiles is not a source of department assignment.
2. For programme, travel, duty, reimbursement and other technical stages, resolve the responsible department from the existing project/activity/operational assignment and the directorate catalogue above. The applicant cannot choose or override that owner.
3. Where an activity spans departments, each required department becomes a separate ordered stage. The route is generated from the configured field owners; applicants cannot skip or reorder stages.
4. If no authoritative activity owner can be resolved, do not guess from the applicant's free text or invent an appointment. Route to the configured institutional assignment/exception path for allocation before technical completion; retain the application and its original initiator rights.
5. A department stage is assigned to a currently appointed eligible officer or valid office delegate. A role label, department string or Administrative Profile alone does not establish appointment authority.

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
