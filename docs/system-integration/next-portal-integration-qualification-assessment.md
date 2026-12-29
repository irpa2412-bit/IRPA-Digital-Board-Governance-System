# Next-Portal Integration Qualification Assessment

**Status:** Draft assessment for owner review; not a release approval.  
**Purpose:** Identify which existing IRPA-DBGS portals are suitable to connect after the owner-selected first authority chain.  
**Assessment basis:** Source and documentation review of the repository's current `main` tree, including the portal/workflow gap register, SRS inventory, form execution registry, Finance/Procurement authorization proposal, Research Evidence Exchange, portal protection register, and portal-specific documentation. This is a source-level assessment; it is not proof of live production behavior.

## 1. Fixed integration order

The first authority chain remains exactly:

**PCU → Administrative Profiles & Archives → Authorization & Approvals**

This sequence is not changed by this assessment. The three portals are the authority foundation; later portals consume only the minimum verified context or action result needed for their own workflows. A connected portal retains its own records, workflow, validation, data classification, audit, permissions and release cadence.

## 2. Executive assessment

| Candidate | Relationship to authority chain | Assessment | Recommended order |
|---|---|---|---:|
| Finance Portfolio | Uses verified institutional initiator/approver context and returns finance decisions/status references | **High value; qualify after the authority chain. Blocked on organisational mapping and full transition enforcement evidence.** | 1 |
| Procurement Portal | Uses initiator/approver context; must exchange Finance hand-off and PO references while enforcing cross-workflow separation of duties | **High value; qualify independently after Finance. Do not make it dependent on Finance deployment.** | 2 |
| Members & Employees / Employee Payments | Supplies personnel and engagement evidence to Administrative Profiles; staff forms and payment requests need common authority context | **Strong adjacent integration candidate. Personnel source-of-truth boundaries must be explicit; do not duplicate personnel records in PCU or Authorization.** | 3 |
| Documents Portal | Carries source documents, supporting evidence, classifications and lifecycle references for many workflows | **Cross-cutting dependency, not an authority provider. Integrate through narrow document references and classification-aware retrieval only.** | 4 |
| Signature Portal | Provides authenticated signing evidence for workflows that require signatures | **Cross-cutting service candidate after document classification and authority contracts. Signing must remain separate from approval and authorization.** | 5 |
| Meeting / Resolutions / Voting / Actions / Decisions | Supplies Board and management decision evidence and governance workflow references | **Good governance-context integration after the first chain; preserve Board-only records and existing meeting isolation.** | 6 |
| Research, Statistics and Knowledge | Can provide approved research outputs and evidence to other portals | **Defer broad integration. Restricted research clearance and custodian controls remain explicit blockers.** | 7 |
| Grant Intelligence & Funding Opportunities | Supplies opportunity, donor, proposal and funding pipeline references to programme and Finance workflows | **Suitable for limited metadata/reference exchange; no donor contact, application submission or funding approval authority.** | 8 |
| Reports / Audit Trail / Risk Register | Consumes authorized events and records for oversight, reporting and risk monitoring | **Read-only downstream integration after source event contracts and access scopes are stable.** | 9 |
| Communication & Media | Consumes approved publication material and status | **Low priority for authority integration; connect only approved content/status references. Publishing remains a separate controlled workflow.** | 10 |

The order is a technical qualification recommendation, not a decision about IRPA's institutional structure, portal ownership or staff authority.

## 3. Finance Portfolio — first candidate after the authority chain

### Existing relationship and value
- Finance has its own portal and approval workflow. The SRS defines actual/trial, period and currency-scoped summaries and requires direct server-side denial for non-Finance access.
- The existing Finance/Procurement proposal identifies the Finance UI, Worker approval routes, approval task inbox, initiator/approver grants and action audit metadata.
- Finance needs verified initiator identity, current appointment/delegation and applicable authorization context. It should return only the decision/status/reference required by the originating workflow.

### Qualification blockers
1. The portal/workflow gap register records legacy Finance predicates using `department == "Finance & Administration"` and legacy Finance Unit / Accounting Unit values. These do not yet map safely to the approved three-level directorate / department / unit hierarchy.
2. The Finance/Procurement proposal explicitly states that the Firestore rules proposal is not applied. Existing client-side transition paths remain a residual bypass risk until the exact rules and server enforcement are separately reviewed and approved.
3. Finance, Finance Approvals and Finance Reports need a complete action-by-action transition inventory: reads, creates, edits, status transitions, attachments, references, actual/trial separation, audit and recovery.
4. Finance access must not be inferred from PCU duty assignment, department labels, Administrator status or a typed identity. Resolve current authenticated UID against the authoritative personnel/appointment/delegation records.
5. Existing payment confidentiality, owner/ED/DIO visibility boundaries, payment-sheet controls and no-self-authorization rules must remain intact.

### Safe connection contract
- Inbound: verified actor UID, current institutional appointment/delegation result, relevant request reference and approved workflow context.
- Outbound: finance task state, recorded decision reference, budget/funds confirmation reference where authorized, payment record reference and audit correlation ID.
- Never expose full finance records or confidential particulars through a general authority inquiry.
- No portal-to-portal direct writes; Finance owns Finance records and Finance state transitions.

**Disposition: Candidate 1 — qualification required before any live connection.**

## 4. Procurement Portal — second candidate after Finance

### Existing relationship and value
- Procurement has its own request, RFQ, purchase-order, delivery and verification workflow. The SRS requires unique references, valid specifications/budget/requester and recorded approval decisions.
- The existing proposal identifies Worker routes for Procurement PO initiation and approval, plus a Finance hand-off.
- Procurement has a specific separation-of-duties relationship with Finance: the PO initiator must not approve the related Finance payment; the Finance approver recorded on a procurement request must not approve that same PO.

### Qualification blockers
1. The gap register records legacy Procurement predicates requiring `department == "Finance & Administration"` and `unit == "Procurement Unit"`, plus legacy department/unit catalogues. The approved three-level structure is not yet represented in those predicates.
2. The proposal's Firestore rules changes are explicitly not applied. Client-side transitions for PO authorization and delivery hand-off therefore remain a separate enforcement issue; Worker rejection alone does not prove direct Firestore writes are blocked.
3. Procurement must be independently qualified for request creation, RFQ, supplier evidence, evaluation, PO generation, delivery notes, receipt/verification, cancellation, amendment and Finance hand-off.
4. Preserve Procurement's native supplier/specification/competition controls, record references and audit. Do not reduce Procurement to a generic Authorization form.
5. Validate the Finance–Procurement SoD rules with cross-portal tests, including changed/revoked initiator grants, reassignment, repeated actions and concurrent decisions.

### Safe connection contract
- Inbound: verified requester/initiator context, procurement-specific authority result, approved budget/reference context and source request reference.
- Outbound: procurement request/PO/delivery/verification references and authorized status/decision metadata.
- Finance receives only the hand-off needed for its own review; Procurement receives only the Finance decision reference/state needed for its next stage.
- Finance and Procurement remain independently deployable. Neither portal may require the other's release to load or complete unrelated native workflows.

**Disposition: Candidate 2 — qualify after Finance; do not connect as a coupled release.**

## 5. Members & Employees / Employee Payments

This is the closest personnel-domain neighbour to Administrative Profiles & Archives. It should be assessed as an adjacent source integration, not treated as a replacement for PCU or the Administrative Profiles archive.

Potential exchange:
- Administrative Profiles may resolve identity, current employment/engagement, appointment and role-assignment references from the authoritative personnel record.
- Employee Payments may consume verified person/engagement references and the Authorization chain's action-time authority result for staff-form requests.
- The personnel portal retains its own employee/member lifecycle, staff forms, supporting evidence and employment records.

Qualification requirements:
- Define which record is authoritative for identity, employment/engagement, appointment, Secretariat assignment and delegation; avoid duplicate master records.
- Keep volunteer/employee/Board capacities distinct. A job title or volunteer status does not create financial, procurement, signing or administrator authority.
- Trace every staff form through submit, review, approval, return, cancellation, external-signature declaration, completion and archive.
- Preserve form-level classification, field ownership/masking, applicant rights, evidence ownership and payment confidentiality.
- Protect the registered portal paths and run their existing lock tests. The current portal protection register marks Members and Employees as protected.

**Disposition: Candidate 3 — strong value, but sequence after Finance/Procurement qualification unless a specific personnel dependency blocks the authority chain.**

## 6. Documents and Signature — shared transaction services, not authority sources

### Documents
Documents is a source-document and archive lifecycle service. Its safe integration is reference-oriented: document ID, source portal, owner, classification, lifecycle state, version/hash and authorized retrieval route. A cross-portal inquiry must not become a new read permission.

Required gates:
- Complete source-portal-to-classification crosswalk, especially research-origin attachments and translated documents.
- Preserve owner, department, classification, retention, sharing grants and source references at the Gateway.
- Verify that translation, preview, retrieval and archive routes cannot inherit generic Administrator access or bypass the source portal.
- Do not duplicate source files or create a second document approval record.

### Signature
Signature is evidence of a signer action, not a substitute for institutional approval. The integration may return envelope ID, signer identity, signed-field status, timestamp, signed artifact reference and audit correlation. It must not allow a bearer invitation to authorize a financial action, expose another signer's content, or bypass the authenticated authorizer login requirement.

Required gates:
- Preserve independent signer authentication and server-side UID/authority verification.
- Keep signature declaration, signer assignment, document classification and signature completion distinct from Authorization & Approvals decisions.
- Preserve ED stamp continuity: ED-only Gateway enforcement, Administrative Profiles stamp management, PDF/DOCX path behavior, original-byte/SHA-256 restoration, EAT audit and legacy .doc refusal. Stamp authority must not transfer to PCU or another portal.
- Both portals have protected paths and portal-specific lock tests; do not change their internals through a generic integration PR.

**Disposition: Candidates 4–5 — define narrow contracts; defer runtime integration until source classification and signing/approval separation are verified.**

## 7. Governance workflows: Meetings, Resolutions, Voting, Actions and Decisions

These modules can provide governance context to Authorization & Approvals where a decision, resolution or Board mandate is the authority basis. Exchange only the exact reference, status, effective date and authorized decision metadata required by the target workflow.

Gates:
- Board records remain governed by Board-specific access and confidentiality. An ED operational role does not grant general Board-paper access; Board Secretary governance status alone does not confer operational approval.
- Meeting/Board signer choices do not appoint legal signatories. Verify the applicable resolution, bank mandate, approved delegation or other source instrument.
- Keep Meeting Portal's independent records, participant access, votes, attendance signatures, deletion controls and audit.
- Preserve source workflow ownership: a target portal may link to a resolution but cannot edit or rewrite it.

**Disposition: Candidate 6 — good next governance-context integration after the core authority and finance/procurement work.**

## 8. Research, Grants, Communications and oversight consumers

### Research, Statistics and Knowledge
A federated read view already exists in Research Evidence Exchange and requests source records through the user's existing Firestore authorization. That is a useful pattern, but it does not establish a complete cross-portal security contract.

The gap register records a restrictive research model: separate active Research Authority and Research Custodian appointments, explicit clearance state/classification/approver, and source-portal reviewer permissions. No title, department, Administrator status or Published state alone grants access. The Documents classification crosswalk remains open.

**Disposition: defer broad integration; allow only explicitly cleared, source-authorized records after the source classification gap is closed.**

### Grant Intelligence & Funding Opportunities
The SRS limits this portal to source-backed opportunity discovery, eligibility/alignment analysis and internal drafting. No donor contact or application submission occurs. A narrow connection can expose opportunity/proposal/funding-source references to Programme and Finance workflows, without granting authority to commit, accept or disburse funds.

**Disposition: metadata/reference-only candidate after Finance qualification.**

### Communication & Media
The portal has editorial planning, content review, approval and publishing workflows. External platform account inventory is not proof of a live OAuth connection. Publication is a distinct controlled action and must remain OFF until separately authorized. Other portals may provide approved publication references; Communications must retain its own publication approval and provider audit.

**Disposition: low-priority, approved-content/status exchange only.**

### Reports, Audit Trail and Risk Register
These are downstream consumers. They should receive only authorized, purpose-limited events and summaries after source event contracts, classification propagation, read logging and access scopes are stable. Audit data must not be exposed through broad dashboard or report joins.

**Disposition: last-stage read-only consumers; no source-of-truth or approval authority.**

## 9. Recommended sequencing and merge conditions

1. Complete and review the first authority-chain contract: **PCU → Administrative Profiles & Archives → Authorization & Approvals**.
2. Qualify Finance independently: three-level org mapping, complete workflow/write inventory, current server-side authority checks, direct-write enforcement, actual/trial separation, audit and existing portal-lock regressions.
3. Qualify Procurement independently: same org mapping and enforcement gates, plus full Finance–Procurement SoD and lifecycle regressions.
4. Connect Finance to the authority chain through a versioned, read-minimum adapter; verify it does not require Procurement to deploy.
5. Connect Procurement to the authority chain separately; verify Finance hand-off/SoD without coupled deployments.
6. Qualify Members & Employees / Employee Payments, then Documents and Signature as separate service contracts; preserve their protected paths and stamp/signature boundaries.
7. Add governance, research, grants, communications and oversight consumers only after their domain-specific gates are met.

Before merging the integration hub PR:
- Include this assessment as an explicit qualification plan, not as proof that candidate portals are already qualified.
- Keep all runtime switches OFF and do not add an activation side effect to merge.
- Confirm the exact current portal protection records/windows and lock tests for every future implementation path.
- Require per-candidate contract tests, source authorization tests, cross-portal denial tests, timeout/degraded-mode tests, audit tests and exact-SHA regression evidence.
- Resolve the Finance/Procurement org mapping and un-applied direct-write enforcement issues before enabling either connection.
- Resolve the research-to-Documents classification gap before any generalized research document exchange.
- Keep ED stamp and signature regressions as explicit acceptance gates for changes touching document/signature/Gateway paths.
- Obtain separate owner authorization for any protected-path implementation, rules change, deployment or connection activation.

## 10. Evidence reviewed

- `docs/org-structure/PORTAL_WORKFLOW_ALIGNMENT_GAPS.md` — Finance/Procurement legacy predicates; Research Authority/Custodian and Documents crosswalk gaps; role-literal crosswalk.
- `docs/srs/SRS.md` — MOD-17 through MOD-24 and the module/sub-portal inventory.
- `src/authorization/formExecutionRegistry.mjs` — canonical executable catalogue and destination routing for Documents/Finance/Procurement, staff forms and organisational forms.
- `src/components/ResearchEvidenceExchange.jsx` — federated read view using the user's existing Firestore authorization.
- `docs/proposals/ed-initiator-finance-procurement-authorisation.md` — Finance/Procurement Worker routes, initiator/approver grants, SoD and the explicit NOT-APPLIED Firestore rules proposal.
- `docs/portal-protection/portal-register.json` — protected portal paths and lock-test declarations for Members & Employees, Signature, Meeting, Communications and Grants.
- `docs/COMMUNICATION_MEDIA_PORTAL.md` — separate editorial/publishing workflow and external-platform boundary.

**Limitations:** This is a documentation/source review, not a fresh exhaustive runtime trace of every portal action, a live access test, a Firestore rules publication review, or production verification. Any unverified behavior must remain NOT VERIFIED until independently tested.
