# IRPA-DBGS feature verdicts

These are provisional architecture verdicts based on repository inventory at baseline `26cc7ff4a9b8cb5aa6ba7c3067cd0e0762fc90a2` and archived snapshot `868fdbe4df351d0122f8188aa012f7dffc96f107`. They are not authorization to delete, disable, migrate, or restore any feature. No feature is marked DROP because existing records, dependencies and operational ownership have not been exhaustively reconciled.

| Feature | Verdict | Reason / dependencies | Prerequisites before re-entry |
|---|---|---|---|
| PDF email-link signing | REBUILD | Legacy signing handlers, emailSigning module and recovery/crypto helpers share router and data paths. | Complete envelope/token/archive schema inventory; compatibility reader for all historical records; isolated route; signed-link lifecycle contracts; registered/unregistered signer E2E; owner-order, revoke, resend, submit, timestamp, rotation and archive tests; per-feature kill switch; owner-approved written plan. |
| Word email-link signing | REBUILD (later, separate) | DOCX signing implementation shares validation with DOCX stamp. | Neutral shared DOCX package validator; separate Word module and storage contract; no dependency on PDF signing internals; dedicated E2E and refusal tests; owner-approved plan. |
| Electronic stamp (PDF/DOCX) | KEEP | Existing stamp routes/core depend on upload and DOCX validation. | Preserve current behavior with independent PDF/DOCX stamp contract tests; verify existing stamp records and assets read-only; extract shared validator before any signing-module removal. |
| Documents / lifecycle | KEEP | Shared document metadata/storage pathways are consumed by signing, meetings and recovery. | Enumerate collections and storage namespaces; document identity/hash/page-count invariants; contract tests for all consumers; prove cross-feature reads via versioned contracts. |
| Meetings | KEEP | Protected real meeting records and linked documents/attendance/signatures must remain readable; meeting modules share application and signature helpers. | Full read-only meeting collection audit; trial/actual separation tests; no-delete invariants; meeting auth/quorum/attendance contract suite; owner-approved plan. |
| Approval / resolutions / voting | KEEP | Governance decisions are linked to meetings and records. | Identify collections, route auth and role boundaries; prove no unauthorized self-assignment; contract tests for approvals, votes and resolution lifecycle. |
| Signature Recovery / Retrieval Vault | KEEP | Historical envelopes, tokens, certificates, completed copies and recovery evidence depend on legacy compatibility. | Enumerate all record schemas and storage references; read-only decode every record; preserve audit chain; contract tests for owner/admin access and no mutation. |
| GIS Mapping | KEEP | GIS pages/utilities and Worker GIS handler exist; complete collection and route ownership not yet mapped. | Map collections/storage, route auth, file import limits and geospatial contracts; run regression tests on both snapshots. |
| Communication and Media | KEEP | Multiple frontend pages and Worker communications/site/social publishing modules. | Enumerate provider tokens by secret NAME only; verify route auth, media ownership and data contracts; test publishing isolation and archive behavior. |
| Grants Intelligence / Funding | KEEP | Frontend grant pipeline and separate grant crawler Worker/D1 boundary. | Verify crawler isolation, D1 ownership, public-source provenance and no cross-write to finance/donor records. |
| Release Readiness | KEEP | Operational diagnostics should not gain authority to mutate other features. | Read-only route matrix, admin gate tests, secret-name inventory, deploy status provenance. |
| Dashboard / workspace navigation | KEEP | Shared application shell and navigation are a common dependency. | Route registration contract, role/authority gate tests, portal visibility and navigation smoke tests across all registered features. |
| Invitation / activation | KEEP | Member identity and activation flows affect access to other portals. | Auth-to-member reconciliation, invite token lifecycle, role escalation negative tests and no duplicate identity contract. |
| Members / Employees / Board | KEEP | Identity, governance roles and payroll/payment records are sensitive shared dependencies. | Least-privilege route/rules review; no role self-assignment; payroll data exposure review; stable UID and identity-link reconciliation. |
| Finance / Procurement | KEEP | Financial and procurement records are high-sensitivity governance data. | Explicit data ownership and access matrix; no client-trusted role mirrors; audit read-only tests; payroll/bank field exposure review. |
| Administrative Profiles / Archives | KEEP | Personnel and archive data have retention and privacy obligations. | Verify access separation, archive references and employee identity ownership; no owner profile leakage. |
| Research / Statistics / Knowledge | KEEP | Separate portal pages and data sources. | Inventory routes, collections, external-source provenance and access contracts. |
| Policies / Strategic Plan / PCU | KEEP | Governance mandate and internal operating workflows. | Identify record ownership and approval lifecycle; test authority selection and immutable approval evidence. |

## DROP policy

No DROP verdict is justified by the available evidence. A feature can only be considered for DROP after:
1. its data and storage references are inventoried;
2. all consumers and cross-feature contracts are identified;
3. the Executive Director's retention/authority requirements are checked;
4. historical records remain accessible through an approved archive/reader; and
5. the owner gives explicit written authorization for that feature and its data policy.

Nothing removed by the rollback is to be re-added merely because it appears in the archive snapshot. Archived code is forensic evidence, not a restoration instruction.
