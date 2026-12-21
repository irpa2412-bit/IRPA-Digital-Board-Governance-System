# IRPA-DBGS Decision Register

**Register rule:** Append-only. Preserve decision IDs, dates, versions, deciding offices, exact wording and supersession history. A later owner instruction overrides earlier reviewer advice where D1 applies. Do not rewrite or delete superseded entries; record the superseding entry separately.

| ID | Date | Version | Supersedes | Deciding office | Decision |
|---|---|---|---|---|---|
| D1 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Reviewer advice is adopted as owner decisions; any later owner instruction overrides it. |
| D2 | 20 Dec 2026 | v1.0 | — | Owner (D1) | /principles is a static page under public/; no change to src/main.jsx, no CDN, no network requests, no auth code. Dashboard panel and build-stamp link kept. |
| D3 | 20 Dec 2026 | v1.0 | — | Owner (D1) | /principles is public; no personal data. |
| D4 | 20 Dec 2026 | v1.0 | — | Owner (D1) | PR #1391 closed unmerged; Primary Administrator conversion follows D12. |
| D5 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Exact DEPLOY RULES confirmation must exist in the production rules workflow. SUPERSEDED by D5a. |
| D5a | 20 Dec 2026 | v1.1 | D5 | Owner (D1) | Supersedes D5. Prove whether the confirmation exists. If yes, update the test to assert the confirmation and the actual publish method; if no, restore it. Never weaken the test. |
| D6 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Slim rules only if the worst-case expression count exceeds 700 of 1,000; measure on main first. Any rules publication is by the owner via console after reviewer diff review. |
| D7 | 20 Dec 2026 | v1.0 | — | Owner (D1) | DIO: read-only full content throughout, including L3 by office designation, every read logged, conflicts rerouted; approves only as configured final stage. |
| D8 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Escalation: acknowledge 1 business day, complete 2; urgent forms 4 business hours / 1 business day. Calendar: Mon-Fri excluding Tanzanian public holidays, maintained by the ED office. |
| D9 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Final fallback: Office of the ED; if the ED office is applicant or conflicted, the Board through its designated office; Board Secretary confers no approval authority. |
| D10 | 20 Dec 2026 | v1.0 | — | Owner (D1) | In-flight items keep route snapshots unless an explicit migration decision applies; revocations apply immediately. |
| D11 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Pilot order: Document Governance, then Finance, then staff forms, signing, rest. |
| D12 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Primary Administrator: inventory, shadow an office-appointment path, switch, then remove email literals; documented recovery so administration is never locked out; CI guard report-only for existing violations, blocking for new. |
| D13 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Funds Availability: applicant fields = amount, currency, period, programme/activity, justification, supporting reference; Section B Finance verification; Section C ED office (any valid delegate); one approval record; Procurement blocked until Section C Approved. |
| D14 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Emergency Loan: applicant owns amount, requested repayment period (max 60 months), urgency justification; HR owns eligibility; Finance owns verified schedule and monthly recovery; ED office decides. |
| D15 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Levels: L1 Funds Availability, Leave Cancellation, Return from Leave; L2 all other money, leave and payment forms, bank-detail change, bank verification, Salary/Payroll Payment form; L3 medical declaration, medical reimbursement, grievance, safeguarding, disciplinary, confidential personnel investigation, salary records (payroll calculations). |
| D16 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Applicant may raise level upward only, on L1 and L2 forms except Funds Availability; reviewers may escalate with reason; de-escalation needs the ED office. |
| D17 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Attachments: applicant uploads supporting evidence; ownership and masking follow the field supported; departments upload their own verification evidence. |
| D18 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Declarations: once at the end, scoped, never blocking, escalated if outstanding; wording approved by the ED office with HR (draft: "I handled this form only to the extent my office was authorised to access, under its confidentiality level. I have not disclosed or copied its content outside the authorised route. Any consultation or oversight read I made is listed."). |
| D19 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Outage: approvals queue and resume automatically; alert the ED office after 30 minutes; manual continuity procedure ledgered afterwards. |
| D20 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Withdrawn: materialized grants, "named reviewer", "named assignee", declarations blocking the archive seal. |
| D21 | 20 Dec 2026 | v1.0 | — | Owner (D1) | One publisher per resource: Firebase Hosting workflow must not deploy Firestore rules/indexes; the dedicated confirmed workflow owns them. |
| D22 | 20 Dec 2026 | v1.0 | — | Owner (D1) | Workstream ownership: one agent per workstream; the release/docs agent does not touch the principles PR (#1438). |
| D23 | 20 Dec 2026 | v1.0 | — | Owner (D1) | The form-governance inventory is system-wide. It includes the 14 staff forms, category-driven organisational authorisation forms, all document requests and document types including INVOICE and Cash Receipt, Finance journals/payments/expenses/donor-funder/budget/funding/commitment surfaces, procurement forms, signature requests, meeting/Board forms and every other form-like surface found. Each entry records source file, storage collection, initiator, approval path and L1/L2/L3 classification. D15 governs staff-form classification; IRPA principles govern other forms. Any new/unclassified form defaults to L2 and must be registered before submission. |
| D24 | 20 Dec 2026 | v1.0 | — | Owner (D1) | A single versioned form-governance configuration is authoritative for every form type and is enforced by Gateway. It defines field-owning office, applicant visibility/editability, stage readers and confidentiality level. Per-field ownership/classification rules are not to be added to firestore.rules. Existing approval workflows and the single approval record per operation remain unchanged. Cash Receipt remains on the Document Governance path. |
| D25 | 20 Dec 2026 | v1.0 | — | Owner (D1) | The reusable #1426 applicant pre-submission review applies to every initiator workflow across web, PWA and Android. It must show the level badge and plain-language explanation, "Who will see my information" panel, route banner and locked-field labels; applicant validation is limited to applicant-owned fields; masked values and keys are absent from payloads. Draft QR contains only an opaque reference resolved after authentication to the viewer's own projection. Draft PDF and print show only that viewer's projection. The D11 domain rollout plan and mandatory coverage/security/compatibility tests in the V4.1 design note are required before implementation. |

## Supersession and interpretation

- D5 remains in the historical record and is superseded by D5a.
- D20 is a withdrawal decision; the withdrawn concepts must not be reintroduced as active policy.
- D23–D25 are owner-directed V4.1 additions and do not supersede existing domain approval workflows or the one-approval-record invariant.
- D1 governs the precedence of later owner instructions over adopted reviewer advice.
- D1–D22 reproduce the owner-supplied wording dated 20 December 2026. D5a is v1.1 and explicitly supersedes D5; all other rows retain their supplied version and date. D23–D25 are v1.0 additions. The deciding office is recorded as Owner (D1) for each owner-supplied decision; no operational office was inferred as the decision maker.
