# Shared Employee-Register Approver Resolver — implementation boundary

## Implemented in this branch
- Added `drive-gateway/src/employeeRegisterApproverResolver.mjs`.
- The resolver reads only `employees`, requires an active status and a dated current appointment, excludes the requester and Board Secretary-only authority, supports dated portal/document-type scoped delegation configuration, and exposes an assertion helper.
- Document Governance candidate discovery now calls the shared resolver rather than enumerating `administrativeProfiles`.
- Document Governance approval revalidates the actor against the current Employee Register and assigned approver UID, and records approver UID, appointment and resolver rule version in the decision audit event.
- Added isolated resolver matrix tests and updated Document Governance route fixtures to use Employee Register mock records.

## Not completed / blocked by the no-Firestore-rules constraint
Finance approvals are currently direct client-side Firestore transitions. `src/pages/FinancePortfolio.jsx` defines a five-role `FINANCE_APPROVAL_ROLES` allowlist and uses it for the UI; the corresponding server-enforced gate is `financeApprovalOfficer()` in both `firestore.rules` and `firestore.staging.rules`. With Firestore rules explicitly out of scope, adding a new Worker-side resolver alone cannot securely authorize Finance transitions: the existing rules would continue to reject newly eligible directors, while changing only the UI would be an unsafe client-side bypass. No such bypass is introduced here.

Procurement PO authorization also has a client-side `APPROVERS` list in `src/pages/ProcurementPortal.jsx`; PO authorization is currently performed through the Procurement Firebase service rather than a shared Worker approval endpoint. This PR does not widen that client-side list or claim that the resolver is enforcing PO decisions end-to-end.

## Proposed follow-up after approval
1. Add a Finance approval Worker endpoint that validates Employee Register eligibility on assignment and decision, enforces requester/PO-stage separation-of-duties, and writes approver UID plus rule version to the immutable audit trail. Migrate Finance UI transitions to that endpoint.
2. Migrate Procurement PO authorization to the same resolver-backed Worker endpoint, supplying procurement initiator UID and prior PO-stage approver UIDs as SoD context.
3. After a separate approved rules review, change `financeApprovalOfficer()` and the matching update predicates in both Firestore rules files to permit only server-stamped, resolver-validated approval transitions; keep direct client writes from asserting authorization fields. Do not deploy rules as part of this PR.
4. Create/maintain an approved institutional delegation register/config source with employee UID, appointment/delegation reference, status, effective start/end, portal scope and docType scope. No live data was created or modified by this PR.
5. Backfill nothing automatically. Existing finance/procurement records require a separately approved migration only if the business owner determines that historical approver identity/rule-version evidence is needed.

## Safety
- No Firestore rules changed.
- No production data read or written by tests; tests use in-memory mocks.
- No merge or deployment is authorized by this PR.
