# IRPA-DBGS System-Wide Forms and Institutional Authority Integration Hub

**Status:** Draft integration contract; qualification-first  
**Target branch:** `main`  
**Repository:** `irpa2412-bit/IRPA-Digital-Board-Governance-System`  
**Baseline:** `01bfa9a4c3d534a6bcd7a4f32db49541a03dcbd0`  
**Owner scope:** IRPA-DBGS code development. This document does not authorize merge, deployment, Firestore publication, production data changes, or changes to protected portal internals.

## 1. Purpose

Establish one integration hub connecting four institutional components:

1. **Roles Assignment Portal** — institutional parent route and source for Secretariat operational role assignments.
2. **Administrative Profiles & Archives** — personnel identity, Employee Register, appointments, role-assignment references, delegation records and history.
3. **Authorization & Approvals** — common operational route for authorization requests, checks, decisions and audit references.
4. **Universal Forms Catalogue** — one authenticated, read-only catalogue/search surface for all available working forms, discoverable from every qualified portal.

These are shared institutional services, not competing portal-specific systems. Portal adapters are connection outlets. A portal does not become integrated merely because a navigation link exists.

## 2. Main-branch integration hub

This PR targets `main` and defines the shared contracts and qualification path. Each portal connects through a small adapter boundary to the hub. The adapter must:

- preserve the portal's existing workflow, record identity, URL, data classification and execution logic;
- consume shared catalogue and authority contracts rather than maintaining competing common officer lists;
- preserve the originating portal, record ID, form ID and authorization reference;
- make no authorization decision locally when central authorization is required;
- be independently switchable, with its integration flag OFF by default and an effective kill switch;
- fail closed when the adapter, shared service, identity resolution or authority check is unavailable;
- avoid changing the portal's internal implementation until that portal's own qualification and protection requirements are met.

The hub is not a new universal workflow engine and must not duplicate forms, workflow records, delegation records or approvals.

## 3. Qualification before connection

Every portal outlet starts in `NOT_QUALIFIED`. The order is deliberate: inventory, contract mapping, adapter implementation, isolated verification, owner-authorized protection window, then activation only through separately authorized release controls.

Qualification states:

| State | Meaning | May serve live portal traffic? |
|---|---|---|
| `NOT_QUALIFIED` | Portal not yet assessed against the shared contract | No |
| `INVENTORIED` | Existing forms, workflows, identity sources, permissions and lock tests documented | No |
| `CONTRACT_MAPPED` | Adapter inputs/outputs and preservation requirements reviewed | No |
| `ADAPTER_DRAFTED` | Adapter code exists behind OFF-by-default flag and kill switch | No |
| `VERIFIED` | Relevant unit, integration, security, regression and portal-lock checks pass on exact SHA | No, pending separate release authorization |
| `OWNER_RELEASE_AUTHORIZED` | Explicit owner approval and applicable protection/release prerequisites are recorded | Only within the exact authorization |
| `CONNECTED` | Adapter enabled under the separately authorized release | Yes, within its approved scope |
| `SUSPENDED` | Kill switch or failed health/security gate disables the adapter | No |

A failed check returns the outlet to a non-connected state. No portal may be promoted based solely on another portal's qualification.

### Qualification checklist

A portal qualifies only when all applicable items are evidenced:

1. Portal owner/path inventory and exact protected files are identified.
2. Existing forms are mapped to canonical form IDs, origin portal, availability status and original workflow destination.
3. Current identity and personnel resolution are documented; no typed email, client role label, link or form visibility is accepted as proof of authority.
4. Current appointment, role assignment and delegation semantics are mapped without conflating the three record types.
5. The portal's existing permission checks, data classifications, workflow logic and audit records are preserved.
6. Adapter contract tests prove fail-closed behavior and origin-reference round-tripping.
7. No self-authorization/self-approval or other existing separation-of-duties restriction is weakened.
8. The portal's own lock tests and dependent shared tests pass unchanged.
9. The exact branch SHA, workflow runs, test results and remaining failures are recorded.
10. The portal's required owner-authorized protection window and release approval exist before protected changes or activation.

## 4. Portal connectivity outlets

The outlets below are planned integration points, not claims that these portals are already connected. The portal-protection register remains authoritative for protected paths and dependent lock tests; the table is an integration worklist and must be reconciled against the current register before each portal change.

| Portal / component outlet | Planned hub connections | Initial state |
|---|---|---|
| Roles Assignment Portal | Publish current Secretariat operational assignments to the institutional authority contract; retain assignment history and effective dates | `NOT_QUALIFIED` |
| Administrative Profiles & Archives | Supply verified personnel identity, appointments, assignment references and active/historical delegation references | `NOT_QUALIFIED` |
| Authorization & Approvals | Receive authorization requests, resolve current system-assigned checking/approving officers, record decisions and return decision references | `NOT_QUALIFIED` |
| Documents / Document workflows | Universal form discovery; central authorization handoff where required; preserve existing document workflow | `NOT_QUALIFIED` |
| Finance | Universal form discovery; shared initiator/approver resolution; retain Finance-specific restrictions and independent ED-originated request controls | `NOT_QUALIFIED` |
| Procurement | Universal form discovery; shared authority resolution; retain purchase-order stage separation and procurement/finance controls | `NOT_QUALIFIED` |
| Members and Employees | Discover available forms; consume verified personnel/appointment context without replacing its protected personnel workflows | `NOT_QUALIFIED` |
| Board Members | Discover available forms; preserve director/governance boundaries and prevent governance-only roles from gaining operational approval authority | `NOT_QUALIFIED` |
| Meeting | Discover available forms; preserve meeting-specific records, signatures, voting, resolutions and isolation controls | `NOT_QUALIFIED` |
| Signature | Discover available forms; preserve signature security, authenticated authority checks and existing signing workflows | `NOT_QUALIFIED` |
| Invitation | Discover available forms; preserve invitation identity, activation and quorum controls | `NOT_QUALIFIED` |
| Grants Intelligence and Funding Opportunities | Discover available forms; preserve grant pipeline and funding-source controls | `NOT_QUALIFIED` |
| Communication and Media | Discover available forms; preserve communication and publishing controls | `NOT_QUALIFIED` |
| GIS Mapping | Discover available forms; preserve GIS data and mapping permissions | `NOT_QUALIFIED` |

The portal list is not permission to modify any listed portal. If repository inventory identifies another active portal or sub-portal, add its outlet through a separately reviewed inventory update before integration.

## 5. Shared service contracts

### 5.1 Universal Forms Catalogue

Extend the existing executable form registry; do not create a parallel registry.

Each catalogue entry should expose only the minimum discovery metadata:

- canonical form ID and display name;
- originating portal;
- availability state (available, unavailable or withdrawn);
- appropriate workflow destination and existing workflow identity;
- searchable descriptive terms/category.

Catalogue retrieval is authenticated and read-only. Discovery is independent of template-use authorization and does not grant workflow execution, restricted-record access, initiation, checking or approval authority. All available working forms are discoverable from every connected portal, regardless of origin or individual officer/template assignment. Unavailable and withdrawn forms are not represented as currently available.

Selection opens the original workflow. It must not create a new form, copy, workflow record or approval record.

### 5.2 Institutional authority resolution

The shared authority service resolves, at the server action boundary:

1. authenticated UID;
2. matching current personnel record;
3. current appointment;
4. current Secretariat role assignment;
5. applicable active delegation;
6. relevant action eligibility and separation-of-duties restrictions.

The service returns the authority basis and source record references needed for audit. UI visibility and cached eligibility are advisory only. Recheck at execution and approval time.

The Executive Director is the employer and may make Secretariat administrative role assignments without Board resolution or Board-resolution validation. Appointment, administrative assignment and delegation remain distinct records. An administrative assignment alone is not a director appointment or delegated approval authority.

The Executive Director's existing institutional authority and delegation model remains authoritative. Do not introduce form-specific job-title declarations as a substitute for institutional authority records. Board Secretary governance status alone is never an operational approval basis. ED-originated claims/requests retain the existing independent authorization and separation-of-duties requirements.

### 5.3 System-wide delegation

A delegation is read from the central delegation record and is recognized by all relevant connected portals without recreating it for each form. The resolver must enforce the delegation's recorded authority limits, effective dates, approval status, delegator/delegate identities, revocation and termination. Expiry or revocation must fail closed across all outlets.

Portal, form or document-specific scope may be enforced only where it is an actual recorded limit of the delegation or a necessary existing specialized control; it must not be invented by a portal-local officer list. A portal link or form assignment is never evidence of delegation.

### 5.4 Central authorization route

Where authorization is required, the originating workflow submits a request reference to Authorization & Approvals. The central route resolves eligible checking and approving officers, records the decision and audit basis, and returns a decision reference to the originating workflow. The origin retains its portal, record, form and workflow identifiers. Existing specialized workflow logic remains in the originating portal.

No parallel local approval engine or duplicate approval record may be introduced.

## 6. Adapter interface expectations

Each portal adapter should implement the equivalent of these operations without exposing privileged authority mutation through the catalogue:

- `searchAvailableForms(query, authenticatedContext)` — read-only catalogue search;
- `openOriginWorkflow(formId, originPortal, originWorkflowRef)` — open the existing workflow;
- `resolveActionEligibility(actionContext)` — server-backed authority decision;
- `submitAuthorizationRequest(originContext, requestPayload)` — route a request to Authorization & Approvals;
- `consumeAuthorizationDecision(originContext, decisionRef)` — validate and apply the central decision reference.

The adapter must not accept client-supplied role labels, typed email addresses, self-asserted appointment/delegation data or bearer links as proof of authority. Gateway validation is mandatory for protected actions.

## 7. Existing repository outlets and related work

These open drafts are related integration outlets and must be reviewed independently; this hub PR does not silently absorb or approve them:

- [PR #1663 — Connect portal workflows to Administrative Profiles](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1663): shared interlink navigation outlet; it is not the universal catalogue or authority resolver.
- [PR #1659 — Form copies and use approval in Administrative Profiles](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1659): template review/use-approval work; template approval must remain distinct from catalogue discoverability.
- [PR #1661 — Finance Portfolio Gateway access](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1661): Finance access boundary to preserve during Finance outlet qualification.

No related PR is merged or treated as proof of completed connectivity by reference alone.

## 8. Protection and release controls

- Do not bypass or edit portal-protection guards, lock tests, branch protection or security gates.
- Do not change protected portal internals or shared files without the applicable explicit owner authorization, exact path scope, affected-portal accounting, repair window and change record.
- The current protection policy requires adapter-only cross-portal communication, OFF-by-default feature flags and kill switches. Protected multi-portal changes are not made in one blanket repair window; qualify and authorize each protected portal independently.
- No production deployment, Firestore rules publication, production data migration, Firebase/Google Console change, secret/credential/account change, feature-flag activation or workflow dispatch is included.
- No test is disabled, weakened, skipped or replaced with a static assertion.
- No merge or production-release success is claimed without required checks passing on the exact final SHA and deployment evidence.

## 9. Delivery stages

1. **Hub contract** — establish canonical form, identity, assignment, delegation and authorization contracts.
2. **Institutional source qualification** — inventory Roles Assignment and Administrative Profiles records; reconcile appointment, assignment and delegation without rewriting history.
3. **Authority resolver qualification** — test initiator/checker/approver resolution, system-wide active delegations, expiry/revocation and separation of duties.
4. **Catalogue qualification** — expose authenticated read-only search from the canonical form registry; prove availability and origin workflow preservation.
5. **Central authorization qualification** — route requests and decision references through Authorization & Approvals.
6. **Portal-by-portal adapters** — qualify each outlet independently; keep flags OFF until separately authorized.
7. **System verification** — all registered portal lock tests, relevant unit/integration/security/regression tests and portal-specific smoke tests.

## 10. Acceptance criteria

The consolidated system is complete only when evidence demonstrates:

1. Every qualified portal can discover the same available working forms.
2. Catalogue discovery is independent of template-use authorization and officer assignment.
3. Selecting a form opens its original workflow and preserves origin identity.
4. Discovery does not grant execution or restricted-record access.
5. Initiators, checkers and approvers resolve from the same current institutional records across applicable portals.
6. An authorized active delegation is recognized system-wide within its recorded limits.
7. Expired, revoked, terminated or inactive delegations fail closed everywhere.
8. Personnel, appointment, assignment or delegation changes are reflected by the central resolver.
9. Requests from different origins reach Authorization & Approvals and decisions return to the correct origin.
10. No portal creates a competing common officer list or parallel authorization decision.
11. Self-authorization, self-approval and existing specialized separation rules remain enforced.
12. Historical approvals, signatures, workflows, records and audit history remain intact.
13. Every portal outlet has its own qualification evidence and protection approval.
14. Existing portal lock tests and security controls pass unchanged.

## 11. Out of scope

This contract PR does not itself implement or activate every portal adapter. It does not authorize production deployment, Firestore rules publication, production data migration, console changes, secrets/credentials/account changes, branch-protection changes, feature-flag activation, unrelated redesign or replacement of existing workflows.

**Completion principle:** forms, institutional roles, initiators, approvers and delegations are shared institutional resources. Portals are connected operational interfaces—not independent authority systems. Connectivity is earned through qualification, verified through tests, and activated only under the applicable owner authorization.


## 12. Succession-based, complementary integration and release switch

The integration shall proceed as a **succession of complementary portal connections**. Each portal contributes its existing operational capability to the shared institutional framework; it does not become a replacement for the preceding portal or establish a competing authority system. The sequence continues until every registered portal and required shared component has qualified and the end-to-end system operates as one integrated whole.

The sequence is dependency-led, not a blanket simultaneous rollout:

1. Qualify the institutional source outlets (Roles Assignment and Administrative Profiles) so the shared personnel, appointment, assignment and delegation references are dependable.
2. Qualify Authorization & Approvals against those shared records and prove central request/decision round-tripping.
3. Qualify the Universal Forms Catalogue against the canonical form registry and prove that form discovery preserves each original workflow.
4. Connect operational portals one at a time, in the order their dependencies and qualification evidence permit. Each connection complements the shared services and preserves its originating workflow.
5. After each portal passes its own qualification, continue to the next outlet. Run end-to-end regression after each succession and again after the final portal is connected.

This order is the integration sequence, not a claim that any portal has already qualified. If a dependency is not ready, later dependent outlets remain OFF; independent discovery or adapter work may continue in draft/test environments without activating live connectivity.

### 12.1 Master and per-portal switches

Use a two-level release gate:

- **Master integration switch:** defaults `OFF`. While OFF, no portal adapter may serve live shared-integration traffic.
- **Per-portal connection switch:** each defaults `OFF` independently. A portal cannot connect unless the master gate and its own portal gate are enabled.

The effective connection condition is:

`MASTER_ON && PORTAL_ON && QUALIFICATION_VERIFIED && OWNER_RELEASE_AUTHORIZED && DEPENDENCIES_HEALTHY`

Every condition must be true at the server-enforced release boundary. Client-side state or a visible UI control is not sufficient.

The switch design must provide:

- default OFF for new environments, new portals and newly introduced adapters;
- independent portal-level activation after that portal qualifies;
- an immediate kill switch that forces the affected connection OFF;
- fail-closed behavior if switch state, qualification state, identity, authority service or required dependency cannot be verified;
- audit records for switch changes, actor, timestamp, target portal, release reference and reason;
- no automatic activation merely because tests pass, a PR merges, a portal is linked in navigation or another portal is already connected.

A portal switch may be turned ON only after its exact code SHA has passed its applicable unit, integration, security, regression and portal-lock checks; the connection's dependency checks pass; its protected-file scope has the required explicit authorization; and the owner has separately authorized that release. Passing qualification permits consideration of release; it does not itself activate the switch.

### 12.2 Safe release and rollback

Release one qualified portal at a time. Verify the live connection against its approved scope before proceeding to the next portal. If any security, authority, data-integrity, workflow-preservation or health check fails, switch that outlet OFF immediately; if the failure may affect shared services or other portals, turn the master switch OFF. Preserve audit evidence and existing portal workflows during rollback.

The master switch and portal switches are release controls, not substitutes for server-side authorization. Even when connectivity is ON, every protected action must independently revalidate authenticated identity, current institutional authority, delegation status and separation of duties.

No switch is activated by this draft PR. Implementation of switch storage, Gateway enforcement, audit handling and operational controls requires code changes, tests and the applicable owner-authorized scope. No production flag/configuration change is included here.

## 13. Completion and end-to-end integration

The entire integration is complete only after all registered outlets have individually qualified, each authorized connection has been released safely, and end-to-end evidence proves that the complementary portals operate through the common institutional records, catalogue and authorization route. A partially connected system must be reported as partially connected, with each outlet's exact qualification and switch state shown. The master switch remains OFF until the shared foundation and required end-to-end safety checks qualify.
