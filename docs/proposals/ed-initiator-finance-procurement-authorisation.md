# ED-granted Initiator Authority and Finance / Procurement Worker Approvals

Status: implementation PR proposal. Firestore rules remain unchanged and are not deployed.

## Source inspection inventory

| Area | Existing source path | Relevant lines / entry point | Change in this branch |
|---|---|---:|---|
| Documents issue form and governance request | `src/documents/IrpaDocumentIssueWorkspace.jsx` | 407–417 | Existing issue and request submission still use the shared lifecycle API; Worker now checks the grant at issue time. |
| Documents/Finance issue client | `src/firebase/documentLifecycle.js` | 45–67; `issueIrpaDocument` at 59 | Retains the Gateway API contract. |
| Documents/Finance issue Worker | `drive-gateway/src/documentLifecycle.mjs` | `POST /api/document-lifecycle/issue`, around 257 onward | Calls `canInitiate({portal,docType,employeeId})`; records initiator UID, grant ID and rule version on issued documents. |
| Canonical issuance type list | `src/documents/irpaDocumentTypes.mjs` | 1–15 | Worker supplies selectable registered types to Administrative Profiles. |
| Finance approval UI | `src/pages/FinancePortfolio.jsx` | 40; `advance(r)` | Approval decision now calls the Worker. A Worker-resolved approval task inbox is added. Non-approval workflow transitions retain their existing path. |
| Finance direct-write helper | `src/firebase/data.js` | 197–198; `updateRecord` | Generic helper remains for non-approval operations; approval transitions no longer call it. |
| Procurement approver list and task display | `src/pages/ProcurementPortal.jsx` | Former fixed list at 7; approval and PO generation around 90–91 | Fixed client approver list removed. Worker-resolved candidates and pending PO approval tasks are used. |
| Procurement Firebase actions | `src/firebase/procurement.js` | `authorizeProcurementRequest` 105; `generateProcurementPO` 106 | Both call Worker endpoints; client-side PO approval and PO sequence writes removed. |
| Existing ED authorisation UI | `src/pages/AdministrativeProfiles.jsx` | Approver Authorisation section around 330–345 | Adds Approver / Initiator type, Worker-provided employee and document-type lists, dates, edit, end early, revoke and audit display. |
| Existing shared resolver | `drive-gateway/src/employeeRegisterApproverResolver.mjs` | `resolveApprovers` and new `canInitiate` | Adds current-appointment initiation eligibility and grant-type filtering; initiators cannot approve their own records. |
| ED grant API | `drive-gateway/src/approverAuthorisationRoutes.mjs` | `POST /api/admin-profile/approver-authorisations` | Writes `grantType` and enforces overlapping Initiator/Approver SoD. |
| Finance / Procurement Worker actions | `drive-gateway/src/financialApprovalRoutes.mjs` | `/api/finance/approval`, `/api/procurement/po/approval`, `/api/procurement/po/initiate` | Validates at assignment/decision/initiation, writes action audit metadata, and rechecks current eligibility. |

## Grant and audit schema

No new collection is introduced.

Existing `approverDelegations` records gain:
- `grantType: "APPROVER" | "INITIATOR"` (legacy records without this field are interpreted as APPROVER).
- `employeeUid`, `edUid`, `portal`, `docTypes`, `effectiveFrom`, `effectiveTo`, `status`, `ruleVersion`.
- `INITIATOR` grants accept any active Employee Register employee with a current appointment, excluding Board Secretary-only appointments. The current ED appointment itself permits ED initiation without a self-grant.

Existing `approverDelegationAudit` records gain `grantType`, `initiatorUid` or `approverUid`, record ID, portal, document types, effective dates and rule version.

Issued records retain `initiatorUid`, `initiatorGrantId`, `initiatorRuleVersion`, `initiatorDocType`, `initiatorPortal` and `initiatorAuthorizedAt`. PO requests additionally retain `poInitiatorUid`, `poInitiatorGrantId` and `poInitiatorRuleVersion`. Finance approvals linked to Procurement are recorded back to the procurement request to enforce the Finance-approver / PO SoD rule.

## Separation of duties

- Initiator UID is passed as the requester/initiator context to `resolveApprovers`; that identity is excluded from approval.
- A same-employee, same-document-type Initiator and Approver grant with overlapping effective dates is rejected by the ED grant Worker route.
- A Procurement PO initiator is excluded from subsequent Finance payment approval.
- A Finance approver recorded on the procurement request is excluded from approving that same PO.
- Current Employee Register status and appointment plus active, in-date grants are checked at the action boundary. Revoked, ended, expired or role-invalid grants fail closed.
- When a previously recorded initiator grant is no longer valid, the Worker marks the request `reassignmentRequired: true` and `initiatorEligibilityStatus: "REASSIGNMENT_REQUIRED"`; the request is retained.

## Firestore rules proposal — NOT APPLIED

The Worker endpoints use the Gateway service identity. Client-side status transitions must be denied before enabling the new workflow as the sole production authority. The following is a proposal for review in **both** `firestore.rules` and `firestore.staging.rules`; neither file is changed in this PR.

### Finance

The current `financeApprovalTransition()` client predicate and finance transaction update branch permit client status transitions. Proposed direction:

```diff
-function financeApprovalTransition(){return !admin()&&financeApprovalOfficer()&&...;}
+function financeApprovalTransition(){return false;}

-allow update:if (resource.data.get("recordOrigin","PRODUCTION")=="TRIAL"
-  ?trialFinanceUpdate()
-  :((financePersonnel()&&(request.resource.data.status==resource.data.status||financeApprovalOfficer())&&financialReferenceFieldsImmutable())||financeApprovalTransition()))&&actualUpdateAllowed();
+allow update:if (resource.data.get("recordOrigin","PRODUCTION")=="TRIAL"
+  ?trialFinanceUpdate()
+  :(financePersonnel()&&request.resource.data.status==resource.data.status&&financialReferenceFieldsImmutable()))&&actualUpdateAllowed();
```

Apply equivalent workflow-stage immutability to `financeApprovals` and `financeReports` so a client cannot alter `status` or `workflowStage`. Preserve non-workflow Finance data entry and TRIAL-only test behavior.

### Procurement

Within `match /procurementRequests/{id}`, replace the two client transitions below with `false` conditions; the Worker alone performs these transitions:

```diff
-(procurementApprover()&&resource.data.status=="Pending Authorization"&&request.resource.data.status=="PO Generation"&&request.resource.data.requestedByUid!=request.auth.uid)||
+(false)||
-(procurementTeam()&&resource.data.status=="PO Generation"&&request.resource.data.status=="Delivery Note Required")||
+(false)||
```

The remainder of Procurement request, evidence, verification and Finance-handoff rules must be reviewed independently and retained. The existing administrator override is unchanged and remains a privileged control.

**Important enforcement boundary:** until the owner reviews and separately approves/deploys this proposed rules diff, existing Firestore rules still permit some legacy client updates. The application UI no longer invokes the Finance approval or Procurement PO approval/generation client writes, and the Worker routes reject unauthorised actions, but direct Firestore API bypass cannot be conclusively blocked without the rules change. This PR does not claim otherwise.

## Test boundary

All new resolver and route tests use mock Employee Register rows, mock documents, and mock fetch/Firestore responses. No production Firestore records are read or written by tests. No Firestore rules, production data, deployment, or Environment approval is included.
