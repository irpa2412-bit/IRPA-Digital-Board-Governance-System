# IRPA-DBGS — First Connectivity Candidates, Growth Isolation and Stamp Continuity

**Status:** Supplemental draft contract for PR #1664  
**Scope:** Design and implementation sequencing only. This document does not authorize merge, deployment, production data changes, Firestore publication, switch activation or changes to protected portal internals.

## 1. Governing design

Each portal remains an independently functioning product area. It retains its own interface, records, business rules, workflows, data classification, access controls, audit history and release cadence. Connectivity adds controlled inquiry and authority-resolution capabilities; it does not consolidate portal internals or make one portal dependent on another portal's user interface or deployment.

A connected portal may ask another portal a relevant question and receive only the response that the source portal authorizes for that authenticated requester and purpose. A response is not an access grant and does not authorize a write, workflow initiation, signature, approval, financial action or record mutation in the source portal.

Growth and functional development must be isolated:
- Each portal exposes a versioned, documented adapter contract. Consumers depend on the contract, not internal components, database layout or UI implementation.
- Contract changes are additive and backward-compatible within a declared compatibility window. Breaking changes require a new contract version and a migration period; do not force simultaneous portal releases.
- Adapters are independently deployable and independently switchable. New adapters and new environments default OFF.
- A portal's internal release must not require all connected portals to deploy at the same time. Compatibility and contract tests run against supported versions before release.
- Cross-portal calls have bounded timeouts, safe retries for idempotent reads, correlation IDs, health checks and circuit-breaker/degraded-mode behaviour. A timeout or remote outage must not crash, block or corrupt the requesting portal's native workflow.
- Read-only inquiry failure is surfaced as unavailable/stale, never as a fabricated empty answer or a successful authorization. Mutations and authority decisions fail closed.
- No portal writes directly into another portal's private collections or internal state. Use the owning portal's approved API/adapter.
- Each response carries source portal, source record/reference, contract version, evaluated identity, authorization outcome, freshness/as-of time and correlation reference as appropriate. Audit records must not expose protected payloads unnecessarily.
- Schema evolution, new fields and new functions are owned by the source portal. Unknown optional fields are ignored safely; required incompatible fields cause a controlled contract failure.

## 2. First candidates — institutional authority foundation

The first connectivity chain is explicitly ordered:

1. **Portals Control Unit (PCU)** — starting point for the organisation structure, reporting relationships, duties and governance context.
2. **Administrative Profiles & Archives** — connects to PCU and supplies verified personnel identity, appointments, Secretariat role assignments and delegation records in that organisational context.
3. **Authorization & Approvals** — connects after Administrative Profiles & Archives and consumes the verified institutional records and PCU context to resolve action-time initiator, checker and approver authority and record decisions.

The ordered chain is **PCU → Administrative Profiles & Archives → Authorization & Approvals**. Each link is qualified independently. The downstream portal consumes versioned, authorized responses from the upstream portal; it does not take ownership of upstream records or functions.

These are complementary links, not a transfer of ownership of each portal's records.

### 2.1 Responsibility boundaries

| Component | Owns / supplies | Must not become |
|---|---|---|
| Administrative Profiles & Archives | Verified personnel identity and register references; appointment history; Secretariat role-assignment references; delegation source records and their effective status | A general approval engine or a client-side authority claim |
| PCU | Configurable organisation nodes, reporting relationships, duties, work assignments, workflow structure and governance context | A source of Firebase claims, portal access, financial authority, signature authority or privileged capabilities merely because a duty is assigned |
| Authorization & Approvals | Common authorization request lifecycle; server-side resolution of eligible initiators/checkers/approvers; decision, rationale and audit references | A replacement for each portal's native workflow or a source of invented personnel appointments |

### 2.2 Authority translation

The three components jointly translate institutional records into an action-time authority decision, following the ordered chain PCU → Administrative Profiles & Archives → Authorization & Approvals:

1. Authenticate the actor and identify the UID.
2. Resolve the current personnel record and appointment from Administrative Profiles / authoritative registers.
3. Resolve current role assignment and active delegation references, including scope, dates, approval status and revocation.
4. Use PCU organisation/duty/reporting context where relevant to determine the applicable responsibility path. PCU duty assignment or acknowledgement alone never grants application access or legal/financial/signature authority.
5. Authorization & Approvals evaluates whether the authenticated actor may perform the requested action, including separation of duties, no self-authorization/self-approval and any existing specialized control.
6. Return a decision reference and auditable authority basis to the originating workflow. Revalidate at the actual protected action boundary; cached or previously returned eligibility is not permanent authority.

Administrative Profiles remains the source for personnel/appointment/assignment/delegation records it owns. PCU remains the source for its configured organisation/duty model. Authorization & Approvals remains the source for its authorization request and decision records. No service silently overwrites another service's source records.

### 2.3 First-group qualification order

- **First — PCU:** inventory organisation, reporting, duty and governance records; define its versioned inquiry contract and prove independent operation.
- **Second — Administrative Profiles & Archives:** qualify its PCU connection; map authenticated personnel, appointment, role assignment and delegation references against PCU context.
- **Third — Authorization & Approvals:** qualify its connection to Administrative Profiles & Archives and PCU context; prove action-time authority resolution and decision/audit references.
- Inventory exact source records, protected paths, current lock tests and existing authority consumers across all three.
- Specify and test each versioned read contract and the action-time authority resolution contract.
- Add adapters behind OFF-by-default switches, without replacing existing internal workflows.
- Test expiry, revocation, termination, changed appointment/assignment, PCU hierarchy changes, ambiguous paths, missing dependencies, stale responses, no-self-approval and unauthorized inquiries.
- Qualify each connection independently on its exact SHA. The master switch remains OFF until the foundation's end-to-end evidence and owner release authorization exist.

## 3. Next candidates — Finance and Procurement

Finance and Procurement are the next candidates, but they must first be inventoried and qualified independently **before either is connected to the first authority group**.

### 3.1 Independent qualification before integration

For each portal separately:
- inventory its native forms, records, workflow stages, access model, approval boundaries, audit trail, current Gateway checks and lock tests;
- map the authority data it needs from Administrative Profiles and PCU, without replacing Finance/Procurement source records;
- map which authorization decisions must be requested from Authorization & Approvals and how the decision reference returns to the originating workflow;
- verify separation of duties and role-specific restrictions, including Finance-specific read/write boundaries and Procurement stage separation;
- create adapter contract tests and failure-isolation tests while its connection switch remains OFF;
- verify that portal-only code changes and new functions can be released without requiring a simultaneous release of the other portal or the authority foundation.

### 3.2 Integration after qualification

Only after both portals have completed their own qualification should their adapters be connected, one portal at a time, to the first authority group:
- Finance ↔ Administrative Profiles & Archives / PCU for verified identity, appointment, relevant assignment and duty context; Finance ↔ Authorization & Approvals for applicable authorization requests and decision references.
- Procurement ↔ Administrative Profiles & Archives / PCU for verified identity, appointment, relevant assignment and duty context; Procurement ↔ Authorization & Approvals for applicable authorization requests and decision references.

Finance and Procurement retain their own financial/procurement data, workflow state, domain validations and specialized restrictions. Shared authority resolution does not make one portal the owner of the other's records. A failure in one adapter must not stop the other portal or the authority foundation.

## 4. Cross-portal inquiry contract

Each connected portal may ask another portal for a bounded, purpose-specific inquiry. The source portal must:
- authenticate the requesting principal through the trusted server context;
- evaluate the requesting portal, user, requested purpose, record scope and current permission;
- return the minimum authorized fields, with source and freshness references;
- deny or redact unauthorized fields without leaking whether protected records exist where that would itself disclose information;
- record the inquiry decision and correlation ID;
- never treat a successful read as permission to execute an action.

The requesting portal must display source and freshness, handle unavailable/stale responses explicitly, and must not cache sensitive responses beyond the source contract's permitted lifetime.

## 5. Release switches and resilience

The master integration switch and each portal connection switch remain OFF by default. Effective live connectivity requires all of the following at the server-enforced boundary:

`MASTER_ON && PORTAL_ON && CONTRACT_COMPATIBLE && QUALIFICATION_VERIFIED && OWNER_RELEASE_AUTHORIZED && DEPENDENCIES_HEALTHY`

A successful test or merge never turns a switch ON. Each adapter has a kill switch. If one adapter fails, disable that adapter only; disable the master switch only where shared-service integrity or security is at risk. Rollback must preserve each portal's native operation and audit evidence.

## 6. Executive Director stamp continuity — not deferred or displaced

The existing Executive Director stamp capability remains a required continuity concern during this integration. It is not replaced by PCU, the common authority hub, or a new generic signing service.

The repository records the ED-only stamp feature in completed issue #1152. Its stated contract includes:
- ED-only server-side Gateway enforcement;
- stamp management in Administrative Profiles (upload, replace, disable, view and remove);
- PDF and DOCX stamping through their existing Gateway processing paths, with ED-selected placement and no format conversion;
- remove-stamp restoration of the pre-stamp original with SHA-256 verification;
- audit of actor, document, action, EAT timestamp and before/after hashes;
- refusal of legacy .doc with the exact message: `Save as .docx to stamp`;
- tests for ED success, non-ED refusal, removal/restored hash and audit evidence.

This integration work must preserve that capability and its existing authority boundary. It must not weaken ED-only enforcement, change stamp rendering/placement, alter PDF/DOCX processing, change source bytes/hash restoration, modify signature stamping, or move stamp authority to PCU. The stamp issue remains visible as a parallel continuity and regression workstream while the authority and portal connections proceed.

Before any implementation changes touch Administrative Profiles, Gateway stamp routes, PDF/DOCX processing, signature output or shared stamp code:
1. inspect the current main implementation and relevant tests; do not assume issue #1152's historical completion proves current live behaviour;
2. record the exact affected paths and current stamp-related test coverage;
3. run the existing stamp, signature, document-integrity and authorization regression tests on the exact candidate SHA;
4. add regression tests for any observed failure before changing the affected behavior;
5. preserve the ED-only server-side check, audit trail, original-byte/hash restoration and non-ED denial;
6. keep stamp-specific repairs within their own authorized scope and protection window. The connectivity PR is not a blanket authorization to edit protected stamp or signing paths.

Stamp verification is a cross-cutting acceptance gate for any integration change that touches or could affect those paths. Unrelated portal growth may proceed independently, but must not bypass or silently close the stamp workstream.

## 7. Explicit exclusions

This specification does not authorize merge, deployment, live connectivity, feature-flag activation, Firestore rules publication, production data migration, secrets or account changes, or edits to protected portal internals. Each implementation slice must be a separate, reviewable change with exact path scope, tests and applicable owner authorization.


## 8. Sequencing precedence

This owner-specified candidate order governs the first implementation sequence and takes precedence over any more generic or differently ordered examples in the original integration-hub delivery stages:

1. First establish the ordered authority chain: PCU → Administrative Profiles & Archives → Authorization & Approvals.
2. Next qualify Finance and Procurement independently, before connecting either to that foundation.
3. After each candidate independently qualifies, connect Finance and Procurement to the foundation one at a time.

Roles Assignment remains an institutional source and must be inventoried and connected where required by the verified personnel/assignment contract; it is not a reason to postpone the explicitly selected first-candidate group. The Universal Forms Catalogue remains a cross-portal read-only capability and can be qualified as an independent adapter without changing this authority-candidate order.
