# Central organisational authorisation migration

## Policy boundary

All IRPA organisational applications, operational requests, and related authorisation decisions are to be initiated, decided, and audited through the **Authorisation & Approval Portal**. Review is optional and is never a prerequisite for submission, authoriser assignment, an authorisation decision, or progression to an authorised destination. Where useful, a subject-matter review or consultation may be requested and recorded, but it is advisory and non-blocking. The operational source portal remains the place to execute work and maintain its domain record; it must not create a second independent approval authority.

The Employee / Staff Portal remains separate for an employee's personal applications and personal employment requests. Those records must not be exposed to organisational approvers merely because the employee uses the same identity.

## Application inventory

The central registry at `src/authorization/organizationalApplicationRegistry.mjs` identifies the organisational application domains and their request categories:

- Procurement: procurement requests, sourcing/RFQs, purchase-order authorisation and contracts.
- Finance & Administration: budget/reallocation, funding commitments, payment/expense authorisation, travel and assets.
- Institutional Human Resources: establishment, recruitment, training and organisational assignments (not personal staff applications).
- Information Technology: IT service, system/access, infrastructure and data/security exceptions.
- Programmes & Field Operations: programme/project, field deployment, GIS/data collection and research activities.
- Grants & Resource Mobilisation: donor/grant applications, resource mobilisation and compliance/reporting.
- Communication & Media: media activities, publications, public information and outreach events.
- Governance & Administration: policy, institutional decisions, risk/compliance exceptions, reports and controlled records.

The registry is a scope catalogue, not a grant of access. Existing role, appointment, delegation, approval-scope, identity and separation-of-duties checks continue to control each action. The current generic Authorization workflow still has an Executive Director-only approver rule in its Firestore policy; it is not yet a general delegated-approver engine. No additional approving roles are enabled by this registry.

## Procurement initiation boundary

Procurement Request is initiated only in Authorisation & Approval under the Procurement Request category. It is not an issuable form in Documents Portal. Request for Quotation (RFQ) and subsequent procurement execution documents belong to the Procurement Portal and may be initiated there only as downstream operational work linked to an approved central authorisation. The Procurement Portal must consume the authorised request as its delivery/inbox item; it must not create a second independent Procurement Request. Historical issued records and references remain readable and are not deleted.

## Workflow contract

1. The requester submits an organisational request in Authorisation & Approval; the source module and linked source record/reference are retained.
2. The portal records the requester, authorising officer, implementer, request category, requested action, justification, authority basis, budget/funding details where applicable, risk/compliance declarations, supporting evidence and decision deadline. A reviewer/consulted party may be recorded only when consultation is useful; that field is optional and may be absent.
3. The authorising officer is resolved from current appointment and applicable delegation, and makes the authorisation decision. The requester cannot approve their own request. Required separation-of-duties rules apply to the requester, authoriser and implementer where the governing policy requires them; an optional reviewer is not a mandatory workflow actor.
4. Review is never a gate: a request must be submittable, assignable to its authorising officer, decidable and able to progress without a reviewer. An unassigned, unavailable, pending or non-responsive reviewer must not block, pause, return or veto the request.
5. Optional review or consultation may provide evidence or advice to the authorising officer, but it does not transfer or replace the authorising officer's decision authority. A person acts as authoriser only when independently eligible through appointment/delegation, not because they are labelled a reviewer.
6. Approval is not implementation. Source applications may execute only after the central authorisation state and any separately mandated domain controls permit it. A control explicitly required by law or an applicable IRPA policy (for example, a budget verification or security control) must be modelled as that named control, with its own owner and evidence, not as a generic mandatory review stage.
7. Every decision and hand-off remains attributable and auditable. Existing source records are retained; migration must not delete or silently rewrite them.
8. Existing domain-specific approval APIs are retired only after equivalent central workflow, data linkage, permission enforcement and regression coverage are verified.

## Review policy

Review is optional, request-specific and advisory. No organisational request category or tier acquires a mandatory reviewer merely by entering the central portal. The portal must not require a reviewer name, reviewer UID, review completion, a review queue transition or a reviewer response before it accepts a request, resolves an authoriser, permits the authoriser to decide, or releases an authorised request to its destination. Where consultation is useful, it may occur before or alongside the authorisation decision and its record may be attached to the audit trail; absence or delay of that consultation must not stall the workflow. A reviewer has no approval, rejection, return or veto power by virtue of the reviewer label.

A substantive control that is expressly required by applicable law or an IRPA policy remains enforceable as a distinct domain control. It must be named and justified as that control, assigned to its accountable office, and evidenced independently; it must not be disguised as a universal reviewer stage.

**Legacy compatibility notice:** The existing generic `Authorization` client workflow and its Firestore rules still encode a required `reviewerUid` and an `Under Review` transition before authorisation. That legacy behavior conflicts with this policy and is migration debt, not the governing rule for new central requests. The new central request/Gateway workflow must not inherit that reviewer prerequisite. Removing the legacy requirement requires a separate security-reviewed code and Firestore-rules migration; this policy-only change does not alter or deploy Firestore rules and does not claim the legacy path is already compliant.

## Authority-engine prerequisite

Before migrating each application's live decision path, the central workflow must resolve the authoriser from the current Employee Register appointment and active, approved, in-date, portal/document-scoped delegation. It must enforce requester/authoriser/implementer separation, prevent self-approval, apply the DIO-first rule for ED-originated claims and requests where applicable, deny Board Secretary approval powers, and fail closed when no eligible authority exists. No reviewer assignment or reviewer action is part of authoriser eligibility resolution. The existing generic Firestore policy is currently ED-only; therefore this PR does not grant new approver roles or disable legacy source approvals. The authority-engine and Firestore-rules migration is a separate security-critical slice and must pass shared-file ownership checks and the required rules approval/deployment gates.

## Staff-portal exclusion

Employee personal applications remain in the Staff Portal. This includes personal leave, advances and individual employment-benefit requests. The organisational portal may handle institutional HR decisions (for example, recruitment establishment, training budgets and organisational assignments) but must not become a second staff self-service inbox.

## Workspace space budget

The central portal uses a responsive workspace budget:

- 12-column desktop, 8-column tablet and 4-column mobile layout.
- Minimum workspace card width: 240 CSS px; cards collapse to one column on narrow mobile viewports.
- Maximum content width: 1,440 CSS px, with fluid page gutters.
- Minimum interactive control height: 44 CSS px.
- Grid and flex children use `min-width: 0`; long labels and record references wrap.
- Data tables may scroll inside their own bounded region; the page itself must not gain horizontal overflow.
- Preserve readable typography, visible focus, contrast, and keyboard/touch operation.

## Migration and release gates

This initial integration establishes the central scope registry, portal directory, request categories, source-portal context capture, and cross-portal navigation links. It does **not** by itself prove every source application's legacy decision path has been retired.

For each source application, the remaining migration slice must:
- inventory every create/submit/approve/reject/return/implement transition and its Firestore/Worker enforcement, including any legacy reviewer gate that must become optional or be bypassed by the central path;
- route the authorisation decision through the central portal and preserve source-record linkage;
- deny duplicate legacy client-side approval paths only after server-side parity is tested;
- add requester/authoriser/implementer visibility and audit tests; verify optional reviewer consultation is non-blocking;
- test submission and authoriser decision with no reviewer, optional consultation without workflow blocking, current appointment, delegated authority, self-approval, revoked/expired grant, role change, and fail-closed cases;
- verify production data compatibility without deleting historical records.

Firestore rules are shared co-owned assets. This branch does not change or deploy Firestore rules. Any later rule migration requires a separate exact diff review, co-owner checks and the required owner approval after the final rules commit. Production deployment must follow green required checks, merge protection and live health verification.

## Release status

This PR is a foundation slice only. The central portal catalogue, category intake, source metadata, dashboard visibility and workspace layout are established here; live retirement of legacy Procurement, Finance and other application-specific approval paths is not included and must not be inferred from merging this slice.
