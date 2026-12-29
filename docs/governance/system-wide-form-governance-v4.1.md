# System-wide form governance — V4.1 design note

**Status:** Owner-directed design specification; documentation only.  
**Date:** 20 December 2026  
**Baseline:** `main` at `671e1443ef885700115e21ad997b800b4c24bcf0`  
**Scope:** Every form and form-like surface, including staff and controlled-document forms. No implementation, migration, approval-path replacement, data rewrite, rules change, merge, or deployment is authorised by this note.

## 1. Binding design constraints

1. IRPA is an institution serving the public. Authority belongs to institutional offices and is exercised by a current appointment holder or valid, scoped, in-date, unrevoked delegate. An individual identity is not an authority source.
2. The initiator retains all rights to their own submission, draft and status history. The initiator does not thereby gain access to other applicants' data or non-owned fields.
3. Existing domain workflows, routing, segregation of duties and one approval record per operation remain unchanged. This work adds a common presentation and field-visibility policy; it does not create a second approval engine or duplicate approval records.
4. Cash Receipt remains on the existing Document Governance path. It is not moved to the generic organisational-application workflow.
5. One versioned form-governance configuration is the source of truth for all form families. Gateway enforcement is authoritative. No per-field confidentiality or ownership rules are to be added to `firestore.rules`.
6. Every newly introduced form or form-like surface defaults to **L2** until explicitly classified. A missing or invalid classification blocks submission and fails the coverage gate; it must not silently become L1.
7. No user identifiers, email addresses, personal names or person-specific shortcuts may be embedded in policy configuration, tests, or client logic. Configuration refers to offices, capacities, stages and field keys.
8. Preserve historical records, UIDs, links, audit events, signatures, approval decisions and source-of-truth collections. No destructive migration or silent rewriting.
9. Web, installed PWA and Android clients use the same Gateway-resolved viewer projection. Client-side hiding is never an access-control boundary.
10. Apply D7: DIO has read-only full-content access throughout, including L3 by office designation; every DIO read is logged; conflicts are rerouted; DIO approves only where configured as the final stage.
11. Apply D8–D9: escalation acknowledgement is due within one business day and completion within two; urgent forms are acknowledged within four business hours and completed within one business day. Business days are Monday–Friday excluding Tanzanian public holidays, maintained by the ED office. Final fallback is the Office of the ED; if that office is applicant or conflicted, fallback is the Board through its designated office. Board Secretary status alone confers no approval authority.
12. Apply D10: in-flight items retain route snapshots unless an explicit migration decision applies; revocations take effect immediately.
13. Apply D16: applicants may raise classification upward only on L1/L2 forms, except Funds Availability; reviewers may escalate with a recorded reason; de-escalation requires the ED office.
14. Apply D17–D18: applicants upload supporting evidence; departments upload their own verification evidence; attachment ownership and masking follow the supported field. A declaration appears once at the end, is scoped and non-blocking, and outstanding declarations are escalated. Final wording is approved by the ED office with HR.
15. Apply D19: approvals queue during outage and resume automatically; alert the ED office after 30 minutes; any manual continuity procedure is ledgered afterwards.
16. D20 withdraws materialized grants, named reviewer, named assignee and declarations blocking archive seal; none may be reintroduced by this design.
17. D21: Firebase Hosting must not publish Firestore rules or indexes; the dedicated confirmed workflow is the sole publisher. This form-governance work does not alter that deployment boundary.
18. D22: one agent owns each workstream; the release/docs workstream does not modify the principles PR (#1438).

### Level vocabulary (proposed common mapping)

| Level | Plain-language label | Meaning | Default reader principle |
|---|---|---|---|
| L1 | Standard | Routine institutional information; limited operational sensitivity | Applicant and the offices needed for the current workflow; broader institutional readers only where the record's purpose permits |
| L2 | Restricted | Financial, personnel, operational, procurement, donor or governance information requiring need-to-know access | Applicant plus the current stage's assigned office/capacity and specifically authorised downstream offices |
| L3 | Highly confidential | Sensitive personal, safeguarding, security, legal, disciplinary, banking credential or similarly high-impact information | Applicant plus the minimum specifically authorised office/capacity; no general department-wide visibility |

D15 is the binding staff-form classification. L1 = Funds Availability, Leave Cancellation and Return from Leave. L2 = all other money, leave and payment forms, bank-detail change, bank verification and the Salary/Payroll Payment form. L3 = medical declaration, medical reimbursement, grievance, safeguarding, disciplinary, confidential personnel investigation and salary records (payroll calculations). A form's classification does not by itself grant every reader access: office designation, stage and field-level policy remain controlling. For non-staff forms, apply the IRPA principles and the common level definitions above; any unresolved high-impact classification is flagged for owner decision.

## 2. System-wide inventory

### Inventory method and evidence limits

The baseline confirms 14 staff-form keys in `src/pages/StaffFormWorkflowSettings.jsx` and `drive-gateway/src/staffFormWorkflowRouter.mjs`; 14 configured controlled-document keys in `src/documents/irpaDocumentTypes.mjs`; category-driven organisational authorisation schemas in `src/authorization/organizationalApplicationRegistry.mjs`; and the reusable initiator review scope recorded in merged PRs #1422 and #1426. The source code and current documentation do not expose a single complete authoritative mapping of every form's physical storage collection and every legacy transition. Where a collection or initiator path is not verified below, it is explicitly marked **NOT VERIFIED — trace before implementation**, not guessed.

Storage references below distinguish the known source module/record family from the exact Firestore collection. The latter must be verified by tracing Gateway writes and reads before any migration.

### A. Employee / Staff Portal — 14 forms

Source/configuration: `src/pages/StaffFormWorkflowSettings.jsx`, `src/pages/EmployeePayments.jsx`, `drive-gateway/src/staffFormWorkflowRouter.mjs`. Workflow policy: configurable ordered stages in Staff Form Workflow Settings. Initiator: the employee/applicant. Storage collection: staff-form workflow request collection and linked employee payment/leave records; **exact collection names and per-form split NOT VERIFIED**.

| Form key | Form | Proposed level | Approval path / initiator | Storage |
|---|---|---:|---|---|
| SALARY_REQUEST | Salary / Payroll Payment form | L2 | Employee → configured staff-form stages → finance/payroll implementation; employee initiates | Staff-form request + payroll record; exact collection NOT VERIFIED |
| SALARY_ADVANCE_REQUEST | Salary Advance Request | L2 | Employee → configured stages → Finance; employee initiates | Staff-form request; exact collection NOT VERIFIED |
| SPECIAL_LOAN_REQUEST | Special Loan Request | L2 | Employee → configured stages → Finance; employee initiates | Staff-form request; exact collection NOT VERIFIED |
| LEAVE_APPLICATION | Staff Leave Application | L2 | Employee → configured supervisor/HR stages; employee initiates | Staff-form request + leave record; exact collection NOT VERIFIED |
| LEAVE_EXTENSION_REQUEST | Leave Extension Request | L2 | Employee → configured supervisor/HR stages; employee initiates | Staff-form request + leave record; exact collection NOT VERIFIED |
| LEAVE_CANCELLATION_REQUEST | Leave Cancellation Request | L1 | Employee → configured supervisor/HR stages; employee initiates | Staff-form request + leave record; exact collection NOT VERIFIED |
| RETURN_FROM_LEAVE_NOTICE | Return from Leave / Resumption Notice | L1 | Employee → configured HR/supervisor stage; employee initiates | Staff-form request + leave record; exact collection NOT VERIFIED |
| ALLOWANCE_REQUEST | Allowance Request | L2 | Employee → configured supervisor/finance stages; employee initiates | Staff-form request/payment record; exact collection NOT VERIFIED |
| PER_DIEM_REQUEST | Per Diem Request | L2 | Employee → configured supervisor/finance stages; employee initiates | Staff-form request/payment record; exact collection NOT VERIFIED |
| REIMBURSEMENT_REQUEST | Reimbursement / Expense Claim (non-medical) | L2 | Employee → configured supervisor/finance stages; employee initiates | Staff-form request/payment record; exact collection NOT VERIFIED |
| TRAVEL_EXPENSE_CLAIM | Travel / Expense Claim | L2 | Employee → configured supervisor/finance stages; employee initiates | Staff-form request/payment record; exact collection NOT VERIFIED |
| EMERGENCY_LOAN_REQUEST | Emergency Loan Request | L2 | Employee → Supervisor → HR (eligibility) → Finance (verified schedule and monthly recovery) → ED office decision; employee initiates. Applicant owns amount, requested repayment period (maximum 60 months) and urgency justification | Staff-form request + loan/payment record; exact collection NOT VERIFIED |
| OTHER_EMPLOYEE_PAYMENT | Other Employee Payment | L2 | Employee → configured supervisor/finance stages; employee initiates | Staff-form request/payment record; exact collection NOT VERIFIED |
| FUNDS_AVAILABILITY_CONFIRMATION | Funds Availability Confirmation | L1 | Applicant Section A (amount, currency, period, programme/activity, justification, supporting reference) → Section B Finance verification → Section C ED office (or any valid delegate); Procurement blocked until Section C is Approved; one approval record | Staff-form request + finance verification record; exact collection NOT VERIFIED |

D15's additional L3 forms (medical declaration, medical reimbursement, grievance, safeguarding, disciplinary and confidential personnel investigation) must also be included in the system-wide inventory even if they are not among these 14 configured staff-form keys. Salary records containing payroll calculations are L3; the Salary/Payroll Payment application form itself is L2.

Funds Availability follows D13 exactly: Section A is applicant-owned (amount, currency, period, programme/activity, justification, supporting reference); Section B is Finance verification; Section C is decided by the ED office or any valid delegate. Procurement remains blocked until Section C is Approved. The applicant cannot submit, overwrite or spoof Finance-owned verification fields. Emergency Loan follows D14 exactly: applicant-owned amount, requested repayment period (maximum 60 months) and urgency justification; HR owns eligibility; Finance owns the verified schedule and monthly recovery; the ED office decides.

### B. Organisational Authorisation — category-driven forms (#1422)

Source/schema: `src/authorization/organizationalApplicationRegistry.mjs`; UI/workflow: Authorisation & Approval category selector and existing AuthorizationWorkflow. Merged #1422 changed the category roller to render category-specific fields and persists them as `applicationDetails`. Initiator: the requesting employee/office through the existing portal. Storage: organisational authorisation request record with `applicationDetails` and existing approval/audit records; **exact collection identifier must be confirmed from Gateway writes before implementation**. Approval path: the existing category-specific central authorisation route and current office/delegation policy; do not substitute a new approval record.

All categories default to L2 unless explicitly classified otherwise. L3 applies to sensitive access/security, risk, HR or personal data fields through field-level policy, without raising the whole request unnecessarily.

| Category / form family | Source file | Proposed level | Initiator and approval path | Storage |
|---|---|---:|---|---|
| Procurement Authorization | registry category schema | L2 | Requesting office → existing procurement review/authorisation → downstream execution | Organisational request; exact collection NOT VERIFIED |
| Procurement Request | registry category schema | L2 | Requesting office → existing procurement approval path | Same |
| RFQ / Supplier Sourcing | registry category schema | L2 | Requesting office → procurement sourcing path; downstream of approved request where required | Same + sourcing records; exact collections NOT VERIFIED |
| Purchase Order Authorization | registry category schema | L2 | Requesting office → existing PO authorisation and separation-of-duties controls | Same + PO record; exact collections NOT VERIFIED |
| Contract / Agreement | registry category schema | L3 | Requesting office → procurement/legal/compliance and existing authoriser | Same + contract record; exact collections NOT VERIFIED |
| Financial Authorization | registry category schema | L2 | Requesting office → existing Finance review/authorisation | Organisational request; exact collection NOT VERIFIED |
| Funds Availability Confirmation | registry category schema | L2 | Applicant office → Finance verification → existing authoriser | Same; Finance-owned values protected |
| Budget / Reallocation | registry category schema | L2 | Requesting office → Finance budget review → existing authoriser | Same + budget record; exact collections NOT VERIFIED |
| Funding / Grant Commitment | registry category schema | L2 | Requesting office → Finance/Grants review → existing authoriser | Same + commitment record; exact collections NOT VERIFIED |
| Payment / Expense Authorization | registry category schema | L2 | Requesting office → Finance review → existing authoriser | Same + payment/expense record; exact collections NOT VERIFIED |
| Travel / Representation | registry category schema | L2 | Applicant/office → existing supervisor/Finance authorisation | Same + travel record; exact collections NOT VERIFIED |
| Asset / Property | registry category schema | L2 | Custodian/requesting office → Finance/asset review → existing authoriser | Same + asset register; exact collections NOT VERIFIED |
| Institutional HR Request | registry category schema | L2 | Requesting office → HR review → existing authoriser | Same + HR record; exact collections NOT VERIFIED |
| Recruitment / Establishment | registry category schema | L3 | Requesting office → HR and required governance/finance review | Same + establishment/recruitment records; exact collections NOT VERIFIED |
| Training / Capacity Development | registry category schema | L2 | Requesting office → HR/Finance review → existing authoriser | Same + training record; exact collections NOT VERIFIED |
| Organisational Assignment | registry category schema | L2 | Requesting office → HR/receiving office → existing authoriser | Same + assignment record; exact collections NOT VERIFIED |
| IT Service Request | registry category schema | L2 | Requesting office/user → IT service workflow | Organisational request + IT ticket; exact collections NOT VERIFIED |
| System / Access Authorization | registry category schema | L3 | Requesting office → system/data owner → security/IT authority under existing access workflow | Same + access grant record; exact collections NOT VERIFIED |
| Equipment / Infrastructure Request | registry category schema | L2 | Requesting office → IT/Procurement/Finance as applicable | Same + asset/procurement record; exact collections NOT VERIFIED |
| Data / Security Exception | registry category schema | L3 | Requesting office → data/security owner → authorised exception decision | Same + exception record; exact collections NOT VERIFIED |
| Programme / Project | registry category schema | L2 | Programme initiator → programme/finance review → existing authoriser | Organisational request + programme record; exact collections NOT VERIFIED |
| Field Operation / Deployment | registry category schema | L2 | Field/programme initiator → operational/HR/Finance review as applicable | Same + deployment record; exact collections NOT VERIFIED |
| GIS / Data Collection | registry category schema | L2 | Programme/field initiator → data custodian/GIS review → existing authoriser | Same + GIS/data records; exact collections NOT VERIFIED |
| Research / Knowledge Activity | registry category schema | L2 | Research initiator → research/ethics/data review as applicable | Same + research records; exact collections NOT VERIFIED |
| Grant / Donor Application | registry category schema | L2 | Grants initiator → programme/Finance/ED office as current route requires | Same + grant opportunity/application records; exact collections NOT VERIFIED |
| Resource Mobilisation | registry category schema | L2 | Grants/Resource Mobilisation initiator → Finance/ED office as current route requires | Same + mobilisation records; exact collections NOT VERIFIED |
| Donor Compliance / Reporting | registry category schema | L2 | Grant owner → Finance/Programme review → existing sign-off | Same + donor report record; exact collections NOT VERIFIED |
| Communication / Media Activity | registry category schema | L1 | Communications initiator → existing content/communications approval | Same + content record; exact collections NOT VERIFIED |
| Publication / Public Information | registry category schema | L1 | Communications/technical author → content and required technical/legal clearance | Same + publication record; exact collections NOT VERIFIED |
| Event / Outreach Activity | registry category schema | L2 | Event initiator → Communications/Programme/Finance review as applicable | Same + event record; exact collections NOT VERIFIED |
| Administrative Request | registry category schema | L2 | Requesting office → Administration/Finance as applicable | Same; exact collection NOT VERIFIED |
| Policy / Institutional Decision | registry category schema | L2 | Office initiator → consultation and competent institutional decision office | Same + policy/decision record; exact collections NOT VERIFIED |
| Risk / Compliance Exception | registry category schema | L3 | Risk owner → DIO/competent control office → authorised decision | Same + risk/exception record; exact collections NOT VERIFIED |
| Report / Publication Approval | registry category schema | L2 | Report owner → technical/Finance/Communications review as applicable | Same + report record; exact collections NOT VERIFIED |
| Records / Document Authorization | registry category schema | L2 | Records custodian/requester → records/governance office | Same + records register; exact collections NOT VERIFIED |
| General Organizational Request | registry category schema | L2 | Employee/office → category resolver → existing competent office | Same; exact collection NOT VERIFIED |
| Emergency / Exception | registry category schema | L2 | Employee/office → current emergency route; emergency status does not bypass authority or audit | Same + exception record; exact collections NOT VERIFIED |

**Owner decisions required:** final L1/L2/L3 for Contract/Agreement, Recruitment/Establishment, System/Access Authorization, Data/Security Exception, Risk/Compliance Exception, and any category with personal, safeguarding, legal, bank or donor-restricted fields; confirm the exact approver offices for each category where the current implementation is not explicit.

### C. Controlled Documents — 14 configured keys

Source/configuration: `src/documents/irpaDocumentTypes.mjs`; UI: `src/documents/IrpaDocumentIssueWorkspace.jsx`; Gateway Document Governance routes and existing document lifecycle APIs. Initiator: eligible applicant/office through the Documents/Finance/Procurement portal; for Cash Receipt, the authorised issuing office directly. Storage: issued-document lifecycle/register collection and linked request/audit/PDF records; exact collection names must be confirmed against Gateway persistence before implementation. Preserve current UID allocation, QR verification, void-only lifecycle, approval workflow and Document Governance classification.

| Document type | Existing configured route / authority | Proposed level | Storage |
|---|---|---:|---|
| Procurement Request | Documents Portal; current Tier 1 / existing authorisation path | L2 | Issued-document/request lifecycle; exact collections NOT VERIFIED |
| Request for Quotation (RFQ) | Procurement Portal downstream of procurement request; existing sourcing path | L2 | Issued-document + sourcing records; exact collections NOT VERIFIED |
| Purchase Order (PO) | Procurement Portal; procurement approver/release controls | L2 | Issued-document + PO records; exact collections NOT VERIFIED |
| Goods/Services Received Note (GRN) | Procurement Portal; procurement receiving workflow | L1 | Issued-document + receiving records; exact collections NOT VERIFIED |
| Delivery Note | Procurement Portal; procurement delivery workflow | L1 | Issued-document + delivery records; exact collections NOT VERIFIED |
| Payment Voucher | Finance Portfolio; existing Finance/authorisation path | L2 | Issued-document + payment records; exact collections NOT VERIFIED |
| Donor Invoice / Fund Request | Finance Portfolio; donor funding workflow | L2 | Issued-document + donor funding records; exact collections NOT VERIFIED |
| Cash Receipt | Finance Portfolio; Cash Receipt issuer/reconciliation controls; stays on Document Governance path | L2 | Issued-document + cash receipt/reconciliation records; exact collections NOT VERIFIED |
| INVOICE | Finance Portfolio; Finance-director authority / existing invoice path | L2 | Issued-document + funder invoice records; exact collections NOT VERIFIED |
| Donor Invoice (legacy type/key) | Documents Portal; donor invoice signatory path; retain historical key and references | L2 | Issued-document + donor invoice records; exact collections NOT VERIFIED |
| Expense Claim / Travel Authorisation | Finance Portfolio; existing Finance path | L2 | Issued-document + expense/travel records; exact collections NOT VERIFIED |
| Cash Imprest Voucher (`PETTY_CASH_IMPREST_VOUCHER`, legacy key retained) | Finance Portfolio; existing Finance path | L2 | Issued-document + imprest/retirement records; exact collections NOT VERIFIED |
| Petty Cash Voucher (`PETTY_CASH_VOUCHER`, independent form) | Finance Portfolio; existing Finance path | L2 | Issued-document + petty-cash expense records; exact collection NOT VERIFIED |
| Donor Financial Report | Finance Portfolio; existing Finance/donor reporting path | L2 | Issued-document + donor reporting records; exact collections NOT VERIFIED |
| Document Register | Read-only register/inbox, not an issue form | L2 | Existing document register/read model; exact collection NOT VERIFIED |

The registry contains **16 configured keys** after restoration of the independent Petty Cash Voucher (including the separately controlled Staff Application and read-only Document Register keys). The earlier 13-type summary is inaccurate. Both `DONOR_INVOICE_FUND_REQUEST` and `DONOR_INVOICE` exist alongside `INVOICE`; preserve all keys and historical references. Confirm whether the product's canonical user-facing inventory should display both donor invoice keys separately or present one as a legacy/internal compatibility key. Never delete or rewrite historical UIDs to resolve the display issue.

**Owner decision required:** displayed label and level for the legacy `DONOR_INVOICE` key; confirm whether GRN and Delivery Note should remain L1 given supplier/recipient and operational data. Cash Receipt remains L2 on Document Governance.

### D. Finance, procurement, grants and institutional records beyond the document registry

D15 L3 staff-related forms and records not represented among the 14 configured staff-form keys must still be inventoried: medical declaration, medical reimbursement, grievance, safeguarding, disciplinary, confidential personnel investigation and salary records containing payroll calculations. Their initiating office, storage collection and current route must be traced; do not omit them because they are not among the 14 staff-form settings keys.

The following are distinct form-like surfaces or transaction-entry surfaces, not safely reducible to the 14 staff forms or 13 document keys. They require explicit inventory coverage and a Gateway policy binding even where their current workflow is not a conventional approval form.

| Surface / record family | Known source area / file | Initiator and approval path | Proposed level | Storage |
|---|---|---|---:|---|
| Finance journals / journal entries | Finance Portfolio; exact form component NOT VERIFIED | Finance preparer → existing journal review/posting controls | L2 | Finance journal collection NOT VERIFIED |
| General ledger adjustments | Finance Portfolio; exact form component NOT VERIFIED | Finance preparer → authorised reviewer/poster | L2 | Ledger/adjustment collection NOT VERIFIED |
| Supplier payments / payment execution | Finance Portfolio; `drive-gateway/src/index.js` finance approval routing | Payment initiator → existing Finance approval and release path | L2 | Payment records NOT VERIFIED |
| Expense entry / reimbursement records outside staff workflow | Finance Portfolio; exact form component NOT VERIFIED | Claimant/preparer → Finance review | L2 | Expense collection NOT VERIFIED |
| Donor/funder master records | Finance/Grants; exact form component NOT VERIFIED | Authorised Finance/Grants custodian → existing master-data controls | L2 | Donor/funder collection NOT VERIFIED |
| Donor agreements and grant conditions | Grants/Finance; exact form component NOT VERIFIED | Grants/Finance custodian → competent office review | L3 where restricted terms or personal data exist; otherwise L2 | Grant/agreement collection NOT VERIFIED |
| Budget creation, revision and reallocation | Finance Portfolio and organisational category forms | Budget owner → Finance review → existing authoriser | L2 | Budget collection NOT VERIFIED |
| Funding availability / commitment ledger | Finance Portfolio and category form | Finance-owned entry/verification; request initiator supplies only request inputs | L2 | Commitment/availability collection NOT VERIFIED |
| Procurement supplier registration / evaluation | Procurement Portal | Procurement initiator → existing sourcing/evaluation controls | L2 | Supplier/evaluation collections NOT VERIFIED |
| Goods receipt, inspection and asset intake | Procurement/Assets | Receiving officer → inspection/custody controls | L2 | Receiving/asset collections NOT VERIFIED |
| Asset allocation, transfer, disposal and write-off | Asset/Administration/Finance | Custodian/requester → asset/Finance approval | L2 | Asset register collection NOT VERIFIED |
| Grant opportunity / funding intelligence intake | Grants Intelligence | Grants/Resource Mobilisation initiator → existing review/curation | L1 for public opportunities; L2 for internal assessments | Opportunity collection NOT VERIFIED |
| Grant application and donor reporting workspaces | Grants Intelligence / Finance | Grant lead → Programme/Finance/authorised sign-off | L2 | Grant/report collections NOT VERIFIED |

**Owner decisions required:** final levels for bank account/payment details, donor restricted records, journal adjustments, legal grant terms and supplier due-diligence attachments. Do not infer that a form is L1 merely because it is an internal staff-only screen.

### E. Signature and signing surfaces

| Surface | Source area / file | Initiator and path | Proposed level | Storage |
|---|---|---|---:|---|
| Signature request / envelope creation | Signature Platform; `src/pages/SignaturePlatform.jsx`, Gateway signing routes | Document owner/authorised initiator → configured signer assignment → existing sign/complete lifecycle | L2; L3 when source document is L3 | Signature envelope/field/audit collections; exact collection names NOT VERIFIED |
| Signature field assignment / signer setup | Signature Platform / Signing Workspace | Envelope initiator → authorised field assignment; signer authority unchanged | L2 | Signature envelope fields; exact collection names NOT VERIFIED |
| Email-link signing / signer response | Gateway email-link signing routes | Named/verified signer → existing signature verification and finalisation | Same level as envelope, minimum L2 | Signing events/audit records; exact collection names NOT VERIFIED |
| ED stamp placement / application | Signing Workspace and ED Administrative Profile | Current ED office authority only, under existing stamp access control | L3 | Stamp asset/version and immutable audit records; exact collection names NOT VERIFIED |
| Signing recovery / access request | Signature recovery routes | Signer/document custodian → existing recovery authority and audit | L2 or source document level | Recovery access events; exact collection names NOT VERIFIED |

Existing signing authority, signatures, hashes, certificates, email-link signing paths and finalisation semantics stay unchanged. **Owner decision required:** whether the request envelope inherits the source document's level automatically (recommended) and the narrow L3 field/attachment policy.

### F. Meeting, Board and governance surfaces

| Surface | Source area / file | Initiator and path | Proposed level | Storage |
|---|---|---|---:|---|
| Meeting creation / scheduling | Meeting Portal / Meeting Room | Authorised meeting office → existing meeting governance | L2 | Meeting collection NOT VERIFIED |
| Agenda item / paper submission | Meeting Portal / Board papers | Meeting/Board participant or office → meeting secretary/competent office → meeting agenda process | L2; L3 for restricted papers | Meeting/paper collections NOT VERIFIED |
| Board paper upload / review / circulation | Meeting Room / working documents | Authorised paper owner → meeting review/circulation controls | L2/L3 by paper | Meeting working-document storage NOT VERIFIED |
| Minutes / resolutions / action records | Meeting records / `functions/meetingRecords.js` | Secretary/recording office → meeting review and approval | L2; L3 for closed/confidential sessions | Meeting records collection (exact name NOT VERIFIED) |
| Attendance / participant registration | Meeting Portal / attendance register | Meeting administrator or participant → existing attendance controls | L2 | Attendance collection NOT VERIFIED |
| Meeting assessment / comment / clarification | `src/pages/MeetingRoom.jsx` | Authorised meeting participant → existing meeting record review | L2/L3 inherited from paper | Review/comment records NOT VERIFIED |
| Board decision / resolution action | Board governance workspace | Board/competent office → valid institutional decision and recorded resolution | L2; L3 for confidential matters | Board decision/action records NOT VERIFIED |
| Risk register / policy / strategic plan submissions | Governance & Administration category and relevant portals | Office owner → competent institutional review/approval | L2/L3 by risk | Risk/policy collections NOT VERIFIED |

Board Secretary access remains governed by the Board Secretary office and its records function; joint occupancy with ED does not transfer ED authority. **Owner decision required:** final levels for closed Board papers, disciplinary matters, legal advice, safeguarding and confidential Board sessions.

### G. Other discovered or likely form-like surfaces requiring closure

These surfaces are included to prevent the inventory from being limited to conventional approval forms. Their exact create/edit screens, collections and transition paths must be traced.

| Surface | Known area | Initiator / path | Proposed level | Storage |
|---|---|---|---:|---|
| Cross-portal information-access request | Generic portal workflow entry / access request | Requesting user → data/portal owner → existing access-grant process | L2; L3 if data scope is L3 | Access request/grant records NOT VERIFIED |
| Portal/service/access provisioning request | IT Operations / System Access Authorization | Requesting office → IT/data owner → existing access workflow | L3 | Access request/grant records NOT VERIFIED |
| Research data collection / field upload | Research, Statistics and Knowledge; GIS Mapping | Research/field initiator → existing research/data governance | L2; L3 for personal/sensitive subject data | Research/GIS collections NOT VERIFIED |
| GIS feature / dataset submission | GIS Mapping | Field/GIS contributor → data custodian review | L2; L3 where coordinates identify vulnerable people/assets | GIS collections NOT VERIFIED |
| Communications content / social post / publication draft | Communication & Media / Social Studio | Communications author → existing editorial/technical clearance | L1 draft public content; L2 internal; L3 embargoed/sensitive | Content collections NOT VERIFIED |
| Grant crawler / opportunity curation | Grants Intelligence | System-generated or Grants editor → human curation/approval as configured | L1 public source; L2 internal assessment | Opportunity records NOT VERIFIED |
| Report, policy, strategic-plan and risk-register entry | Reports / Policies / Risk Register | Responsible office → competent review/approval | L2; L3 for restricted content | Domain collections NOT VERIFIED |
| Upload / attachment intake and metadata classification | Shared upload/document workflows | Applicant or authorised custodian → parent workflow's existing path | Inherit parent form level; never lower than parent | Storage metadata and object store mapping NOT VERIFIED |
| Profile declarations / conflict-of-interest / compliance declarations | HR/governance profile workflows; exact UI NOT VERIFIED | Declarant → designated review office | L3 | Declaration records NOT VERIFIED |
| Outage/emergency recovery submission | Gateway recovery / operational continuity | Current office holder/delegate → existing emergency recovery controls and audit | L2; L3 for security credentials/evidence | Recovery records NOT VERIFIED |

This is a complete *identified-surface register* from the current reviewed source set, not proof that no other form exists. The implementation gate must generate a source-derived classification coverage report across routes/components, Gateway endpoints, schemas and persistence writers. Any additional create/edit/submit surface discovered by that scan must be added before the coverage report can pass.

## 3. One versioned Gateway form-governance configuration

### 3.1 Configuration contract

Introduce one versioned, server-owned configuration registry (conceptual name: `formGovernanceConfig`) consumed by Gateway policy. It is one configuration system, not one policy file per domain. Each form definition contains:

- stable `formType` and `schemaVersion`;
- `classificationLevel` = L1/L2/L3 (mandatory; unknown types resolve to L2 and are blocked from submit until registered);
- field descriptors keyed by stable schema field key;
- `ownerOffice` for each field (institutional office, not person);
- `applicantVisibility` = editable / read-only / masked / omitted;
- `stageReaders` as office/capacity + workflow stage, not named people;
- `classification` at form and field level;
- `applicantEditable` boolean and server-owned/computed flag;
- allowed output policy for review, draft PDF/print, QR resolution, notification and search projections;
- effective version, effective date and supersession metadata.

The configuration is versioned and immutable once effective. A change creates a new version with an effective boundary; in-flight submissions retain the configuration version and ownership/reader snapshot captured at submission (D10). Revocation or office/appointment changes affect future access checks immediately; they do not rewrite historical approval events.

### 3.2 Gateway enforcement

1. Resolve identity, current office/capacity, appointment/delegation, workflow stage and record classification server-side.
2. Resolve the requested form type and effective config version.
3. Reject unknown form types for submission; classify them L2 for safe display and emit a coverage failure.
4. Build a field-level projection for the requesting viewer. Do not send masked/omitted values, hidden keys, or placeholder values to the browser.
5. On write, accept only applicant-owned editable keys. Ignore/reject attempts to submit office-owned, computed, approval, audit, classification or stage fields. Never trust a client-supplied classification or owner.
6. Resolve stage readers from current valid office appointment/delegation and the existing workflow assignment. Do not broaden access to every employee in an office where the stage is assigned to a narrower capacity.
7. Apply the same projection to review JSON, draft PDF, print, QR resolution, notifications, search results, exports and mobile responses.
8. Record access to L2/L3 fields and denied attempts in the existing audit model; preserve one approval record per operation.
9. Keep Firestore rules free of per-field classification policy. Existing rules remain coarse collection/record access controls and must not be weakened to compensate for Gateway projection.
10. Gateway policy must fail closed if config is absent, malformed, version-mismatched, or a field lacks an owner/classification.

### 3.3 Ownership and visibility model

| Field ownership | Applicant pre-submit | Assigned current-stage office | Other offices | Applicant write |
|---|---|---|---|---|
| Applicant-owned | Visible; editable until submit | Visible only when stage requires it | Hidden unless later workflow stage needs it | Allowed before submit |
| Office-owned / verification | Label and “completed by responsible office” indicator; value hidden until explicitly releasable | Visible/editable only to owning office at its stage | Hidden until stage grants visibility | Denied |
| Computed / ledger / approval / audit | No value; explanatory label only if useful | Visible to office with stage responsibility | Hidden by default | Denied |
| Restricted attachment | Show filename/type only if applicant is entitled to know it is attached; no preview of restricted content | Reader access only if stage and classification permit | Hidden | Applicant may upload only to applicant-owned attachment slot |
| Masked / omitted | No key and no value in payload | Returned only to authorised reader projection | No key and no value | Denied |

## 4. Common applicant pre-submission review (#1426) — required behaviour

Merged #1426 provides the reusable full-form review dialog and draft-only QR for selected initiator workflows. V4.1 expands it to every form/form-like initiator workflow, including staff forms, Finance/Procurement transaction entry, signatures, meeting/Board submissions and other identified surfaces. The review is a projection, not a raw form dump.

### 4.1 Required review layout

Every review opens with:

- **Level badge:** “L1 — Standard”, “L2 — Restricted” or “L3 — Highly confidential”.
- **Plain-language explanation:** one concise sentence explaining why access is limited and that only the applicant and offices required for the current workflow will see the information.
- **“Who will see my information” panel:** lists institutional offices and workflow stages, not names or emails. Show current-stage readers and later-stage readers only to the extent permitted by the policy. Explain that assignment is to an office/capacity and a valid holder/delegate acts for that office.
- **Route banner:** “Your request will go to [office/stage] next”; identify the next institutional office, not a person. If route resolution is incomplete, show “Route not yet confirmed” and disable submission.
- **Locked-field labels:** identify office-owned or system-generated fields as “Completed by [office]” or “System-generated”; never show their masked values.
- **Applicant-only validation:** show validation errors for fields the applicant owns and may correct. Do not disclose validation state, values or internal notes for masked fields.
- **No masked values:** masked/omitted field keys and values must be absent from the Gateway review payload, not merely CSS-hidden or replaced with a blank string.
- **Edit and confirm:** return to the same source form without losing applicant entries; confirmation submits through the original workflow and existing approval record path.

### 4.2 L1/L2/L3 review differences

The applicant may select a higher confidentiality level on L1/L2 forms, except Funds Availability, but cannot lower the assigned level. A reviewer may raise the level with a recorded reason. De-escalation requires the ED office. DIO's D7 read-only full-content oversight is by office designation, includes L3, and every read is logged; it does not grant DIO write or applicant-edit rights.

| Element | L1 — Standard | L2 — Restricted | L3 — Highly confidential |
|---|---|---|---|
| Badge and explanation | Always visible; standard explanation | Always visible; explain need-to-know restriction | Always visible; explicitly state highly restricted handling |
| “Who will see” | Applicant + offices required for route; do not imply public visibility | Enumerate only permitted office/stage groups; warn that access is restricted | Minimum authorised offices/capacities only; no broad department or general approver list |
| Route banner | Next office/stage | Next office/stage; avoid revealing restricted downstream details | Show only the next authorised office; hide sensitive route notes |
| Applicant-owned fields | Values visible/editable | Values visible/editable | Values visible/editable, with privacy reminder |
| Office-owned fields | Locked label; value omitted until releasable | Locked label; value omitted | Locked label; value omitted; no indication of hidden content beyond the field label where even existence is sensitive |
| Validation | Applicant-owned errors only | Applicant-owned errors only | Applicant-owned errors only; no sensitive internal validation detail |
| Attachments | Applicant's own attachments previewed | Applicant's own attachments; restricted metadata only where allowed | No preview of any field/attachment not explicitly applicant-visible |
| Draft PDF / print | Same L1 viewer projection | Same L2 viewer projection | Same L3 viewer projection |
| QR | Opaque draft reference only; authenticated resolution | Same, with L2 viewer projection | Same, with L3 viewer projection and no unauthenticated metadata |

### 4.3 Draft QR, PDF and print

- The draft QR encodes only a random/opaque draft reference. It must not encode a UID, applicant name, email, form values, classification, storage path, or a reusable bearer token.
- Resolving the draft reference requires authentication and a fresh Gateway authorisation decision. The reference alone grants no access.
- QR resolution returns the requesting viewer's current projection. The applicant sees their own permitted view; an authorised reviewer sees their stage projection; an unrelated/unauthenticated viewer receives no form metadata or values.
- Draft QR must not claim issued-document verification. Final issued-document QR remains on the existing verification path and is not repurposed.
- Draft PDF and print are generated from the same viewer projection as the review dialog. Never generate a full-data PDF and rely on browser redaction.
- PDF/print headers identify the classification level and “DRAFT — NOT SUBMITTED” state. Preserve approved IRPA letterhead and existing final-document layout; draft-only marking must not leak into final issued documents.
- QR reference expiry/revocation and access logging are Gateway responsibilities. A copied QR must not bypass current appointment/delegation or stage checks.

### 4.4 Client coverage

Web, PWA and Android clients must call the same Gateway review/projection and submit endpoints. They must not maintain separate field-level visibility tables. Offline drafts may store only applicant-owned draft fields encrypted under the existing client storage model; they must not cache stage-reader values or office-owned masked fields. On reconnect, the client must refresh the configuration version and projection before submit. A stale configuration version requires a fresh review, not silent submission.

## 5. Domain rollout plan in D11 order

D11 fixes the pilot order: **Document Governance → Finance → staff forms → signing → rest**. Procurement, category-driven organisational authorisation, meeting/Board, grants, research, GIS, communications and other domains fall within “rest” unless a later owner decision changes the sequence. Do not substitute a newly proposed dependency order. Each domain must pass its own inventory, parity, tests and rollback gate before the next domain is cut over.

| Order / domain | Must change: frontend form + review | Gateway route / policy | PDF / QR / print | Notifications / search | Must stay unchanged | Required tests | Rollback |
|---|---|---|---|---|---|---|---|
| 1. Document Governance (including INVOICE and Cash Receipt) | Add level badge, review panel and field ownership projection to every document form; include register read-only view | Bind all 14 document keys; Cash Receipt stays on this path; preserve current issue/authorisation/reconciliation rules | Draft viewer projection only; draft QR opaque/authenticated; final UID/QR/verification unchanged | Filter inbox alerts and search by viewer projection; no masked snippets | UID sequence, one approval record, void semantics, QR verification, Cash Receipt direct issuer/reconciliation path | Every document key × L1/L2/L3; Cash Receipt path; PDF/QR viewer projection; final issuance regression | Disable new projection version only after safe prior config is retained; restore prior Gateway config; do not disable existing Document Governance or revert data |
| 2. Finance journals, payments, expenses, donor/funder, budgets and commitments | Classify each transaction entry and distinguish applicant fields from Finance-owned ledger/approval fields | Apply config to Finance create/read/update/export routes; enforce Finance-owned verification fields | Draft reports/PDFs use viewer projection; issued vouchers/invoices remain current layout | Recipient-specific alerts and filtered Finance search | Existing Finance approval, posting, reconciliation, SoD and audit | Ledger fields rejected from applicant payload; payment/expense route parity; donor/commitment access | Per-domain config rollback; preserve transaction and audit records |
| 3. Staff / Employee forms (14) | Apply exact D15 field matrix; common review; Emergency Loan sequence and Funds Availability field ownership | Bind all 14 form keys and staff-form router; preserve configured stages and existing staff workflow | Viewer-specific draft print/PDF/QR | Applicant and stage-specific alerts; search restricted by staff record/field policy | Existing staff workflow transitions, employee rights and one approval record | All 14 keys; D15 field-by-field; employee self-access; office-owned finance fields; emergency loan | Restore prior staff projection config; preserve submitted staff requests and stage history |
| 4. Signature requests and Signing Workspace | Review source document level, signers, fields and envelope metadata; inherit source classification | Gateway projection on envelope create/read, signer assignment, email-link and recovery paths | Draft envelope PDF and preview by viewer; QR never grants signer access | Signer notifications contain only permitted metadata; search inherits envelope/source level | Signature authority, email-link signing, hashes, certificates, signature audit and finalisation | Signer vs initiator vs office projections; email-link regressions; source-level inheritance; no token leak | Revert projection config only; preserve envelope, signature and certificate state |
| 5. Procurement (within “rest”; after signing) | Add badges/review to procurement request, RFQ, PO, supplier/evaluation, receipt and delivery surfaces | Bind procurement request and downstream execution routes; preserve PO authority, sourcing and receiving separation | Draft PO/RFQ/GRN/DN projection; issued artifacts unchanged | Procurement inbox/search filtered by office/stage | Existing approved Procurement Request → downstream RFQ/PO process and SoD | Approved request linkage, no duplicate request, PO release, supplier data visibility | Restore prior projection config; do not roll back procurement decisions or delete issued records |
| 6. Organisational Authorisation (#1422; within “rest”) | Bind category selector and every category schema; show only viewer-visible `applicationDetails` | Gateway policy for category-driven requests; preserve central route and one approval record | Draft PDF/QR by viewer; no raw applicationDetails leak | Office/stage-specific inbox and search | Existing category form schemas, source linkage, approval transitions | Every category and field; category switch; applicant write whitelist; stage reader parity | Restore prior config; keep existing request records and workflow |
| 7. Meeting and Board forms (within “rest”) | Review meeting create, agenda, papers, attendance, minutes, resolutions, comments and actions | Meeting Gateway/Functions routes enforce office, participant, stage and classification | Draft papers/minutes viewer projection; final approved record integrity unchanged | Participant/office-specific notifications and meeting search | Meeting lifecycle, quorum, votes, minutes/resolution integrity and Board Secretary office boundary | Closed session L3; participant vs nonparticipant; Board Secretary vs ED authority; paper attachments | Restore meeting projection version; preserve meetings, votes, minutes and audit |
| 8. Grants, research, GIS, communications, reports, policies, risk and other forms (within “rest”) | Add common review to every discovered create/edit/submit surface; inherit attachment and source-data level | Bind all Gateway endpoints and server-generated submissions; classify newly found types L2 by default | Viewer-specific preview/print/export; no public QR leakage | Filter notifications, global search and exports using same projection | Domain data schemas, source ownership, approval and publication controls | Route discovery coverage; data-subject/coordinate sensitivity; search and notification non-disclosure | Domain-scoped config rollback; preserve submitted records and source evidence |

**In-flight work:** before each cutover, snapshot the current route, approver/stage, approval record ID, config version, field ownership, reader set and current state. Existing in-flight items retain their captured route and single approval record; no silent re-routing, duplication or conversion. If parity cannot be proven, leave the domain on its current path.

## 6. Test plan additions (mandatory release gates)

1. **Review coverage:** pre-submission review renders for every form key and every category/form family at L1, L2 and L3. Include staff, organisational categories, all document types, Cash Receipt, Finance/Procurement, signature, meeting/Board and other discovered surfaces.
2. **Masked-field payload absence:** assert masked and omitted keys and values are absent from the Gateway response body, nested objects, arrays, PDF data model, notification payload, search snippets and QR resolution response.
3. **Viewer-specific QR:** applicant, authorised current-stage office, later-stage office, unrelated authenticated user and unauthenticated user resolve the same opaque draft reference to the correct independent projection. Unauthenticated requests expose no metadata. Revoked/expired delegation immediately removes access.
4. **Applicant write ownership:** applicant cannot submit or overwrite office-owned, computed, approval, audit, classification, stage, reader or ledger fields. Server rejects or strips attempts with an auditable result; no client-side-only enforcement.
5. **Legacy compatibility:** legacy forms and historical records continue to load, edit where previously permitted, complete, print and search through their existing workflows. Historical UIDs, approval records, signatures and references remain intact.
6. **Universal badge:** every form/form-like surface shows a classification badge before submit, including read-only or system-generated forms where a badge is meaningful.
7. **Classification coverage:** a source-derived inventory test fails CI if any form route, schema, category, submit endpoint, document type, create/edit surface or server-generated form has no explicit classification or defaults without a visible L2 registration entry. New forms default to L2 and cannot submit until the registry is complete.
8. **Office and delegation:** current appointment holder, valid delegate, alternate office, succession, expiry, revocation, absence and role-change cases. No unavailable person can block finalisation where a valid successor/delegate exists.
9. **One approval record:** no review, preview, QR, notification, migration or retry creates a duplicate approval record or a second approval workflow.
10. **Workflow preservation:** existing transition order, decision authority, requester/approver/implementer separation, self-approval prevention and domain-specific controls remain unchanged.
11. **PDF/print parity:** PDF and print output exactly match the requesting viewer's review projection; test direct download and browser print, including PWA and Android.
12. **Notifications and search:** no masked values in email/push/in-app alerts, search result titles/snippets, autocomplete, exports, analytics or audit views for unauthorised viewers.
13. **Attachment security:** L1/L2/L3 attachment visibility, metadata-only states, signed URLs, expiry and download authorization; no direct object-store URL bypass.
14. **Client parity:** web, PWA, Android, offline draft and reconnect behaviour use the same Gateway policy/version.
15. **Fail closed:** missing config, unknown form, missing field owner, stale version, Gateway outage, partial route resolution and malformed policy cannot disclose data or submit a record.
16. **Rollback and recovery:** domain-specific config rollback, idempotent retry, preserved in-flight snapshots and audit continuity.
17. **No per-field Firestore rules:** static regression test rejects field-specific classification/ownership policy in `firestore.rules`; coarse collection-level rules remain separate.
18. **Free-tier constraint:** no paid infrastructure, new billable service or Cloud Functions dependency introduced by this design.

## 7. Rollback and operational safeguards

- Roll back only the affected domain's form-governance configuration version and Gateway projection release. Do not roll back or rewrite business records, approval records, signatures, document UIDs, posted journals or issued documents.
- Keep the previous immutable config version available for controlled rollback; record who/which office authorised the rollback, reason, effective time and affected domain.
- If Gateway cannot resolve policy, stop disclosure and submission for the affected form; do not fall back to unrestricted client data.
- During an outage, approvals queue and resume automatically under D19. Alert the ED office after 30 minutes. If manual continuity is necessary, ledger every action afterwards. Preserve applicant-owned local draft data only; do not queue or cache restricted reviewer values. Revalidate current authority, config version and route on recovery.
- Maintain in-flight snapshots and idempotent recovery. No workflow may create a second approval record after retry.
- Roll out by domain in the D11 order, with a stop/go evidence pack for each domain. Do not migrate an in-flight domain without the separate owner decision required by D10.
- All rollback controls must operate within the existing free-tier architecture and must not require paid infrastructure.

## 8. Open owner decisions

1. Confirm the cross-system L1/L2/L3 classification of non-staff forms where this note flags an owner decision, including legal agreements, recruitment, system access, security exceptions, risk/compliance, bank/payment details, donor-restricted records, closed Board papers, safeguarding and supplier/recipient data.
2. Confirm whether the two donor invoice keys remain separately selectable or one is only a legacy/internal key; preserve both keys and historical references until explicitly decided.
3. Confirm exact storage collection identifiers and every legacy approval transition for all rows marked NOT VERIFIED. This requires code-level trace before implementation; this design note does not guess collection names.
4. Confirm the precise field-level mapping of D15 categories to actual form schema fields during implementation; the level decisions themselves are binding and are not open for reclassification by implementers.

## 9. Decision Register — append-only entries D23–D25

The canonical Decision Register is created at `docs/governance/decision-register.md` in this documentation branch, using the owner's exact D1–D22 wording supplied on 20 December 2026 and appending D23–D25 as v1.0 entries. No earlier entry is overwritten, renumbered or reinterpreted. The deciding office for D23–D25 is **Owner**.

| ID | Date | Version | Deciding office | Decision | Supersedes |
|---|---|---|---|---|---|
| D23 | 20 December 2026 | 1.0 | Owner | The form-governance inventory is system-wide. It includes the 14 staff forms, category-driven organisational authorisation forms, all document requests and document types including INVOICE and Cash Receipt, Finance journals/payments/expenses/donor-funder/budget/funding/commitment surfaces, procurement forms, signature requests, meeting/Board forms and every other form-like surface found. Each entry records source file, storage collection, initiator, approval path and L1/L2/L3 classification. D15 governs staff-form classification; IRPA principles govern other forms. Any new/unclassified form defaults to L2 and must be registered before submission. | Supersedes the earlier staff-forms-only inventory scope and any exclusion of document forms. |
| D24 | 20 December 2026 | 1.0 | Owner | A single versioned form-governance configuration is authoritative for every form type and is enforced by Gateway. It defines field-owning office, applicant visibility/editability, stage readers and confidentiality level. Per-field ownership/classification rules are not to be added to `firestore.rules`. Existing approval workflows and the single approval record per operation remain unchanged. Cash Receipt remains on the Document Governance path. | Supersedes the earlier staff-forms-only configuration scope and any exclusion of document forms; does not supersede existing domain approval workflows. |
| D25 | 20 December 2026 | 1.0 | Owner | The reusable #1426 applicant pre-submission review applies to every initiator workflow across web, PWA and Android. It must show the level badge and plain-language explanation, “Who will see my information” panel, route banner and locked-field labels; applicant validation is limited to applicant-owned fields; masked values and keys are absent from payloads. Draft QR contains only an opaque reference resolved after authentication to the viewer's own projection. Draft PDF and print show only that viewer's projection. The D11 domain rollout plan and mandatory coverage/security/compatibility tests in this note are required before implementation. | Supersedes the earlier #1426 exclusion of independent CRUD, registration, meeting, research-data and upload forms from common pre-submission review, to the extent those surfaces initiate or submit form-like records. |

**Register integrity:** D1–D22 are transcribed exactly from the owner-provided text; D23–D25 are v1.0 append-only entries. Do not edit or renumber prior decisions. The canonical register file is committed alongside this note.

## 10. Implementation status

This file is a design specification only. No code, Firestore rules, Gateway configuration, workflows, approval records, production data, feature flags, or deployments are changed by this note. Inventory rows marked NOT VERIFIED remain explicit implementation blockers. D23–D25 are appended to the canonical register on this documentation branch; no production configuration or workflow has been changed.
