# IRPA-DBGS Go-Live Assurance — December 2026

**Owner decision:** D49 v1.0, 22 December 2026  
**Deadline:** 30 December 2026  
**Baseline main SHA:** `b8889ec97d1ee7aaf58240e8fff85c0122c7415a`  
**Baseline consolidated register:** [Run #51005879371](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51005879371) — completed `success`, event `push`, head SHA exactly matches the baseline SHA above. This is regression baseline evidence only, not acceptance of the requirements in this document.  
**Scope:** Repository code, tests, CI and code deployment only. Emulator and fixture accounts only. No production login, authenticated production checks, console access, external agents, or out-of-repository changes. Do not modify the D38 Data Environment Gate. Do not weaken checks or guards.  
**Status vocabulary:** PASS, FAIL, NOT BUILT, NOT VERIFIED. Untested requirements start as NOT VERIFIED. PASS requires a named test, run URL and commit SHA. FAIL requires a named failing test and run URL. No inferred pass.

## 1. System forms — inventory and acceptance evidence

The repository's V4.1 inventory identifies 14 staff-form keys in `src/pages/StaffFormWorkflowSettings.jsx` and `drive-gateway/src/staffFormWorkflowRouter.mjs`. D15 classifications below are copied from the V4.1 policy: L1 = Funds Availability Confirmation, Leave Cancellation and Return from Leave; L2 = other money, leave and payment forms; L3 = medical declaration, medical reimbursement, grievance, safeguarding, disciplinary and confidential personnel investigation; salary records containing payroll calculations are L3 while the Salary/Payroll Payment application form is L2. Special Leave is present in the executable registry but is not one of the 14 baseline keys; it is a separate `SPECIAL_LEAVE_FORM` key, not evidence of an independently approved new business form. Treat it as an added alias/variant requiring owner confirmation and regression coverage, not as an expansion of D39.

| Form | Portal | Initiator | Authorising office / officer | D15 level | Signature requirement | Acceptance status | Test / run / SHA |
|---|---|---|---|---|---|---|---|
| Salary / Payroll Payment (`SALARY_REQUEST`) | Employee Payments | Employee | Configured staff-form route; Finance/payroll stage | L2 application; L3 payroll calculation records | Declaration determines internal/external | NOT VERIFIED | Pending |
| Salary Advance Request (`SALARY_ADVANCE_REQUEST`) | Employee Payments | Employee | Configured staff-form route; Finance | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Special Loan Request (`SPECIAL_LOAN_REQUEST`) | Employee Payments | Employee | Configured stages; HR/Finance as configured | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Staff Leave Application (`LEAVE_APPLICATION`) | Employee Payments | Employee | Configured supervisor / HR stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Leave Extension Request (`LEAVE_EXTENSION_REQUEST`) | Employee Payments | Employee | Configured supervisor / HR stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Leave Cancellation Request (`LEAVE_CANCELLATION_REQUEST`) | Employee Payments | Employee | Configured supervisor / HR stages | L1 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Return from Leave / Resumption Notice (`RETURN_FROM_LEAVE_NOTICE`) | Employee Payments | Employee | Configured HR / supervisor stage | L1 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Allowance Request (`ALLOWANCE_REQUEST`) | Employee Payments | Employee | Configured supervisor / Finance stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Per Diem Request (`PER_DIEM_REQUEST`) | Employee Payments | Employee | Configured supervisor / Finance stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Reimbursement / Expense Claim (`REIMBURSEMENT_REQUEST`) | Employee Payments | Employee | Configured supervisor / Finance stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Travel / Expense Claim (`TRAVEL_EXPENSE_CLAIM`) | Employee Payments | Employee | Configured supervisor / Finance stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Emergency Loan Request (`EMERGENCY_LOAN_REQUEST`) | Employee Payments | Employee | Supervisor → HR eligibility → Finance schedule → ED office decision | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Other Employee Payment (`OTHER_EMPLOYEE_PAYMENT`) | Employee Payments | Employee | Configured supervisor / Finance stages | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Funds Availability Confirmation (`FUNDS_AVAILABILITY_CONFIRMATION`) | Employee Payments | Employee; Finance completes Finance-owned verification | Finance verification → ED office / valid delegate | L1 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Special Leave Form (`SPECIAL_LEAVE_FORM`) | Employee Payments | Employee | Reuses Leave Application workflow; supervisor / HR stages | L2 under D15's other leave-form classification | Declaration determines internal/external | NOT VERIFIED | Pending |
| Medical Declaration | Restricted staff workflow | Employee / authorised initiator | Designated HR / authorised office | L3 | Per approved form declaration | NOT VERIFIED | Pending |
| Medical Reimbursement | Restricted staff / Finance workflow | Employee | HR verification / Finance and configured authority | L3 | Per approved form declaration | NOT VERIFIED | Pending |
| Grievance | Restricted staff workflow | Employee / authorised initiator | Designated confidential authority | L3 | Per approved form declaration | NOT VERIFIED | Pending |
| Safeguarding | Restricted safeguarding workflow | Employee / authorised initiator | Designated safeguarding authority | L3 | Per approved form declaration | NOT VERIFIED | Pending |
| Disciplinary | Restricted HR workflow | Employee / authorised initiator | Designated disciplinary authority | L3 | Per approved form declaration | NOT VERIFIED | Pending |
| Confidential personnel investigation | Restricted HR workflow | Authorised initiator | Designated confidential authority | L3 | Per approved form declaration | NOT VERIFIED | Pending |
| Organisational authorisation categories / application forms (`organizationalApplicationRegistry.mjs`) | Authorization & Approvals | Individual employee / requesting office | Existing task-assigned office and officer route | L2 default; L3 fields where policy classifies them | Per document declaration | NOT VERIFIED | Pending |
| Cash Receipt | Document Governance | Authorised employee | Existing Document Governance route | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Payment Voucher | Finance / Authorization & Approvals | Individual employee | ED (Tier 1) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Purchase Order | Procurement / Authorization & Approvals | Individual employee | ED (Tier 1) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Expense Claim / Travel Authorisation | Finance / Employee Payments | Individual employee | ED (Tier 1) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Cash Imprest Voucher | Finance / Authorization & Approvals | Individual employee | ED (Tier 1) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Petty Cash Voucher (independent form) | Finance / Authorization & Approvals | Individual employee | ED (Tier 1) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Procurement Request | Procurement / Authorization & Approvals | Individual employee | ED (Tier 1) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Donor Financial Report | Finance / Document Governance | Assigned employee | ED (Tier 2) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| INVOICE | Document Governance | Assigned employee | ED (Tier 2); existing approval state preserved | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Request for Quotation | Procurement / Document Governance | Assigned employee | ED (Tier 2) | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Goods/Services Received Note | Procurement / Document Governance | Assigned employee | Tier 3; no ED authorisation | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Delivery Note | Procurement / Document Governance | Assigned employee | Tier 3; no ED authorisation | L2 default pending explicit classification | Per document declaration | NOT VERIFIED | Pending |
| Contracts / MOU / AGREEMENT / DECLARATION | Document Governance / external delivery | Initiator | ED / configured institutional authority | L2 default; L3 fields if sensitive | External where declaration requires it | NOT VERIFIED | Pending |
| Donor Invoice / Fund Request | Finance Portfolio | Assigned Finance / Grants employee | Existing donor funding authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Donor Invoice (legacy key) | Documents Portal | Assigned employee | Existing donor invoice signatory path | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Document Register (read-only; not an issue form) | Documents Portal | None; read-only | Existing register authority | L2 | Not applicable | NOT VERIFIED | Pending |
| Procurement Authorization | Authorization & Approvals | Requesting office employee | Existing procurement review / authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| RFQ / Supplier Sourcing category request | Authorization & Approvals / Procurement | Requesting office employee | Procurement sourcing authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Financial Authorization | Authorization & Approvals | Requesting office employee | Existing Finance authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Budget / Reallocation | Authorization & Approvals / Finance | Budget owner employee | Finance review → competent authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Funding / Grant Commitment | Authorization & Approvals / Finance | Grants / Finance employee | Finance / Grants review → competent authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Payment / Expense Authorization | Authorization & Approvals / Finance | Requesting employee | Finance review → competent authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Travel / Representation | Authorization & Approvals / Employee Payments | Employee | Supervisor / Finance authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Asset / Property | Authorization & Approvals / Assets | Custodian / requesting employee | Finance / asset authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Institutional HR Request | Authorization & Approvals / HR | Employee / office initiator | HR → competent authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Recruitment / Establishment | Authorization & Approvals / HR | HR / requesting office | HR and Finance / governance authority | L3 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Training / Capacity Development | Authorization & Approvals / HR | Employee / requesting office | HR / Finance authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Organisational Assignment | Authorization & Approvals / HR | Employee / requesting office | HR / receiving office authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| IT Service Request | Authorization & Approvals / IT | Employee / requesting office | IT service workflow authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| System / Access Authorization | Authorization & Approvals / IT | Requesting employee / office | System/data owner → IT/security authority | L3 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Equipment / Infrastructure Request | Authorization & Approvals / IT / Procurement | Requesting employee / office | IT / Procurement / Finance as applicable | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Data / Security Exception | Authorization & Approvals / IT / Governance | Requesting office employee | Data/security owner → authorised exception authority | L3 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Programme / Project | Authorization & Approvals / Programme | Programme initiator | Programme / Finance review → competent authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Field Operation / Deployment | Authorization & Approvals / Programme | Field / Programme employee | Operational / HR / Finance authority as applicable | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| GIS / Data Collection | Authorization & Approvals / GIS | Programme / field employee | Data custodian / GIS authority | L2; L3 for sensitive personal data | Declaration determines internal/external | NOT VERIFIED | Pending |
| Research / Knowledge Activity | Authorization & Approvals / Research | Research initiator | Research / ethics / data authority as applicable | L2; L3 for sensitive data | Declaration determines internal/external | NOT VERIFIED | Pending |
| Grant / Donor Application | Authorization & Approvals / Grants | Grants employee | Programme / Finance / ED office route | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Resource Mobilisation | Authorization & Approvals / Grants | Grants / Resource Mobilisation employee | Finance / ED office route | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Donor Compliance / Reporting category | Authorization & Approvals / Finance | Grant owner employee | Finance / Programme review → existing sign-off | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Communication / Media Activity | Authorization & Approvals / Communications | Communications employee | Existing content / communications authority | L1 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Publication / Public Information | Authorization & Approvals / Communications | Communications / technical author | Content and required technical/legal clearance | L1 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Event / Outreach Activity | Authorization & Approvals / Communications / Programme | Event initiator | Communications / Programme / Finance authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Administrative Request | Authorization & Approvals / Administration | Requesting employee / office | Administration / Finance authority as applicable | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Policy / Institutional Decision | Authorization & Approvals / Governance | Office initiator | Competent institutional decision office | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Risk / Compliance Exception | Authorization & Approvals / Governance | Risk owner employee | DIO / competent control office | L3 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Report / Publication Approval | Authorization & Approvals / Reports | Report owner employee | Technical / Finance / Communications review | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Records / Document Authorization | Authorization & Approvals / Records | Records custodian / requester | Records / governance office | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| General Organisational Request | Authorization & Approvals | Employee / office | Category resolver → competent office | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Emergency / Exception Request | Authorization & Approvals | Employee / office | Existing emergency route; authority and audit retained | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Finance journal / journal entry | Finance Portfolio | Finance preparer | Existing journal review / posting authority | L2 | Declaration determined by underlying transaction | NOT VERIFIED | Pending |
| General ledger adjustment | Finance Portfolio | Finance preparer | Authorised reviewer / poster | L2 | Declaration determined by underlying transaction | NOT VERIFIED | Pending |
| Supplier payment / payment execution | Finance Portfolio | Payment initiator | Existing Finance approval and release route | L2 | Declaration determined by underlying transaction | NOT VERIFIED | Pending |
| Expense / reimbursement record outside staff workflow | Finance Portfolio | Claimant / preparer | Finance review | L2 | Declaration determined by underlying transaction | NOT VERIFIED | Pending |
| Donor / funder master record | Finance / Grants | Authorised custodian | Finance / Grants master-data authority | L2 | Not normally a signature form; verify | NOT VERIFIED | Pending |
| Donor agreement / grant conditions | Grants / Finance | Grants / Finance custodian | Competent office review | L3 where restricted terms or personal data; otherwise L2 | External where counterpart signature required | NOT VERIFIED | Pending |
| Budget creation / revision | Finance Portfolio | Budget owner | Finance review → competent authoriser | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Funding availability / commitment ledger entry | Finance Portfolio | Finance-owned entry; applicant supplies request inputs | Finance verification / ED route where applicable | L2 | Declaration determined by underlying request | NOT VERIFIED | Pending |
| Supplier registration / evaluation | Procurement Portal | Procurement employee | Existing sourcing / evaluation controls | L2 | Declaration determined by underlying transaction | NOT VERIFIED | Pending |
| Goods receipt / inspection / asset intake | Procurement / Assets | Receiving officer | Inspection / custody controls | L2 | Declaration determined by underlying transaction | NOT VERIFIED | Pending |
| Asset allocation / transfer / disposal / write-off | Assets / Administration / Finance | Custodian / requester | Asset / Finance authority | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Grant opportunity / funding intelligence intake | Grants Intelligence | System or Grants editor | Human curation / approval as configured | L1 public source; L2 internal assessment | Not normally a signature form; verify | NOT VERIFIED | Pending |
| Grant application / donor reporting workspace | Grants Intelligence / Finance | Grant lead | Programme / Finance / authorised sign-off | L2 | Declaration determines internal/external | NOT VERIFIED | Pending |
| Signature request / envelope creation | Signature Platform | Document owner / authorised initiator | Configured signer assignment | L2; inherit L3 source document | Signature lifecycle | NOT VERIFIED | Pending |
| Signature field assignment / signer setup | Signature Platform | Envelope initiator | Authorised field assignment | L2; inherit source document | Signature lifecycle | NOT VERIFIED | Pending |
| Email-link signing / signer response | Signature Portal | Named / verified signer | Existing signature verification and finalisation | Inherit source document level | Email-link signature | NOT VERIFIED | Pending |
| ED stamp placement / application | Signature Workspace / ED Profile | Current ED office authority | ED authority only | L3 | Internal stamp / signature | NOT VERIFIED | Pending |
| Signing recovery / access request | Signature Portal | Signer / document custodian | Existing recovery authority | L2 or source document level | Signature lifecycle | NOT VERIFIED | Pending |
| Meeting creation / scheduling | Meeting Portal | Authorised meeting office | Existing meeting governance authority | L2 | Depends on resulting record | NOT VERIFIED | Pending |
| Agenda item / paper submission | Meeting Portal | Meeting participant / office | Meeting secretary / competent office | L2; L3 for restricted papers | Depends on paper | NOT VERIFIED | Pending |
| Board paper upload / review / circulation | Meeting Room | Authorised paper owner | Meeting review / circulation authority | L2/L3 by paper | Depends on paper | NOT VERIFIED | Pending |
| Minutes / resolutions / action record | Meeting / Board Governance | Secretary / recording office | Meeting review / approval authority | L2; L3 for closed sessions | Internal approval/signature as configured | NOT VERIFIED | Pending |
| Attendance / participant registration | Meeting Portal | Meeting administrator / participant | Existing attendance controls | L2 | No separate signature unless configured | NOT VERIFIED | Pending |
| Meeting assessment / comment / clarification | Meeting Room | Authorised meeting participant | Existing meeting record review | Inherit paper level | No separate signature unless configured | NOT VERIFIED | Pending |
| Board decision / resolution action | Board Governance | Board / competent office | Valid institutional decision authority | L2; L3 for confidential matters | As required by record | NOT VERIFIED | Pending |
| Risk register / policy / strategic plan submission | Governance / Administration | Responsible office | Competent institutional review / approval | L2/L3 by content | Declaration depends on submission | NOT VERIFIED | Pending |
| Cross-portal information-access request | Portal workflow / Access request | Requesting employee | Data / portal owner → existing access-grant process | L2; L3 if scope is L3 | Internal | NOT VERIFIED | Pending |
| Portal / service / access provisioning request | IT Operations | Requesting office | IT / data owner → existing access workflow | L3 | Internal | NOT VERIFIED | Pending |
| Research data collection / field upload | Research / GIS | Research / field initiator | Research / data governance authority | L2; L3 for personal data | Declaration depends on data | NOT VERIFIED | Pending |
| GIS feature / dataset submission | GIS Mapping | Field / GIS contributor | Data custodian review | L2; L3 for sensitive coordinates | Internal | NOT VERIFIED | Pending |
| Communications content / social post / publication draft | Communications / Social Studio | Communications author | Editorial / technical clearance | L1 public draft; L2 internal; L3 embargoed | External only if required | NOT VERIFIED | Pending |
| Grant crawler / opportunity curation | Grants Intelligence | System / Grants editor | Human curation / approval | L1 public source; L2 internal assessment | Not normally signature form | NOT VERIFIED | Pending |
| Profile / conflict-of-interest / compliance declaration | HR / Governance | Declarant | Designated review office | L3 | Internal / external as declaration requires | NOT VERIFIED | Pending |
| Upload / attachment intake and metadata classification | Shared upload workflow | Applicant / custodian | Inherits parent workflow | Inherit parent level; never lower | Inherit parent declaration | NOT VERIFIED | Pending |
| Outage / emergency recovery submission | Gateway / Operations | Current office holder / delegate | Existing emergency recovery authority | L2; L3 for security evidence | Internal | NOT VERIFIED | Pending |

**Classification gaps:** The V4.1 text gives an explicit D15 level for the 14 staff-form classifications and named L3 categories. It does not assign a specific D15 level to every controlled-document and organisational category above. Those rows are explicitly marked “L2 default pending explicit classification”; this is the governance default, not a claim that D15 explicitly classified them. No unclassified item may silently pass the coverage gate.

### Form acceptance requirements — one test per requirement

| Requirement | Acceptance test (emulator + fixture accounts only) | Status | Run URL | Commit SHA |
|---|---|---|---|---|
| F-01 Initiator completes every designated form | `forms.e2e.initiator-completion` | NOT VERIFIED | Pending | Pending |
| F-02 Department-owned fields are visible from the start and completed only by owning office at its stage | `forms.e2e.department-field-ownership` | NOT VERIFIED | Pending | Pending |
| F-03 Review pop-ups render, validate and preserve reviewed values | `forms.e2e.review-popups` | NOT VERIFIED | Pending | Pending |
| F-04 Authorising office and officer are selectable and route to the eligible current officer | `forms.e2e.authoriser-office-officer-routing` | NOT VERIFIED | Pending | Pending |
| F-05 Correct signature route and completion | `forms.e2e.signature-completion` | NOT VERIFIED | Pending | Pending |
| F-06 Authorised completed form is issued | `forms.e2e.authorised-issuance` | NOT VERIFIED | Pending | Pending |
| F-07 Issued form is filed in requester's My Documents | `forms.e2e.requester-my-documents-delivery` | NOT VERIFIED | Pending | Pending |
| F-08 Requester receives completion notification | `forms.e2e.requester-notification` | NOT VERIFIED | Pending | Pending |
| F-09 Declaration choices are exactly “Internal completion” or “Requires external signature” on every designated form | `forms.declaration.required-choice-coverage` | NOT VERIFIED | Pending | Pending |
| F-10 No issue, send or submit before declaration | `forms.declaration.blocks-all-outbound-actions` | NOT VERIFIED | Pending | Pending |
| F-11 External declaration requires signer name, role and email | `forms.declaration.external-signer-required-fields` | NOT VERIFIED | Pending | Pending |
| F-12 D38 Data Environment Gate remains unchanged | `forms.declaration.d38-noninterference` | NOT VERIFIED | Pending | Pending |

## 2. External (“expatriate”) signature pane

| Requirement | Acceptance test | Status | Run URL | Commit SHA |
|---|---|---|---|---|
| E-01 Independent module, no dependency on existing internal signing systems | `external-signature.module-isolation-contract` | NOT VERIFIED | Pending | Pending |
| E-02 Dedicated external module contract suite | `external-signature.contract-suite` | NOT VERIFIED | Pending | Pending |
| E-03 Link bound to one document and one signer | `external-signature.document-signer-binding` | NOT VERIFIED | Pending | Pending |
| E-04 Link reusable until completion and submission | `external-signature.reusable-before-completion` | NOT VERIFIED | Pending | Pending |
| E-05 Link expires after completed submission | `external-signature.expires-after-completion` | NOT VERIFIED | Pending | Pending |
| E-06 Simple external form completion and drawing pane, not internal signature palette | `external-signature.simple-drawing-pane` | NOT VERIFIED | Pending | Pending |
| E-07 Completed copy returned to initiator | `external-signature.initiator-delivery` | NOT VERIFIED | Pending | Pending |
| E-08 Complete audit trail | `external-signature.audit-trail` | NOT VERIFIED | Pending | Pending |
| E-09 Forwarded link rejected for a different signer | `external-signature.forwarded-link-wrong-signer` | NOT VERIFIED | Pending | Pending |
| E-10 Replay after completion rejected | `external-signature.replay-after-completion` | NOT VERIFIED | Pending | Pending |
| E-11 Wrong signer rejected | `external-signature.wrong-signer` | NOT VERIFIED | Pending | Pending |
| E-12 Expired link rejected | `external-signature.expired-link` | NOT VERIFIED | Pending | Pending |

## 3. Requests and authorisations

| Requirement | Acceptance test | Status | Run URL | Commit SHA |
|---|---|---|---|---|
| R-01 Request is assigned to an individual employee, not a position | `requests.individual-employee-assignment` | NOT VERIFIED | Pending | Pending |
| R-02 Authoriser is assigned by task and approves or rejects to finalise | `requests.task-authoriser-approve-reject` | NOT VERIFIED | Pending | Pending |
| R-03 ED requester routes to second-most-senior available director | `requests.ed-requester-second-director-routing` | NOT VERIFIED | Pending | Pending |
| R-04 Tier 1 documents require ED authorisation | `requests.tier1-ed-authorisation` | NOT VERIFIED | Pending | Pending |
| R-05 Tier 2 documents require ED authorisation | `requests.tier2-ed-authorisation` | NOT VERIFIED | Pending | Pending |
| R-06 Tier 3 Goods/Services Received Note and Delivery Note require no ED authorisation | `requests.tier3-no-ed-authorisation` | NOT VERIFIED | Pending | Pending |
| R-07 Board Secretary is excluded from operational authorisation | `requests.board-secretary-excluded` | NOT VERIFIED | Pending | Pending |
| R-08 Every request has a tracking record | `requests.tracking-record` | NOT VERIFIED | Pending | Pending |
| R-09 Unanswered requests can receive reminders | `requests.unanswered-reminders` | NOT VERIFIED | Pending | Pending |
| R-10 Withdrawal unavailable before 14 days and available at/after 14 days | `requests.withdrawal-two-week-boundary` | NOT VERIFIED | Pending | Pending |
| R-11 Emergency appeal accepts requester-selected authority without fixed-list restriction | `requests.emergency-requester-selected-appeal` | NOT VERIFIED | Pending | Pending |
| R-12 Withdrawal escalates to next legitimate higher or parallel officer | `requests.withdrawal-legitimate-escalation` | NOT VERIFIED | Pending | Pending |
| R-13 Authorised document issued and recorded in register | `requests.authorised-issuance-register` | NOT VERIFIED | Pending | Pending |
| R-14 Authorised document filed in requester's My Documents | `requests.requester-my-documents-delivery` | NOT VERIFIED | Pending | Pending |
| R-15 Requester notified after final authorisation | `requests.requester-notification` | NOT VERIFIED | Pending | Pending |
| R-16 Display label exactly “INVOICE”; underlying tier, state, approvals and records unchanged | `requests.invoice-display-only-compatibility` | NOT VERIFIED | Pending | Pending |

## 4. Internal Signature Portal

| Requirement | Acceptance test | Status | Run URL | Commit SHA |
|---|---|---|---|---|
| S-01 Upload document | `internal-signature.upload` | NOT VERIFIED | Pending | Pending |
| S-02 Add signer | `internal-signature.add-signer` | NOT VERIFIED | Pending | Pending |
| S-03 Create envelope | `internal-signature.create-envelope` | NOT VERIFIED | Pending | Pending |
| S-04 Sign using palette and bottom sheet | `internal-signature.palette-bottom-sheet` | NOT VERIFIED | Pending | Pending |
| S-05 Signing date/time stamped at signing and immutable | `internal-signature.immutable-signing-timestamp` | NOT VERIFIED | Pending | Pending |
| S-06 Signer name and title resolved from authority selected at access gate | `internal-signature.authority-derived-signer-identity` | NOT VERIFIED | Pending | Pending |
| S-07 Complete document | `internal-signature.complete-document` | NOT VERIFIED | Pending | Pending |
| S-08 Deliver completed document to owner's My Documents | `internal-signature.owner-my-documents-delivery` | NOT VERIFIED | Pending | Pending |
| S-09 Archive completed document | `internal-signature.archive` | NOT VERIFIED | Pending | Pending |
| S-10 Email-link signing | `internal-signature.email-link-sign` | NOT VERIFIED | Pending | Pending |
| S-11 Resend link | `internal-signature.email-link-resend` | NOT VERIFIED | Pending | Pending |
| S-12 Revoke link | `internal-signature.email-link-revoke` | NOT VERIFIED | Pending | Pending |
| S-13 Link reusable until signed document is completed | `internal-signature.reusable-until-completion` | NOT VERIFIED | Pending | Pending |
| S-14 No mandatory review gate | `internal-signature.no-mandatory-review-gate` | NOT VERIFIED | Pending | Pending |
| S-15 Submit blocked until every required field is complete, then permitted | `internal-signature.required-fields-submit-gate` | NOT VERIFIED | Pending | Pending |

## D46 retrieval and D39 boundary

**Design material found (22 December search):**
- [V4.1 system-wide form governance specification](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/docs/system-wide-form-governance-v4.1-20261220/docs/governance/system-wide-form-governance-v4.1.md) — branch head `a280ea3284e7baa10f5cc4e0f8f02c1d0bf7819e`, file blob `dc0fb46d411ed8713905d794affc6d97905b7dd7`. It includes the controlled forms inventory, D13 Funds Availability Section A/B/C, D14 Emergency Loan sequence and field ownership, D15 classifications and D39 scope boundaries.
- [Department-owned staff fields and review pop-ups design](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/docs/system-wide-form-governance-v4.1-20261220/docs/governance/DEPARTMENT-OWNED-STAFF-FIELDS-DESIGN-2026-12-20.md) — file blob `0b7ce6089d269160811137092b316d698c894dad`. It specifies Finance-owned fields and confirms Special Leave is a display alias of LEAVE_APPLICATION, not another form key.
- [Portal Workflow Alignment gap register](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/docs/system-wide-form-governance-v4.1-20261220/docs/org-structure/PORTAL_WORKFLOW_ALIGNMENT_GAPS.md) exists, but is a broad portal/authority register rather than a dedicated issuance-form-only gap report.
- [PR #1417 — Standardise all controlled IRPA issuance forms](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1417) is closed/merged. Its patch updates the issuance workspace and adds [the unified form standard test](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/feat/unified-irpa-document-form-standard/tests/irpa-unified-document-form-standard.test.mjs).

**Not found as separate artefacts:** branch `docs/irpa-issuance-forms-v2-design-20261221` (head `dcbc8fe74d75ddd77544c64c861f3d4798f5f25c`) contains the V4.1 documents and implementation paths, but its docs tree has no distinct V2 issuance-form design file. No dedicated issuance-form-only gap report was identified. The generic Documents wireframe and letterhead note are supporting references, not substitutes. The Library search returned no relevant issuance-form design/gap artifact.

**D46 disposition:** design basis FOUND (V4.1 + department-owned fields + merged #1417 precedent); separate V2 design file NOT FOUND; dedicated issuance-form gap report NOT FOUND. Use the recovered design basis for implementation. If the owner confirms a different earlier V2 baseline after the 23 Dec deadline, mark that delta REBUILD for review. No speculative replacement design is presented as the missing original.

D39 remains unchanged; reuse the existing form model and approval records. Do not touch the live Data Environment Gate.

## Eight-day delivery plan (22–30 December 2026)

| Date | Priority / planned deliverable | Gate / flag |
|---|---|---|
| 22 Dec | Create this assurance baseline; inventory and identify existing test entry points; add red acceptance coverage for forms first | Draft PR only; no production flag changes |
| 23 Dec | System Forms: fix/complete form registry, staff-form router, department-owned stage fields, authoriser office/officer selection and review pop-ups | New functionality remains OFF unless emulator acceptance passes |
| 24 Dec | System Forms: declaration gate on every designated form; end-to-end issuance, My Documents and notification tests | D38 Data Environment Gate untouched |
| 25 Dec | External signature pane: isolated implementation and contract tests; signer/document binding, reusable-until-complete and expiry; forwarded-link/replay/wrong-signer/expired-link negatives | External delivery flag OFF until all contract tests pass |
| 26 Dec | Requests and authorisations: task-based individual assignment, tiers, ED requester route, tracking, reminder/withdrawal/appeal/escalation and destination | One portal per PR; no Board Secretary operational authority |
| 27 Dec | Internal Signature Portal: lifecycle, authority-derived signer identity, immutable timestamp, email-link resend/revoke and delivery | Internal release remains behind existing gates until acceptance passes |
| 28 Dec | Run all acceptance tests in one consolidated register run; fix all failures without weakening guards; rerun clean | No release on partial or red result |
| 29 Dec | Required checks on one SHA; merge one PR at a time; deploy through repository merge-triggered workflows; verify Worker/web build IDs and public /health | No next merge until both deployment stamps verified |
| 30 Dec | Final assurance update and owner live checklist; report any unfinished requirement with exact blocker and working slice | Storage manager #1503 and call-reduction proposal remain frozen |

**Deadline risk:** A requirement cannot be promised for 30 December until its red test, implementation and green consolidated run establish feasibility. If external mail delivery, platform deployment or an owner-controlled gate prevents completion, report the specific blocked dependency and deliver the isolated, tested working slice without enabling it. Do not substitute a manual production test.

## Deployment and release evidence

| Gate | Status | Evidence |
|---|---|---|
| Baseline consolidated register matches main SHA | PASS (baseline only) | [Run #51005879371](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51005879371), SHA `b8889ec97d1ee7aaf58240e8fff85c0122c7415a` |
| D49 assurance-branch regression register (54 discovered suites) | PASS (regression only; no D49 acceptance claim) | [Run #51012030870](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012030870), exact tested SHA `a118685dea77ec90dd990b02257a793d6da1b716`; 54/54 suites passed, zero failures |
| New acceptance suite complete and green | NOT VERIFIED | Pending |
| Required PR checks green on one SHA | NOT VERIFIED | Pending |
| Worker deployed and build ID verified | NOT VERIFIED | Pending |
| Firebase Hosting deployed and web build stamp verified | NOT VERIFIED | Pending |
| Public `/health` matches released commit | NOT VERIFIED | Pending |
| Owner live checklist completed | NOT VERIFIED | Owner performs personally; no production login by agent |

## Controls proposal — after assurance only

A separate **docs-only** PR may propose access controls, retention, immutable audit, rate limits and release gates for owner review after acceptance evidence is complete. No controls, rules, production settings or release gates are changed by this assurance PR. Storage manager #1503 and the production Firestore call-reduction proposal remain frozen.

## Change log

- 2026-12-22 — D49 baseline created. All new acceptance requirements marked NOT VERIFIED. Baseline register run #51005879371 independently checked: completed success on exact main SHA `b8889ec97d1ee7aaf58240e8fff85c0122c7415a`. Assurance-branch regression run #51012030870 completed success, 54/54 suites, on exact SHA `a118685dea77ec90dd990b02257a793d6da1b716`; it predates the additional form-baseline script and is not D49 acceptance evidence.


---

## D50–D53 daily delivery readback — 22 December 2026

This addendum supersedes earlier D46 statements below where they said the V4.1 form design had not been retrieved. It does not mark any production feature released.

### Lane results

| Lane | Current PR / head | Runnable reviewer slice | CI evidence and result | Status / next work |
|---|---|---|---|---|
| L0 — signing root/depth | [#1513](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1513), head 8ff7f9a8aec98c5e8008de08a410f08f897bcc25, based on #1474 | drive-gateway/src/esignContext.mjs; drive-gateway/tests/esign-context-drive-root-depth.test.mjs | [Run #51025391515](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025391515): four named root/depth tests PASS; all eight triggered workflows on this SHA completed success. | Slice PASS. Parent PR #1474 remains a dependency and must be checked/merged first; #1513 is not a production release. |
| L1 — system forms | [#1510](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1510), head fd46b795528ad5707b4d14b64d311eb482d04390; [#1511](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1511), head 8282b15ba7c7e4ad9eb6a419d7f85fcf092989cf; parent [#1471](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1471); [#1394](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1394) | tests/system-forms-d49-contract.test.mjs; staff declaration work in src/pages/EmployeePayments.jsx and drive-gateway/src/staffFormWorkflowRouter.mjs | #1510 [run #51012767694](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012767694): consolidated register failed; Authenticated Cross-Portal Browser Fixture and Global Workspace Search/GIS failed. #1511 [run #51016435794](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51016435794): consolidated register success, but Global Workspace Search/GIS failed; multiple staging-only jobs skipped. | NOT VERIFIED. #1510 supplies initial red source-contract assertions, not emulator acceptance. #1511 adds the staff declaration slice, but Finance stage ownership, Funds Availability PDF/issuance/My Documents/notification and Emergency Loan acceptance are not complete. |
| L2 — external signature pane | [#1516](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1516), head 8c3d9c36fae0a5cd50d992a12202af4a6a24f6fc, child of [#1467](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1467) | Contract tests on #1516 branch | [Run #51020905624](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905624) email-signing-contract PASS; [#51020905727](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905727) envelope refresh/delivery FAIL; [#51020905860](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905860) PDF e-signature FAIL; [#51020905654](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905654) signature security FAIL. | NOT VERIFIED. Contract coverage exists; isolated pane implementation and complete acceptance remain incomplete. |
| L3 — requests/authorisations | [#1517](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1517), head 2aa921b3c3dfac059ae7478cb7c9f3697a6ecdee, child of #1471; parent #1394 | drive-gateway/src/requestAuthorisationPolicy.mjs and its test | [Run #51021047174](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047174) email-signing-contract PASS; [#51021047203](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047203) PDF e-signature FAIL; [#51021047181](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047181) Signature Portal Migration Build FAIL; [#51021047237](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047237) envelope regression FAIL; [#51021047331](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047331) security regression FAIL. | NOT VERIFIED. Policy helper/contracts are a slice, not a completed Gateway request lifecycle. |
| L4 — internal signature portal | [#1518](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1518), head c8a02ef17164111f1de7302ba5b831d0a1e3be10, child of [#1473](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1473); #1472 remains open | drive-gateway/src/internalSignaturePortalContract.mjs and its test | [Run #51021801386](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801386) Signature DOCX E2E PASS; [#51021801507](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801507) PDF E-Signature FAIL; [#51021801746](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801746) email-signing-contract FAIL; [#51021801975](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801975) envelope refresh/delivery FAIL; [#51021801565](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801565) signature security FAIL. | NOT VERIFIED. Contract module/tests are not full upload-to-archive lifecycle implementation. |
| L5 — profile buckets/search | [#1514](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1514), latest observed head bb09e2567b821345691bdb631f6c476f3ff8f35d | drive-gateway/src/profileArchiveRouter.mjs; drive-gateway/src/profileArchiveGatewayAdapters.mjs; src/components/ProfileDocumentSearch.jsx; src/styles/ProfileDocumentSearch.css | Prior consolidated run [#51026490970](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51026490970) was 53/54 suites; failure: drive-gateway/tests/profile-archive-v2.test.mjs, “profile search requests exactly 20 plus one look-ahead row and reports bounded read cost” (expected 1, actual 0). Later commits corrected the client relative-depth check and removed the adapter's implicit TRIAL default; those later commits have no completed CI result yet. | NOT VERIFIED. Profile key is the opaque stable profileId returned by the Gateway's active Access Profile resolver. Search page size is 20 plus one look-ahead row (21 metadata records max); instrumentation reports identity reads + one mapping read + metadata records returned. A fixture expects 3 + 1 + 21 = 25 reads/page. L2/L3 reads produce separate audit writes. Actual production read distribution is NOT MEASURED. Migration/dry-run totals are NOT RUN. |
| L6 — TRIAL clean-up inventory | [#1515](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1515), head 361417d847681e767b4d391aec03b0abf08c0576 | [HTML reviewer page](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-inventory.html); [CSV](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-inventory.csv); generator scripts/build-trial-cleanup-inventory.mjs | [Consolidated register #51025845546](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025845546) PASS. [Full validation #51025845440](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025845440) Global Workspace Search/GIS FAIL; Authenticated Cross-Portal Browser Fixture was still in progress at last readback. The full test job also failed its High-severity dependency audit. | NOT VERIFIED. Snapshot reports/trial-cleanup-metadata.snapshot.json is explicitly NOT_RUN with items: []; this means inventory not generated, not zero TRIAL records. No item is classified, checked, moved, renamed, copied or deleted. |
| L7 — assurance | [#1509](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System) | This assurance file and the owner action sheet below | Prior [run #51012891446](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012891446) passed on prior head faa3579d00d6ffc047d8ece366769b3f590301fe; this addendum has not yet completed CI. | Draft only. Update after each current-head run. |

### D50: twelve red-by-design contract assertions

These assertions were authored in tests/system-forms-d49-contract.test.mjs as initial failing coverage. They are not emulator-backed acceptance evidence and a green global register must not be read as approval of these requirements.

1. Every executable form requires the exact prerequisite declaration options.
2. Staff form UI presents “Internal completion” and “Requires external signature”.
3. Controlled-document UI presents the same declaration.
4. External declaration requires signer name, role and email.
5. Staff Gateway rejects a request with no declaration.
6. Finance-owned budget, funding, balance, commitment, ledger and verification fields cannot be applicant-written.
7. Department-owned later-stage fields are visible from initial rendering but editable only by their responsible office stage.
8. Authorising office and eligible officer can be selected.
9. Existing pre-submission review pop-up remains available.
10. Authorisation leads to signed completion and issuance.
11. Issued output is filed in the requester’s My Documents.
12. Requester receives the completion/issuance notification.

Execution qualification: these twelve source assertions have not yet been reported as a distinct, fully emulator-backed acceptance run. Keep them visibly separate from regression suites.

### D46 retrieval correction

Recovered repository sources:
- [V4.1 system-wide form governance](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/docs/system-wide-form-governance-v4.1-20261220/docs/governance/system-wide-form-governance-v4.1.md) — inventory and workflow constraints, including 14 staff form keys and Funds Availability/Emergency Loan ownership.
- [Department-owned staff fields design](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/docs/system-wide-form-governance-v4.1-20261220/docs/governance/DEPARTMENT-OWNED-STAFF-FIELDS-DESIGN-2026-12-20.md) — applicant/department fields and Gateway handoff.
- [Portal/workflow alignment gap register](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/docs/system-wide-form-governance-v4.1-20261220/docs/org-structure/PORTAL_WORKFLOW_ALIGNMENT_GAPS.md) — broad portal/authority gaps, not a dedicated issuance-only gap report.
- [PR #1417 — Standardise all controlled IRPA issuance forms](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1417) — merged 19 December 2026; contains the unified form-standard implementation and source-contract test.

The branch name docs/irpa-issuance-forms-v2-design-20261221 exists, but its tree contains no standalone V2 issuance design document. V4.1 and the department-field design are recovered source standards. A separate issuance-specific gap report remains REBUILD from these sources and must be owner-reviewed against the earlier standard. The broad gap register is not being labelled as the dedicated issuance report.

### D52 profile key and search read model

- Chosen key: stable opaque profileId resolved by the Gateway from the selected active Access Profile. Employee Register and My Documents ownerUid are separate identity/ownership structures; neither UID, email nor display name is the new bucket key.
- Search query scope includes profileId, bucketFolderId and the viewer’s allowed confidentiality levels before rows reach the browser. No total count of inaccessible items is returned.
- Per-page read model: identityReads + one profile mapping read + metadata records returned; query cap is 21 to return at most 20 plus a cursor look-ahead. L2/L3 records also cause audit writes. The maximum-page fixture expects 25 Firestore document reads (3 identity + 1 mapping + 21 metadata); this is not an observed production average.
- Absolute Drive depth is distinct from depth below the configured archive root. A bucket may be depth 1 under that root while deeper in My Drive; jar creation is refused at the configured absolute maximum.
- No actual profile-folder inventory, search workload, production cost distribution, migration dry-run or jar batch list was generated. D52 remains OFF and NOT VERIFIED.

### D53 overlap and proposed merge sequence

| Lane / PR group | Principal overlapping files | Sequence |
|---|---|---|
| L0 #1474 → #1513 | drive-gateway/src/esignContext.mjs, signing tests, failure-register script | Check #1474 parent first, then rebase/recheck #1513. |
| L1 #1471/#1394, #1510/#1511 | EmployeePayments.jsx, staffFormWorkflowRouter.mjs, formExecutionRegistry.mjs, controlled document workspace | Review current bases first; serialize changes to the shared staff router. #1517 follows #1471. |
| L2 #1467/#1516 | external signing module, drive-gateway/src/index.js, signing contracts | #1467 implementation before #1516 test follow-up. |
| L3 #1394/#1471/#1517 | request authorisation Gateway route and policy helper | Parent workflow first, #1517 after its base. |
| L4 #1472/#1473/#1518 | signature portal, email-link routes, signature Gateway, drive-gateway/src/index.js | #1472/#1473 dependency order, then #1518. |
| L5 #1514 | drive-gateway/src/index.js, profile archive router/adapters, Firebase API, ProfileDocumentSearch and scoped CSS | Rebase after Gateway route merges from L1/L2/L4; no Firestore rules edits. |
| L6 #1515 | TRIAL metadata inventory generator and report HTML/CSV | No portal source collision; keep read-only. |
| L7 #1509 | assurance and owner action documents | Documentation only. |

One-PR-at-a-time rule remains. Required checks must be green on one SHA; rebase before each PR turn; after each permitted merge verify public /health and matching live Web build IDs on Cloudflare and Firebase Hosting before the next merge. No merge or live-host verification is recorded in this addendum.

### Release boundary

No PR was merged. No feature flag was enabled. No production login, console access, Drive listing, production migration, production document read, rules action, guard/window action or deployment was performed. #1503 and the call-reduction proposal remain frozen. Cloudflare/Firebase live build IDs are NOT VERIFIED because there was no merge/deployment.


## D50–D53 execution update — 22 December 2026

All listed PRs remain unmerged. No feature flags were enabled. Individual green workflows are not merge clearance.

| Lane | PR / head SHA | Test evidence | Result |
|---|---|---|---|
| L0 signing root/depth | [#1513](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1513) — `8ff7f9a8aec98c5e8008de08a410f08f897bcc25`, based on #1474 | [Run #51025391515](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025391515) PASS: `email-signing-contract`; its four root/parent/depth assertions each PASS. All 8 triggered workflows on this SHA completed success. | Runnable contract slice; no live folder mutation. Base #1474 remains open. |
| L1 forms | [#1510](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1510) — `fd46b795528ad5707b4d14b64d311eb482d04390`; [#1511](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1511) — `8282b15ba7c7e4ad9eb6a419d7f85fcf092989cf`; base work #1471/#1394 | [#1510 run #51012767116](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012767116) `Authenticated Cross-Portal Browser Fixture` FAIL; [#51012767755](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012767755) `Global Workspace Search and GIS CI` FAIL; [#51012767694](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012767694) consolidated register FAIL. #1511 [run #51016435661](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51016435661): most listed checks PASS, `Global Workspace Search and GIS CI` FAIL. | 12 #1510 assertions are red-by-design source contracts, not emulator acceptance passes. Funds Availability pilot and Emergency Loan end-to-end remain NOT VERIFIED. |
| L2 external signature | [#1516](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1516) — `8c3d9c36fae0a5cd50d992a12202af4a6a24f6fc`, base #1467 | [#51020905624](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905624) `email-signing-contract` PASS; [#51020905727](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905727) `Signature Envelope Refresh and Delivery Regression` FAIL; [#51020905860](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905860) `PDF E-Signature Tests` FAIL; [#51020905654](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51020905654) `Signature security regression` FAIL. | Contract-test slice only; isolated pane and completion delivery NOT VERIFIED. |
| L3 requests | [#1517](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1517) — `2aa921b3c3dfac059ae7478cb7c9f3697a6ecdee`, base #1471/#1394 | [#51021047174](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047174) `email-signing-contract` PASS; [#51021047331](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047331) `Signature security regression` FAIL; [#51021047203](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047203) `PDF E-Signature Tests` FAIL; [#51021047181](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047181) `Signature Portal Migration Build Test` FAIL; [#51021047237](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021047237) `Signature Envelope Refresh and Delivery Regression` FAIL. | Contract/code slice only; full request tiers, succession, destination and notifications NOT VERIFIED. |
| L4 internal signature | [#1518](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1518) — `c8a02ef17164111f1de7302ba5b831d0a1e3be10`, base #1473 | [#51021801386](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801386) `Signature DOCX end-to-end` PASS; [#51021801435](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801435) `Gateway Syntax and Literal Newline Guard` PASS; [#51021801507](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801507) `PDF E-Signature Tests` FAIL; [#51021801746](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801746) `email-signing-contract` FAIL; [#51021801975](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801975) `Signature Envelope Refresh and Delivery Regression` FAIL; [#51021801565](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51021801565) `Signature security regression` FAIL. | Contract slice only; lifecycle portal NOT VERIFIED. |
| L5 profile buckets/jars/search | [#1514](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1514) — `bb09e2567b821345691bdb631f6c476f3ff8f35d` | [#51027518356](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51027518356) `Document identity Firestore emulator contract` PASS; #51027518643 Web PWA PASS; #51027518084 Gateway syntax PASS; [#51027518478](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51027518478) consolidated register was IN_PROGRESS at last poll. Failures include #51027518170 `Signature Portal Migration Build Test`, #51027518409 `IRPA-DBGS Readability Release Gate`, #51027518121 `Account Backup Gateway Tests`, #51027518201 `IRPA Document Governance Stage 2 CI`, #51027518174 `IRPA Security Baseline Gate`, #51027518535 `Document Lifecycle Module Verification`, #51027518125 `Meeting Cloudflare Migration Tests`, #51027518059 `Firebase Functions Entrypoint Integrity Test`, #51027518420 `PDF E-Signature Tests`, #51027518172 `Shared Document Pathway CI`, #51027518495 `Meeting Invitation Flow CI`, #51027518735 `Authentication and Identity Parity Tests`, #51027518107 `Organisational Structure and Signature Matrix Validation`, #51027518707 `Signature security regression`, #51027518395 `Finance portal approval and access CI`, and #51027518611 `Global Workspace Search and GIS CI`. | Flag OFF. No live Drive migration or depth measurements. Mapping-recovery and My Documents integration remain incomplete. |
| L6 TRIAL inventory | [#1515](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1515) — `361417d847681e767b4d391aec03b0abf08c0576` | [#51025845546](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025845546) consolidated register PASS; [#51025845489](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025845489) IRPA Release Build PASS; [#51025845440](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025845440) `Global Workspace Search and GIS CI` FAIL; [#51025845826](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51025845826) `Authenticated Cross-Portal Browser Fixture` FAIL. | HTML/CSV reviewer slice committed. Snapshot remains NOT_RUN; item count unknown; no item classified; no cleanup performed. |
| L7 assurance | [#1509](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1509) — baseline SHA `faa3579d00d6ffc047d8ece366769b3f590301fe` before this change | [#51012891446](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012891446) consolidated register PASS; [#51012891656](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51012891656) release build PASS. | This edit adds D46/D50–D53 status; its new head requires fresh CI. |

### D50 — the 12 red-by-design #1510 assertions

1. F-01 every executable form requires one prerequisite declaration and only the approved values.
2. F-02 staff UI exposes the declaration options.
3. F-03 controlled-document UI exposes the declaration options.
4. F-04 external signature requires signer name, role and email.
5. F-05 Gateway rejects missing declaration.
6. F-06 applicants cannot supply Finance-owned fields.
7. F-07 later-stage department fields are visible from the start and editable only by the owning stage.
8. F-08 authorising office/officer selection is explicit.
9. F-09 pre-submission review popup remains available.
10. F-10 approval proceeds to signed completion/issuance.
11. F-11 issued document reaches requester's My Documents.
12. F-12 requester notification is sent.

These are source-contract assertions added to start red coverage, not emulator acceptance passes. A green global summary does not convert these tests into acceptance success.

### D52 profile key and Firestore query cost estimate

The Gateway resolver selects exactly one active Employee Register/member candidate matching the current access-authority session and reads its stable `profileId` property from `members/{uid}` or `employees/{uid}`. That `profileId` is the bucket key; UID is only the lookup input and is not persisted as the Drive key. Existing My Documents code still filters its current records by `ownerUid`; the bridge from this legacy owner projection to the new access-profile folder key is NOT BUILT.

Current search path estimate per page: 2 identity document reads + 1 profile-folder mapping read + up to 21 metadata documents (20 visible plus one look-ahead) = **4–24 Firestore document reads/page**, allowing one minimum query read for an empty result. L2/L3 per-record audit adds writes, not reads. The endpoint reports the calculated reads. Proposed cap before enabling: 20 visible results/page, 300 ms UI debounce, at most 5 pages / 100 visible items per user search session, with server rate limiting and no total count query. Emulator/billing telemetry and all composite index coverage remain NOT VERIFIED.

`PROFILE_ARCHIVE_ROOT_ID` is absent from checked-in Gateway vars; feature remains OFF and cannot provision a bucket until a valid root ID is provided via an approved configuration route. The current mapping-save handler does not yet atomically replace a stale folder ID when the mapped folder is gone; this blocks safe missing-folder recreation. Real profile folder absolute depth has not been measured. New profile bucket APIs are not integrated into the existing My Documents upload path.

### D52 v1.2 bucket/jar controls

Code draft includes a per-profile lock, same-profile/bucket source and destination checks, live destination name-collision check, pre/post Drive file ID/link/record-link/SHA-256 verification, and a fully paged active-plus-trashed shared-drive listing before empty-jar removal. Jar-break batches require their matching D44 gate. The latest #1514 full test suite is not green; all jar-break behavior remains MOCKED/NOT VERIFIED. No live profile depth, dry run, lift or folder removal occurred.

### D53 L6 — checkable TRIAL inventory

Direct files: [HTML reviewer page](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-inventory.html) · [CSV](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-inventory.csv) · [metadata snapshot](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-metadata.snapshot.json). Snapshot `NOT_RUN`; empty items means no authorised inventory export, not zero TRIAL files. HTML is self-contained and metadata-only; CSV currently contains headers only. No SAFE-TO-DELETE, REVIEW or PROTECTED items can be assigned until the snapshot is generated. No data was moved, renamed, copied, trashed or deleted.

### D53 merge order and overlap

No merge is authorised. Once each exact head has every required check green and is rebased, serialize: (1) #1474 then #1513; (2) #1511/#1510 and the #1471/#1394 system-form paths, resolving shared-file collisions one PR at a time; (3) #1467/#1516 external signing; (4) #1471/#1394/#1517 request policy; (5) #1472/#1473/#1518 internal signing; (6) #1514 profile archive; (7) #1515 inventory; (8) #1509 assurance last. After every merge verify public `/health` and web build IDs on Cloudflare and Firebase Hosting before the next merge.

File collisions: L0 #1474/#1513 `drive-gateway/src/esignContext.mjs`; L1 #1510/#1511/#1471/#1394 `src/pages/EmployeePayments.jsx`, `drive-gateway/src/staffFormWorkflowRouter.mjs`, `src/authorization/formExecutionRegistry.mjs`; L2/L4 #1467/#1516/#1472/#1473/#1518 signing and document delivery modules; L5 #1514 Gateway index/profile archive adapter/router/search component/scoped CSS; L6 #1515 inventory generator/HTML/CSV/tests. Rebase just before each merge turn. One portal per PR.

### Owner gates (D44) queued, no approval inferred

1. **PROFILE ARCHIVE ROOT CONFIGURATION — owner to supply/confirm the exact configured archive-root Drive ID** through the approved configuration process. No provisioning until it is set and validated.
2. **PROFILE DEPTH / JAR BREAK — WAITING FOR HUMAN: approve jar-breaking batch** only after an actual read-only dry run lists each batch, depth, item count, collisions, shared/trashed and signed/authorised/archived items. No batch is currently ready.
3. **TRIAL CLEAN-UP — WAITING FOR HUMAN: confirm permanent deletion** only after an owner-run metadata inventory, checked IDs, exact-match second dry run, hashes and holds. No deletion batch is currently ready.
4. Migration of signed, authorised or archived files remains behind the separate D44 “approve migration batch” gate. None is ready.

No production login (#839), console access, live Drive mutation, Firestore rules, guard, repair-window or change-record action was taken. #1503 and call-reduction proposal remain frozen. All unfinished feature flags remain OFF.


## Operational evidence — 22 December 2026

### PR #1530 — authenticated owner-first Gateway signing

- Main baseline: `6b461c8f221d3f29bf168b9f0c32528921fe1937`; the existing `email-signing-contract` passed on main: [run #51068830874](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51068830874).
- Initial PR register: [run #51078065187](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51078065187), one entry: `drive-gateway/tests/email-signing-links.integration.test.mjs:80`, owner-first account signer rejected by the Portal-owner guard because the test principal lacked its email claim.
- Implementation commit: `961c53f2e52dd6798c790c49b9adeb7248b756dd`. Authenticated account owners are accepted only when UID, creator UID and signer UID match, the owner/signer emails agree when present, and the Portal/sequential/first-position constraints hold. Ordinary invited email-link signers still require their own active session.
- Fixture commit / final tested PR head: `50485e22dffd894dd1eef12a158971c1d608f363`. The owner fixture now resolves a full verified principal through its `verifyUser` test callback and passes that principal to the signing operation.
- Passing regression runs on that head: [`email-signing-contract` #51083892556](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892556); [Authentication and Identity Parity #51083892674](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892674); [Signature security regression #51083892614](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892614); [Signature Envelope Refresh and Delivery #51083892866](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892866); [Shared Document Pathway #51083892759](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892759); [PDF E-Signature #51083892798](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892798); [Signature Portal Migration Build #51083892495](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892495); [Document Governance Stage 2 #51083892967](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892967).
- Final consolidated register: [run #51083892979](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892979): 54 suites executed, 54 passed, zero failed; register count **0**. GitHub Actions run metadata identifies the exact PR head as `50485e22dffd894dd1eef12a158971c1d608f363`. The bot comment's `Commit` field displays the synthetic PR merge ref `0a6026a`; the workflow checkout uses the exact PR head SHA, so the Actions run's `head_sha` is the authoritative tested commit.
- GitHub records PR [#1530](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1530) merged as `89c60c71862ca7cd14ed9291e9cfbfba78f7f312`.

### Production deployment evidence for merge commit `89c60c71862ca7cd14ed9291e9cfbfba78f7f312`

- Gateway Worker: [No-secret production deploy #51084954269](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51084954269) succeeded; Worker version `270fcbeb-9ea9-4781-9587-799cafb22e19`; public `/health` returned HTTP 200 and reported the deployed commit. Document-pathway V2 remained disabled, mode `disabled`, canaries `0`, and governance enforcement remained off.
- Firebase Hosting: [deploy and build verification #51084954474](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51084954474) succeeded; live index and JavaScript assets matched the exact merge commit. Admin bootstrap, claims sync, signer metadata backfill and Signature Profile migration were skipped; no Firestore rules/data migration or production login occurred.
- The legacy broad Gateway workflow [#51084954424](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51084954424) failed at its release guard after the no-secret deployment had already succeeded; its production deploy step was skipped. Its subsequent rollback step failed because dependencies were absent. It did not deploy or alter the live Worker; do not rerun it as a substitute for the no-secret workflow.
- The Cloudflare frontend Worker read-only check [#51084954597](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51084954597) reported healthy service but an older web stamp `ea24124c81afd01287918fe526a94cf9c6b8294d`. Coordinated frontend/Gateway stamp refresh is therefore tracked separately in [PR #1531](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1531).

### PR #1531 — coordinated build-stamp refresh

- Current branch head at this evidence update: `667648e92c686d038071a74aed66335eff03412b`. The final diff is limited to `.github/workflows/cloudflare-pages-deploy.yml` and `index.html`; no shared portal stylesheet, Firestore rule, secret, setting or feature flag is changed.
- [Consolidated register #51089694124](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51089694124): 54/54 suites passed, register count **0**. Security baseline, readability, Functions integrity, release build, production promotion and the other completed checks passed.
- The authenticated cross-portal browser fixture is still running at the time of this update. PR #1531 has not been merged or deployed; no merge is authorised until all required checks complete successfully.
- The separate mobile/tablet pane-control defect remains unmodified: the mobile fixed sign-out overlay intercepts the pane control, and the tablet Invitation Register EXPAND control is outside the viewport. Its fix touches shared `src/styles/` owned by Board Members, Communication and Media, Grants Intelligence, Invitation, Meeting, Members and Employees, and Signature portals. The protection gate requires a valid 72-hour repair window and complete Change Records for every affected owner. No repair-window, Change Record, guard or settings action was taken.



## Progress update — 22 December 2026, 17:45 UTC

**Current main:** `8aa5eb3044d879938ac7984604a4701b0014f504`.

### Production release evidence on current main

- Gateway production health preflight returned HTTP 200 and reported the exact current main commit `8aa5eb3044d879938ac7984604a4701b0014f504`; Documents V2 remained `false`, mode `disabled`, canary count `0`.
- Cloudflare frontend deploy [run #51123618298](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51123618298) succeeded. Worker version: `5a2b1959-00e3-4e82-8a2d-436fe6c9775b`. Live HTML reported the exact main SHA, all 9 emitted assets matched the build output, and the frontend health endpoint returned `ok:true`.
- Firebase Hosting deploy and verification [run #51123618399](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51123618399) succeeded on the same current-main release.
- Consolidated Test Failure Register [run #51123617827](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51123617827) executed all 54 registered package suites: 54 PASS, 0 failed entries.
- Signature-specific current-main checks: `email-signing-contract` [run #51123617928](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51123617928) PASS; Signature Portal Migration Build Test [run #51123618914](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51123618914) PASS; Gateway Syntax and Literal Newline Guard [run #51123618235](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51123618235) PASS.
- These checks do not constitute a production authenticated signing E2E. No production login or live Drive signing operation was performed; the owner retains the Live System Check.

### Priority acceptance disposition at this update

| Priority | Current disposition | Outstanding acceptance |
|---|---|---|
| 1 — System forms | PARTIAL / NOT VERIFIED | PR #1529 adds the controlled-document initiator review, but its current-head CI is still running after a test-label correction. PR #1510's system-form baseline has failed checks. D49-F01–F08 and F10–F12 remain NOT BUILT / NOT VERIFIED; a passing 54-suite baseline is not feature acceptance. |
| 2 — External signature pane/declaration | NOT VERIFIED | PR #1467 remains draft. `EXTERNAL_FORM_DELIVERY_ENABLED=false` and `EXTERNAL_FORM_REMINDERS_ENABLED=false` remain OFF. No feature-acceptance or production delivery evidence is recorded. |
| 3 — Requests and authorisations | NOT VERIFIED | PR #1517 is a fixture-only policy contract; it is not wired to live Gateway routes or emulator-backed request persistence. Reminder scheduling and final-destination adapters remain NOT VERIFIED. |
| 4 — Internal signature portal | PARTIAL | PR #1532's Gateway presentation and signing-path changes are on current main and deployed. The current-main signature contract and migration-build checks pass. Persistent lifecycle, completed-copy distribution and owner/invitee authenticated E2E are not certified by those checks. |

### Other blockers and preserved boundaries

- PR #1531 remains open and unmerged. Its proposed release-marker change was not needed for the successful current-main deployment above; do not treat the PR itself as merged.
- The authenticated cross-portal browser fixture still has a real responsive pane-control failure: the EXPAND control is outside the viewport at mobile/tablet/desktop test routes; the Meeting Room COLLAPSE control also measured 3.90:1 against the 4.5:1 target. The seven-owner shared-pane PR #1524 is blocked by the one-portal-per-PR protection gate. Do not bypass that gate or skip these accessibility assertions.
- PR #1490 and #1493 are closed. Their explicit D48 no-action restriction remains respected; no label, merge, close, workflow, guard, window or registry operation was performed on them in this update.
- No Firestore rules, secrets, GitHub settings, branch protection, feature flags, production records, staging data, or account configuration were changed. No production E2E, production login, or live Drive mutation was performed.
- #1503 storage-manager work and call-reduction work remain frozen. D38 remains unchanged. D44 profile archive / TRIAL deletion gates remain NOT READY and require their exact owner evidence before any data mutation.

---

## Progress update — 22 December 2026, repository review

**Current main:** `9888e8efb4128220dcf19644398fa45d5ffa41be`  
**Review boundary:** repository code, tests, CI and repository-approved code deployment only. No production login, authenticated production checks, console access, third-party agents, or out-of-repository changes.

### Current release evidence

- Main-push frontend deployment [run #51158022391](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022391): completed success on current main.
- Main-push Gateway deployment [run #51158022417](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022417): completed success on current main.
- Main-push Firebase deployment [run #51158022322](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022322): completed success on current main.
- Gateway Syntax and Literal Newline Guard [run #51158022405](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022405): completed success.
- Main consolidated test register [run #51158022423](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022423) and release build [run #51158022154](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022154) were still in progress at review time. Production E2E was skipped; no authenticated production verification is claimed.

### Priority disposition

| Priority | Status | Current evidence and outstanding work |
|---|---|---|
| 1 — System forms | AT RISK | #1394 syntax defect repaired in branch commit [1053b742](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/1053b7421d5e4cfe18ab8c1e363085fae254a918); build check queued [run #51159227881](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51159227881). #1510's `test:system-forms-baseline` has one failure entry [run #51071036349](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51071036349). #1511's staff declaration tests pass, but other form families remain uncovered. #1529's register passes; authenticated browser fixture reports pane viewport/contrast failures [run #51126195953](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51126195953). |
| 2 — External signature pane/declaration | AT RISK | #1539 profile-declaration email-signing PR merged as `7e9bb1ff6064d999941d1056b15bd74bb5330ccb`; its email-signing, syntax and release checks passed [run #51150461993](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51150461993). External form delivery #1467 remains draft, with delivery flags OFF and no current-head PR run. |
| 3 — Requests and authorisations | WILL MISS unless reduced | #1517 remains a fixture/contract slice; complete Gateway routing and persisted request lifecycle are not built. #1394 contains a limited staff-form workflow and is being repaired. |
| 4 — Signature portal | AT RISK | #1530 owner-first authentication merged as `89c60c71862ca7cd14ed9291e9cfbfba78f7f312`; its consolidated register reports 54 suites passed, zero failed [run #51083892979](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892979). #1538 office-profile attribution merged as current main `9888e8efb4128220dcf19644398fa45d5ffa41be`; portal flag remains OFF. Deployment jobs passed, but authenticated production proof is prohibited and not claimed. |

### Open blockers and dispositions

- **#1394:** its branch contained a stray branch-name line and duplicate `FORM_TYPES`, `date` and `endDate` declarations. Those lines were removed in commit `1053b7421d5e4cfe18ab8c1e363085fae254a918`. This defect was not present in the inspected main file. A build check is queued; full PR acceptance is not yet green.
- **#1510:** one failure is recorded under `test:system-forms-baseline`. The exact assertion still needs extraction from the run artifact; no expected result has been weakened.
- **#1529:** browser fixture reports an `EXPAND` control outside the viewport (ratio 0) and low contrast. Keep each portal's CSS repair separate; do not broaden a shared portal scope or bypass its guard.
- **#1467:** external form delivery remains draft and unverified. Complete its token, declaration, source-PDF integrity, signed archive and resend/revoke contracts before enabling any delivery flag.
- **#1517:** request/authorisation contracts do not yet constitute live Gateway request persistence and approval.
- **#1530 shared message:** the current Gateway still uses the generic 403 text `Sign in as the invited signer to continue.` for denied signer identities. The owner-first predicate and integration fixture are present; the same message is expected for wrong owner UID/email and ordinary invitees without an active email-link session. No production login was performed, so a real-user runtime symptom is not declared resolved by fixture evidence alone.

### Work order through 30 December

1. Finish #1394 repair and #1510's single assertion; rerun the full system-form test set on current main.
2. Complete #1467 and integrate the external-signature declaration before treating system-form external-signature acceptance as complete.
3. Implement only the minimum required request/authorisation persistence and approval sequence; defer advanced succession breadth if it threatens priorities 1–2.
4. Complete fixture-only owner/invitee signing lifecycle proof. Keep production login and authenticated production checks out of scope.
5. **Owner-only decision after final tests:** review final-test evidence, then decide whether to **open actual data access**. This is not automatic; do not enable `systemSettings/actualDataAccess` before final tests or without the owner's separate decision.

**Scope decisions:** pause TRIAL cleanup, archive-folder enhancements, storage-manager work, GIS and unrelated portal projects. Do not remove security controls, audit records, declaration validation, portal isolation or required checks.

**Owner action:** none currently required for in-scope repository work. Any step requiring out-of-repository settings, credentials, secrets, accounts, console access or third-party tools must stop pending a separate written, single-purpose authorisation.
### Evidence correction — 22 December 2026, after register/artifact inspection

- Current-main consolidated register [run #51158022423](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022423) completed **54/54 suites passed, 0 failures, 0 UNKNOWN** on exact main SHA `9888e8efb4128220dcf19644398fa45d5ffa41be`.
- Current-main release build [run #51158022154](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022154) completed success. This is build/regression evidence, not authenticated production acceptance.
- **#1510's one failure is a PR dependency, not a main defect.** The artifact for [run #51071036349](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51071036349) identifies `tests/initiator-form-review.test.mjs:6`, test “controlled document initiation opens a complete review before invoking issue or authorisation”. It expected `setReviewOpen(true)` in `src/documents/IrpaDocumentIssueWorkspace.jsx`; that implementation is supplied by [#1529](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1529). The register classifies it as `PR`, `firstSeenOnMain: no`, and reports that it did not reproduce on the base SHA. Correct order: complete #1529's required browser/portal checks and merge it first; then rerun #1510 against the resulting mainline. Do not alter the assertion.
- **#1394 is closed unmerged as superseded.** Current main already contains the 14-form Employee Payments workflow, the Gateway router, the ED route editor, and the corresponding Gateway tests. The #1394 branch was stale and contained duplicated/stray code (including duplicate declarations and misplaced imports); its post-edit CI also failed in EmployeePayments.jsx and the Gateway router/tests. It was not merged. Use current-main implementation and #1510/#1529 acceptance work instead.
### Current work log — after CI artifact and trace inspection (22 December 2026)

- **Main regression baseline:** 54/54 suites passed, zero failures, zero UNKNOWN on `9888e8efb4128220dcf19644398fa45d5ffa41be`; [run #51158022423](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022423). Main frontend, Gateway and Firebase deployment jobs also passed on this SHA: [frontend](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022391), [Gateway](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022417), [Firebase](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51158022322).
- **#1467 external form delivery:** current head `30b884b6c67d1be712855ba6f754626f0f65ab64`. Dedicated external-form acceptance passed on both [push run #51160571351](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51160571351) and [PR run #51160577359](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51160577359). Added a negative fixture: declining the required declaration cannot complete or archive the signature. Full PR checks: 45 passed, 1 failed (the inherited plist dependency audit), 36 skipped. Feature flags remain OFF.
- **#1529 initiator review:** current head `d993ff3698308b939cb4dde7f9c5d4aa9a9251a0`; 9 checks passed, 16 in progress, 12 queued, no failures at last check. Trace for the prior browser failure showed the test opened the outer issue pane but the nested “Complete form review” pane remained collapsed; the confirmation button was inert. The test now expands the nested review pane before confirmation and checks the heading. Current browser rerun: [run #51162707237](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51162707237).
- **#1510 test dependency:** its one baseline failure is the initiator-review assertion supplied by #1529; artifact classification is `PR`, `firstSeenOnMain: no`. Do not weaken the assertion. Merge #1529 after all required checks pass, then rerun #1510 against the resulting main.
- **#1511 staff-form declaration:** declaration validation and its Gateway fixtures passed; the only failed check on its recorded head was the same inherited plist audit. The declaration is not yet in current main.
- **#1540 dependency remediation:** new PR [#1540](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1540) pins transitive plist to 5.0.1 without force or a Capacitor downgrade. Its dedicated repository workflow passed lock regeneration, `npm ci`, `npm audit --audit-level=high`, frontend build and Gateway tests: [run #51162213063](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51162213063). Full PR checks are running; do not merge until they pass.
- **#1530 shared error:** main retains the generic 403 message for denied signer identity. Its owner-first fixture passes the exact matching owner case and rejects wrong UID/email and ordinary invitee access; [54-suite register run #51083892979](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51083892979). This does not constitute authenticated production proof.
- **#1394:** closed unmerged as superseded by the existing mainline 14-form workflow, ED route editor and Gateway tests. Do not revive or merge its stale branch.

**Current merge order:** #1540 dependency remediation first; #1529 initiator review next; then rerun/merge #1510 and #1511 as applicable; #1467 after its full check set is green. Keep #1467 external delivery flags OFF until code acceptance and separate activation authorization. No production login or authenticated production E2E.
### Mainline and dependency update — 22 December 2026, 21:00 UTC

- PR #1540 is merged. Main commit: `0637cac9b1322b4d19384b26223e30f19088d1b0`. The `plist` override and lockfile are now on main; the dedicated no-force audit/build/Gateway run passed: [#51162213063](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51162213063).
- Production Cloudflare frontend deployment passed on that commit: [#51164889006](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51164889006). Firebase Hosting deployment and live bundle verification completed successfully in [#51164889233](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51164889233). The workflow-dispatch-only admin bootstrap, claims sync, signer metadata backfill and Signature Profile migration steps were skipped on this push.
- Production Chromium smoke [#51165403109](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51165403109) passed public root, asset hash and six-width viewport checks. No production credentials were supplied. Its existing conditional signing-view probe is being removed; a public-only policy PR is being prepared so future smoke runs cannot navigate into Signing.
- PR #1541 is the shared initiator-review modal layer fix. It raises the dialog above global navigation and marks its inner panel non-collapsible. Its focused regression/build workflow passed: [#51164542900](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51164542900). Full required PR checks remain in progress.
- PR #1529 is the Documents Portal initiator-review implementation. Its current authenticated-browser failure is expected until #1541 merges: the review dialog layer is still old on main. The PR now includes an explicit eligible-authoriser fixture and checks that the review dialog is above navigation and its confirmation action is enabled. Do not merge before #1541 and a fresh current-head browser run.
- PR #1511 is the staff-form external-signature prerequisite declaration. Resubmission was repaired to validate and persist corrected payload while preserving the original signature declaration when omitted. Full Gateway, signature-regression, build and consolidated checks are running on current head `248c7dd2808da5c093dae707a6cbee7cb7836104`.
- PR #1510 is ready for review; its system-form baseline is dependent on #1529. Its current candidate-proof/build checks are queued. Do not merge before #1529 and a fresh baseline pass.
- PR #1467 external-form delivery is running the full required check set on current head `0c7cb54d180b0d939e3260b119ba0396276e72bb`. The current branch adds a required-declaration HTML assertion and retains the negative declaration submission test. Flags remain OFF.
- **Documentation merge blocker:** PR #1509 has 12 successful checks and no failed checks, but the merge API rejected it because 3 required status contexts are still expected and not reported for this docs-only change. Branch-protection settings are not accessible to this integration and have not been changed. The assurance document remains readable in the open PR; no merge bypass will be used.

### Current sequencing

1. #1541 shared modal fix — finish full checks and merge.
2. #1529 Documents Portal initiator review — rerun current-head browser and required checks; merge only when green.
3. #1511 external-signature declaration — finish current-head required checks and merge.
4. #1510 system-form baseline — rerun after #1529 merges; merge only after pass.
5. #1467 external-form delivery — finish required checks; flags remain OFF pending separate activation authorization.
6. #1542 public-only production smoke policy — finish focused CI; merge after checks. PR: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1542


---

## Current-main evidence correction — 23 December 2026

**Current main:** `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` ([commit](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/d0a92b9d246f98bddf6c78fc7833450f8c443bc6)). This section supersedes earlier status snapshots above where PR heads, merge states, or deployment state have since changed. Historical PASS rows above remain historical evidence for their stated SHA only; they are not current-main acceptance evidence.

### Verified merged policy and current feature disposition

- **Request-authorisation policy:** PR [#1543](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1543) merged as `d0a92b9d246f98bddf6c78fc7833450f8c443bc6`. Its scope is the policy module and tests: ordered succession without wraparound to a more senior officer, requester/inactive/Board Secretary exclusion, resolver revalidation and tier rules. It is **policy-only**, not the operational request lifecycle.
- **External form delivery:** PR [#1467](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1467) remains open at head `6db6fa5aae19f0e7d21499328c9290a4de165aad` ([head commit](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/6db6fa5aae19f0e7d21499328c9290a4de165aad)). The head now contains current main `d0a92b9d246f98bddf6c78fc7833450f8c443bc6` as its first parent (compare: ahead 158, behind 0). The prior parse failure at `src/documents/IrpaDocumentIssueWorkspace.jsx:603` was traced to a premature closing fragment before `InitiatorFormReview` and repaired in the preceding branch commit. The latest full check set is still running: 4 successful, 33 skipped, 14 in progress, 25 queued, and no failures at the last inspection; dedicated acceptance run [#51246187596](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51246187596) is queued. Do not merge until all applicable required checks and the dedicated acceptance run finish green. Keep `EXTERNAL_FORM_DELIVERY_ENABLED=false` and `EXTERNAL_FORM_REMINDERS_ENABLED=false`; neither flag was enabled.
- **Requests and authorisations:** PR [#1517](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1517) remains open and was annotated as superseded by the fresh-main implementation direction ([comment](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1517#issuecomment-7979084541)). It was not repaired, rebased or merged. The merged #1543 policy does not prove live Gateway coverage for the requested general request lifecycle. Existing Document Governance routes and inbox UI cover document-specific requests, but do not establish the full cross-category request portal, emulator-backed tracking history, two-week withdrawal, requester-selected emergency appeal, succession forwarding, or final requester My Documents/register/notification delivery. These remain **NOT VERIFIED** until separately implemented and tested from current main.
- **Meeting media governance:** the 3 failures in historical run [#51243533686](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51243533686) are obsolete deployment-workflow assertions from that run's checker. The current-main checker now asserts that the LiveKit staging workflow is retired and its jobs disabled, and that no executable deployment commands remain. Current main's `.github/workflows/deploy-livekit-staging.yml` has both jobs guarded by `if: false` and contains no staging deployment commands. Classify the three old failures as **STALE**, not current product defects; they do not establish a current-main failure. No deployment workflow was re-enabled or relaxed.

### Current-main deployment evidence

- **Gateway Worker:** the main-push deployment workflow [#51245130742](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130742) completed successfully. Its production `/health` preflight returned `ok:true` and observed commit `d0a92b9d246f98bddf6c78fc7833450f8c443bc6`; the workflow recorded an already-deployed safe no-op, so no duplicate deployment was performed.
- **Firebase Hosting web app:** verification in [#51245130652](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130652) returned HTTP 200 and confirmed the build identity `d0a92b9d246f98bddf6c78fc7833450f8c443bc6`.
- **Cloudflare frontend Worker:** public health verification in [#51245130762](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130762) succeeded. The inspected log does not emit a frontend commit/build stamp, so a commit-specific Cloudflare frontend identity is **NOT RECORDED** by that run; do not infer it from the Firebase Hosting stamp.
- Current-main security baseline [#51245131002](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245131002), Gateway syntax [#51245130743](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130743), readability [#51245130640](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130640), release build [#51245130722](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130722), Gateway deploy [#51245130742](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130742), Firebase deploy/verification [#51245130652](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130652), and Cloudflare frontend health [#51245130762](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51245130762) completed successfully on current main. The consolidated register and Firebase-free migration check were still in progress at the inspection time. Production E2E was skipped; no production login or authenticated production check is claimed.

### Live versus policy-only acceptance matrix

| Area | Evidence-backed status | What is not established |
|---|---|---|
| Ordered request-authorisation policy | Merged code and focused policy tests in #1543 | Gateway request operations, durable request timeline, task assignment UI and end-to-end destinations |
| Document Governance request flow | Existing Gateway routes, Firestore-backed governance store and Documents inbox UI | Full general-purpose requests portal, all requested action semantics and emulator-backed cross-portal acceptance |
| External form delivery | Feature implementation exists on open #1467; latest acceptance/build run failed | Merge readiness, production delivery, activation; both flags remain OFF |
| Staff-form prerequisite declaration | Merged in #1511; exact declaration choices and validation are in code | Completion of every designated form family and end-to-end external signature across all portals |
| Requester delivery to My Documents/register and notification | Existing document lifecycle code has issuance/archive functions | Authorised request-to-final-destination integration for the full requests portal |
| Cloudflare Gateway and Firebase Hosting | Main SHA confirmed by production health/build identity workflows above | Authenticated production workflows; explicitly prohibited |

**Safety boundary:** no Firestore rules, secrets, GitHub settings, branch protection, production data, feature flags or external account settings were changed. No production login, authenticated production E2E, or live Drive mutation was performed.


---

## Current-main correction — 23 December 2026

**Current main:** `710f0e598eb5fb905b2fde6cd5bfe870de582802` — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/710f0e598eb5fb905b2fde6cd5bfe870de582802

### Merges since the last recorded assurance baseline

The following PRs are recorded as merged in the 22–23 December merge window. The current-main hash above includes the complete merge history.

- [#1545](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1545) — assurance correction; merge commit `710f0e598eb5fb905b2fde6cd5bfe870de582802`.
- [#1546](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1546) — category and cascading folder/form authorisation; merge commit `d4508e6d0496b382bae13a027a5142713d094a6e`.
- [#1467](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1467) — external form delivery; merge commit `337c490ad1f19e9735b4e16302e165590da1f8eb`.
- [#1543](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1543) — ordered request-authorisation policy.
- [#1518](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1518) — internal signature lifecycle contract tests.
- [#1542](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1542) — public-only production browser smoke.
- [#1541](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1541) — initiator review modal layering.
- [#1511](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1511) — staff-form prerequisite declaration.
- [#1529](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1529) — initiator review before issue/authorisation.
- [#1509](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1509) — D49 go-live assurance baseline.
- [#1540](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1540) — plist audit remediation.
- [#1538](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1538) — OFF-by-default office-profile signature attribution.
- [#1531](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1531) — production frontend/Gateway build-stamp alignment.
- [#1539](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1539) — email-signing profile declaration and token-bound owner login.
- [#1536](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1536) — Signature Platform date picker and signature sizing.
- [#1537](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1537) — signing Gateway opening performance.
- [#1534](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1534) — Gateway signature sizing, date picker and close-tab fallback.
- [#1532](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1532) — Gateway signing exit and fitted white display.
- [#1533](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1533) — authorised-gate register visibility.
- [#1530](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1530) — owner-first signing-session authentication.
- [#1527](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1527) — signing archive-root and depth constraints.
- [#1525](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1525) — My Drive account-backup/GIS archive roots.
- [#1519](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1519) — L0 archive-root lookup.
- [#1508](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1508) — CI highlighter empty-payload handling.
- [#1502](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1502) — production Firestore call inventory.
- [#1506](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1506) — highlighter recursion no-op classification.
- [#1501](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1501) — bounded identity retries/quota handling.
- [#1505](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1505) — highlighter syntax validation isolation.
- [#1504](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1504) — highlighter main-push validation binding.
- [#1500](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1500) — main workflow validation restoration.
- [#1499](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1499) — bounded identity capacity retries.
- [#1495](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1495) — consolidated register environment coverage.

### External delivery acceptance evidence — #1467

- Merged head: `6db6fa5aae19f0e7d21499328c9290a4de165aad`; merge commit: `337c490ad1f19e9735b4e16302e165590da1f8eb`.
- The PR-head workflow set completed: **39 success, 16 conditional skips, 0 failures, 0 pending**.
- [External Form Delivery and Invoice Regression #51246189812](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51246189812) passed; Gateway run log: 1,268 passed, 0 failed, 1 skipped.
- [Consolidated Test Failure Register #51246190891](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51246190891) passed and published its register artifact.

Named acceptance tests include:
- `delivery flag is independently OFF by default and disabled routes fail closed`
- `Tier 2 INVOICE waits for ED authorisation and is not openable before send`
- `signer opens, draws, submits once, receives signed PDF and audit page, and initiator is notified`
- `valid email and exact document ownership are required; another document cannot be delivered`
- `Tier 3 Delivery Note follows its direct route and can be revoked`
- `resend rotates the token and invalidates the previous tracked link`
- `token attempts are rate limited`
- `reminders are killed by default and perform no storage lookup`
- `forwarded bearer link is rejected for a different signer and remains usable by the assigned signer`
- `expired signer link is rejected and expiry is appended to the audit trail`
- `external signer must accept the declaration before a signature can be archived`
- `Tier 2 delivery requires ED authorisation, sends a one-time link, signs, archives and downloads with the separate signed-copy token`
- `Tier 3 delivery sends directly and initiator can revoke its tracked recipient link`
- `Durable Object storage rejects mutation of previously written audit events`
- `three-day reminder sends a newly tracked link once and rotates the recipient token`
- `external delivery cannot be created when the issued source PDF is missing`
- `signature submission is rejected if the archived PDF bytes changed after invitation`

**Required-check conclusion:** all applicable triggered PR-head checks were complete on #1467's merged head; no failed or pending check remained in the observed PR workflow set. Conditional jobs were skipped by their workflow conditions, not weakened or manually bypassed.

### External activation readiness — owner decision only

Both production configuration values remain OFF in `drive-gateway/wrangler.toml`:
`EXTERNAL_FORM_DELIVERY_ENABLED = "false"` and `EXTERNAL_FORM_REMINDERS_ENABLED = "false"`. The health response reported `externalFormDeliveryEnabled=false`; the reminder setting is independently false in the checked-in production Worker configuration.

**One-step reversible delivery activation, only after written owner approval:** change only `EXTERNAL_FORM_DELIVERY_ENABLED = "false"` to `EXTERNAL_FORM_DELIVERY_ENABLED = "true"` in `drive-gateway/wrangler.toml`, then use the existing repository production Worker deployment workflow. Keep `EXTERNAL_FORM_REMINDERS_ENABLED = "false"`. Rollback is the single inverse config change to `"false"` followed by the same deployment workflow. Do not enable reminders until the cron-trigger capacity issue is resolved and separately approved.

Owner live checks before activation:
1. Confirm the deployed Worker SHA and public health, and verify the delivery flag is still OFF before the activation window.
2. Confirm the existing Durable Object binding and production Drive/SMTP credentials are configured; do not expose or rotate secrets as part of this task.
3. Confirm the canonical HTTPS `EXTERNAL_FORM_PUBLIC_URL` points to the intended production Worker.
4. Run owner-controlled recipient tests for Tier 2 ED authorisation and Tier 3 direct delivery; confirm Board Secretary denial and exact document ownership.
5. Confirm one-time token, resend/revoke, expiry, replay protection and rate-limit behaviour with a controlled recipient.
6. Confirm the signed PDF and audit page are archived against the exact source document and the initiator receives the notification.
7. Confirm monitoring and rollback operator are available. Do not test with an external live signer without explicit owner approval.

Activation is **NOT AUTHORIZED** by this readiness note. No flag was changed and no live external delivery was performed.

### Requests & authorisations — current implementation status

- [#1547 Gateway routes](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1547), head `a37c428008c2814c6e5b91337ded435a5b9dccf5`: open; CI pending. Includes create, own/assigned lists, authoriser assignment, approve/reject, tracking and audit.
- [#1548 requester/authoriser UI](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1548), head `8517ae558db4bc2aad1d53331bc58c89e045ccd0`: open; CI pending. Includes submit, inbox, request list and history.
- Destination issuance/My Documents/register integration is **not yet accepted**. It must use the existing Document Lifecycle authorization and archive paths; no direct production write or bypass is permitted.
- Two-week withdrawal, reminders and emergency appeal remain the breadth cut and are not claimed as complete.

### Current-main register and deployment status

- [Current-main Consolidated Test Failure Register #51250721781](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51250721781): 56 suites passed, 0 failed, register count 0.
- [Gateway deployment #51250721725](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51250721725): Cloudflare rejected cron trigger update with account limit error `10072`; no account setting or capacity change was attempted.
- [Google Drive Gateway deployment #51250721853](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/51250721853): bundling could not resolve `pdf-lib`, `jszip`, `fast-xml-parser`, `jose` and `unpdf` in the deployment context. Repository build/dependency correction is outstanding.
- No production login, production E2E, live request creation, live Drive mutation, Firestore rules change or flag activation was performed.


### D63 — Production Firestore live-state and actual-data gate (23 December 2026)

- Owner-confirmed Firebase Console history: production rules last published **20 December 2026 at 16:48 EAT**; earlier entries on 20 December and 19 December at 16:45 EAT; no publication between 25 November and 19 December. This is the authoritative live-publication timestamp for this record.
- Content comparison between the live ruleset SOURCE and `main:firestore.rules` remains **PENDING**. Do not infer a match from the publication timestamp or current source file.
- Rollback baseline is the immediately previous ruleset entry shown in Firebase Console publication history. `2e97b587` is not the rollback baseline.
- No rules edit, approval, publication or rollback is authorised by D63.
- The actual-data rules helper requires `systemSettings/actualDataAccess` to exist with `enabled: true`, `status: "OPEN"`, and `finalTestsAttested: true`. Create requires an open gate or a TRIAL-marked incoming record; update requires an open gate or both existing and replacement records to be TRIAL-marked; delete requires an open gate or a TRIAL-marked existing record.
- Opening the gate is an owner-only decision after final tests. The 30 December work order includes that decision as item 5; it does not instruct anyone to set the flag.
- `primaryAdmin()` still contains an exact email literal comparison in `firestore.rules` line 28. The D12 inventory records `firestore.rules` line 28 as an existing occurrence and deliberately omits the identity value from its report. This is an inventory match, not approval to remove or alter the literal.


### D65 — Compare-first authorisation and Gateway actual-data controls (23 December 2026)

- D64's single-publication authorisation is withdrawn. No rules or indexes publication/deployment is authorised. Any future publication requires a fresh, specific owner authorisation and reviewer GO after comparison.
- The existing `firestore-production-no-billing.yml` workflow combines GET release/ruleset readback with index deployment and ruleset POST/PATCH/DELETE operations. It is not safe to dispatch for a read-only comparison. Stop unless GET can be isolated without dispatching that publisher; if isolation requires workflow changes, obtain a separate owner gate first.
- `drive-gateway/src/index.js` already exposes authenticated GET `/api/system/actual-data-access`; its response includes `enabled`, `status`, and `finalTestsAttested`. The route reads `systemSettings/actualDataAccess` with the Gateway administrative token and performs no write on GET. The setting's current value has not been read for this decision. A minimal diagnostic enhancement should add an explicit `exists` boolean and remain GET-only; no POST path or setting mutation is in scope for that diagnostic.
- Until the diagnostic is reviewed, owner read-only action: in Firebase Console → Firestore Database → Data → `systemSettings` → `actualDataAccess`, inspect `enabled`, `status`, and `finalTestsAttested`; do not edit the document.
- Current source confirms the upload flow initially prepares `recordOrigin: "PRODUCTION"`, but `persistedOrigin()` converts it to `TRIAL` unless the session's ACTUAL environment and administrator verification conditions are satisfied. The displayed “Record environment” value is a presentation of the upload report's `origin`, not an independent Firestore provenance check. Do not infer that every record written today is TRIAL without inspecting the actual persisted records and build/runtime session state.
- The signature platform includes direct Firestore SDK writes to `signatures`, `signatureEnvelopes`, `signatureEvents`, and `documents`; those client writes are subject to Firestore Rules. Gateway draft/signing routes use privileged Firestore REST/administrative access and therefore need an independent equivalent gate. The complete route-by-route inventory and enforcement are not yet complete.
- Gateway actual-data enforcement must use one shared policy helper, preserve reads, allow TRIAL writes while closed, reject non-TRIAL writes while closed, and allow both when the setting is OPEN with final-test attestation. Every Gateway route writing a collection protected by the Firestore actual-data helpers must be inventoried and covered before the owner may open the setting.
- The dynamic `/{document=**}` match at the end of `firestore.rules` grants no access (`allow read,write: if false`). It cannot itself bypass named collection rules. Firestore allow rules are additive; no positive wildcard grant was identified in this catch-all.
- Opening actual-data access remains an owner-only decision after final tests AND after Gateway enforcement is implemented and verified. Do not set the setting under D65.
