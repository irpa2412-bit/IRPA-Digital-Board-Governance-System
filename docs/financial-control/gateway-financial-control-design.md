# IRPA-DBGS Gateway Financial Control Design

## Purpose

The Gateway is the single enforcement and integration organ for expenditure controls. Portals retain ownership of their own records, forms, permissions and workflow state. They do not independently bypass or duplicate the financial-control decision.

## Canonical record relationships

- Every initial expenditure request has exactly one originating Funds Availability Confirmation (FAF).
- The canonical budget-line identity is the Firestore document ID of the approved `financeBudgets` record, stored as `budgetLineUid`. Display codes and labels are descriptive, not join keys.
- The FAF stores `originatingRequestId`, `budgetLineUid`, amount, currency, funds-confirmation timestamp, status, authorisation provenance and downstream links.
- A request with multiple departmental components may have one originating FAF; each component carries the same `originatingRequestId` and `fafUid`.
- Secondary Finance and Procurement requisitions inherit the originating `fafUid`; they do not create duplicate FAFs or independent commitments.
- Supporting evidence is represented by either a stamped upload reference or a verified Gateway inquiry reference to the authoritative IRPA portal. The evidence record retains source portal, source record UID, verification time, returned-field manifest and audit reference.

## Budget position

For one budget line:

`uncommitted balance = approved allocation - outstanding commitments - posted expenditure`

Outstanding commitment is the unutilised portion of an active commitment. Posted expenditure is counted separately, so utilised portions are not deducted twice. Every commitment and posted expenditure must carry the canonical `budgetLineUid`.

The Gateway rejects a new initial expenditure request when:
- the budget line is missing, inactive or not approved;
- the allocation cannot be verified;
- the line has no positive uncommitted balance;
- the request amount exceeds the uncommitted balance; or
- a relevant existing commitment/expenditure cannot be reliably reconciled.

The same position is re-read and revalidated at FAF authorisation and before a new commitment/payment is recorded. The check and resulting commitment must be transaction-safe to prevent concurrent requests from consuming the same remaining balance.

### ED-authorised overlap exception

Ambiguous or open-ended budget lines may overlap where the Executive Director authorises the overlap to complement or support an important urgent institutional issue ("burning issue"). This is a narrow, recorded exception, not a general suspension of budget controls.

- The Gateway must verify the ED's current authority/delegation through the existing institutional authority mechanism. A client-supplied role label, checkbox or approval claim is never sufficient.
- The overlap record must identify the affected budget lines, originating FAF/request, urgent issue, rationale, amount/period where determinable, authorisation decision UID and audit UID.
- The exception may support complementary expenditure where the original budget line is ambiguous or open-ended; it must not silently rewrite approved allocations or conceal a deficit.
- Donor restrictions, statutory requirements and any separately applicable Board approval or donor-consent requirement remain in force. ED authorisation does not waive them.
- Finance must retain the overlapping commitments and actual expenditure against their canonical budget-line identities, flag the overlap and show the combined exposure. The Gateway must prevent duplicate counting while still detecting total exposure and projected shortfalls.
- The exception is unavailable for ordinary exhausted, clearly restricted or unrelated budget lines. Where the request exceeds available funds beyond the authorised overlap scope, it must fail closed.


## FAF lifecycle

- FAF is persistent and system-resident; it remains queryable throughout downstream requisition completion.
- Pending funds availability is valid for five working days from the system-recorded funds-confirmation point. The pending period applies only before FAF authorisation.
- At authorisation, the Gateway rechecks the current budget position and rejects stale/expired confirmation until Finance reconfirms.
- Once authorised, the pending five-working-day expiry no longer applies. The FAF remains linked to its originating request and downstream chain.
- A rejected, cancelled or void FAF cannot support downstream requisitions.

## Evidence and document identity

- An upload is not the only way to satisfy a supporting requirement.
- The Gateway may verify information directly from an authoritative source portal, with requester authentication, tenant/source-portal access checks, minimum-field response, provenance and audit.
- Uploaded supporting documents receive system-generated Stamp UIDs and traceable audit records. A visible Executive Director image stamp is not a substitute for a system Stamp UID.
- No client-supplied UID, status, budget balance, approval or evidence-verification claim is trusted.

## Enforcement boundary

- The Gateway validates authenticated identity, active appointment/authority, portal access, FAF chain, budget position, evidence provenance and audit before accepting an expenditure transition.
- Firestore client rules deny direct creation of controlled initial expenditure requests and direct mutation of protected financial-control fields. Gateway writes use the existing privileged server path and preserve audit provenance.
- Portals call the Gateway and display its result; they do not calculate or authoritatively decide available funds.
- Any un-migrated direct-write route remains a release blocker. The former Procurement browser-side creation function is now fail-closed and Firestore client create permission for `procurementRequests` is denied. A Gateway creation endpoint is intentionally deferred to the post-current-release Finance / Procurement integration phase; no browser-side fallback is permitted.

## Migration order

1. Inventory every initial-expenditure entry point and its direct Firestore writes.
2. Establish the canonical `budgetLineUid`, FAF origin and downstream-chain fields.
3. Add Gateway read/verify/write adapters and transaction-safe balance reservation.
4. Migrate Procurement and staff/Finance initial requests to Gateway submissions.
5. Migrate supporting evidence to stamped upload or verified source-portal inquiry references.
6. Deny direct client creation and protected-field mutation in Firestore rules.
7. Add regression tests for all entry points, concurrency, stale FAF, exhausted budget, self-authorisation, and audit completeness.
8. Run the full consolidated test register and production-promotion gate before any release.

## Explicitly not authorised by this design

This work does not publish Firestore rules, change production secrets/settings, enable feature flags, merge the PR or deploy workers. Those are separate release actions.
