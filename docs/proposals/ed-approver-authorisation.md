# Executive Director Approver Authorisation

## Administrative Profiles

The Executive Director's **Approver Authorisation** panel is rendered only when the UI has the Executive Director selected authority and a verified access-authority session. The Worker independently checks the Firebase identity, the same session's Executive Director authority, and the caller's current active Executive Director appointment in the Employee Register. Board Secretary is never used as an ED identity fallback.

The picker is populated only by `GET /api/admin-profile/approver-authorisations`. It is not built from browser profile lists. The Worker returns active employees with current appointments whose appointment title is Director/Executive Director, plus titles explicitly listed in `INSTITUTIONAL_HIGHER_OFFICIAL_APPOINTMENTS`. The config is intentionally empty by default: only formally approved higher-official appointment titles should be added, with effective dates and document-type scope.

## Delegation storage

The Worker writes:
- `approverDelegations/{id}`: current delegation, employee UID, ED UID, current appointment title, portal, document-type scope, start/end dates, status, rule version and explicit PO scope.
- `approverDelegationAudit/{id}`: append-only grant/edit/end/revoke events with ED UID, approver UID, portal, document types, dates, action and rule version.

The shared resolver reads active delegation records from `approverDelegations`. Director/higher-official status makes an employee eligible for the ED picker; a non-ED employee becomes an effective approver only while an ED-issued delegation matches the portal and document type. The ED appointment remains independently eligible, subject to requester exclusion and document-specific scope. The resolver independently re-reads the Employee Register and requires the delegate's current appointment to remain eligible. A changed or inactive appointment therefore stops delegation effectiveness without waiting for an administrative-profile update. Revoked/ended/expired records are not eligible.

## Separation of duties

The authorisation manager rejects overlapping PO and payment-stage delegations for the same employee, including across Documents and Finance. Existing request-specific SoD checks remain in the shared resolver and must also be supplied with the procurement initiator and prior PO approver IDs by the approval-action endpoint. This PR does not change Firestore rules or existing Finance/Procurement client-side approval transitions.

## Firestore rules/data proposal — not applied

1. No Firestore rules change is required for the current UI path because the browser accesses the two new collections only through the authenticated Worker; the Worker uses its privileged service identity. In the next separately approved rules review, add explicit client deny rules for direct reads/writes to `approverDelegations` and `approverDelegationAudit` so no browser can bypass the Worker.
2. No manual data migration is required. The collections are created by the first ED grant. No production records were created by tests.
3. Populate `INSTITUTIONAL_HIGHER_OFFICIAL_APPOINTMENTS` only after the Board/ED approves the exact institutional appointment titles, date ranges and document-type scopes. No higher-official titles are assumed by this PR.
4. If existing authorisation decisions need historic rule-version evidence, propose a separate audited backfill. This PR does not rewrite old approvals.
5. The existing Firestore rules for administrativeProfiles, finance records and procurement records are unchanged.

## Test isolation

The route tests use mock Employee Register documents, in-memory delegation/audit maps, a mock access-authority session and an injected fake Firestore REST transport. They do not call Firebase, read production records, or write production data.
