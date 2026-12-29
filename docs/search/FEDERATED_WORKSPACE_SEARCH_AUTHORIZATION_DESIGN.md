# Federated workspace search — server-side authorization design

## Security boundary

The browser must never fetch broad source collections and then hide unauthorized results. The browser sends a query and the currently selected authority identifier to an authenticated server endpoint. The server:

1. Requires a valid Firebase ID token and obtains the UID from the verified token, never from request data.
2. Loads the active Member, Employee or Administrator identity from the authoritative register.
3. Reconstructs the user's currently valid access authorities from server-side profile/appointment/access records. A client-supplied authority is accepted only if it is one of those active authorities.
4. Resolves the active authority's permissions from the institutional access policy. Missing, inactive, expired, revoked or ambiguous authority means deny.
5. Searches only server-maintained search projections for that UID + active authority. It never returns a source record merely because a title matched.
6. Returns only a safe projection: result type, approved title, short approved snippet, canonical in-app route, source reference and a paging cursor. The route is re-authorized again when opened.
7. Re-checks the selected authority on every request. Switching authority invalidates the previous cursor and starts a new search under the newly selected authority.

The Cloud Function uses the Admin SDK only after resolving the full access decision. Client-side filtering is not an authorization control.

## Search projection

Use a dedicated server-maintained index, not client-readable source collections:

- `principalUid`: the authenticated UID for which this projection is valid.
- `authorityId`: the specific active authority under which the result is valid.
- `sourceCollection` and `sourceRecordId`: server-only provenance.
- `resultType`: one of the groups below.
- `title`, `approvedSnippet`, `route`: minimum safe display fields.
- `searchTokens`: normalized tokens generated server-side.
- `classification`, `consentState`, `recordStatus`, `sourceVersion`: used by the indexer to decide whether a projection may exist.
- `updatedAt`: source freshness.

A projection is created only after a collection-specific ACL adapter has established that the principal may read the source record and may see its title and snippet. Restricted, unconsented, un-cleared, archived, revoked or otherwise non-searchable records produce no projection for that principal. A missing ACL adapter is deny-by-default. Projection writes and deletions are performed by trusted server code only; Firestore client rules deny all client writes and direct reads to the index.

## Required result groups

1. Portals and navigation definitions.
2. Staff and administrative profiles (administrative profiles remain limited to authorized institutional administrators and records custodians; profile owners do not gain access through search).
3. Documents, lifecycle records and archive categories.
4. Governance records: meetings, agendas, attendance, minutes, resolutions, votes, decisions, actions and board records.
5. Finance: budgets, transactions, approvals, payroll/payment requests, ledgers and reconciliations.
6. Evidence and audit records.
7. Funding: donors, funders, grants, grant obligations, applications and funding reports.
8. Communications: approved communications records, media and publication workflow records.
9. Field research records and datasets.
10. GIS field entries, map layers and project/location records.

Each group has a separate ACL adapter and result serializer. No generic “all collections” fallback is permitted.

## Role-specific negative test matrix

The test fixture set must include these eight identities and an active-authority switch for each:

| Profile | Search scope to test positively | Mandatory negative assertions |
|---|---|---|
| Executive Director | All records explicitly granted by the institutional policy | No inactive/revoked, un-cleared restricted research or secret-bearing result |
| Board Secretary | Governance and records-secretariat materials explicitly assigned | No finance, payroll, HR profile or restricted research result unless separately granted |
| Board Member | Board/governance records and documents released to that Board Member | No staff profiles, payroll, internal HR, confidential finance or restricted field/research records |
| GIS Officer | GIS, field entries and assigned project evidence | No HR, payroll, governance-confidential, finance or unrelated research records |
| GIS Specialist | GIS, spatial layers and assigned field/project records | Same restricted categories as GIS Officer |
| GIS Technician | Assigned GIS/field capture records and operational project layers | No personnel, finance, governance-confidential or unrelated project records |
| Ordinary Employee | Public/internal portals and documents explicitly shared with that employee | No other staff profiles, Board records, finance, payroll, restricted evidence or unassigned project records |
| Unauthorised user | No authenticated workspace results | No titles, snippets, counts, routes, IDs or cursors from any protected group |

For every negative assertion, test that the response contains no matching title, snippet, source ID, route, pagination cursor or group count. Also test direct index reads and source-route opening are denied.

## Paging and freshness

Use a server-issued opaque cursor bound to UID, active authority, normalized query, result groups and index version. Return a small page (for example 25 results) with a continuation cursor. The client exposes “Show more”; it does not impose a global eight-result cap. On authority change, clear results and cursor before requesting the new authority scope.

## Required implementation sequence

1. Inventory actual collection schemas and existing Firestore read rules.
2. Build and review a collection-by-collection ACL adapter matrix against the existing institutional access policy.
3. Implement the server-only projection indexer and callable search endpoint.
4. Add emulator fixtures for all eight profiles, including negative title/snippet/link leakage tests.
5. Add Playwright tests that sign in through the Auth Emulator, switch authority, search, page, and verify the rendered results.
6. Verify every result route re-authorizes the source record; then remove the old client-side module-only suggestion path or clearly label it as navigation-only.

This design does not authorize broadening existing source permissions. It is not a claim that federated search has been implemented or deployed.

## Implementation progress on PR #1065

The first server-side callable is now present in `functions/workspaceSearch.js` and exported through `functions/bootstrap.js` as `searchWorkspace`. The browser adapter in `src/firebase/workspaceSearch.js` calls only that callable and performs no Firestore collection reads.

The callable derives the principal UID from the verified Firebase callable context, resolves active authorities from the UID-keyed `adminProfiles`, `members` and `employees` registers, validates the selected authority, queries only the matching principal/authority search-projection subcollection, rechecks every projection, and returns grouped safe fields with a 25-result page and authority/query-bound cursor. Firestore client access to the search projection collection remains denied by the existing default-deny rule; emulator rules tests now assert that direct client reads and writes fail.

The Firestore Emulator test fixture covers Executive Director, Board Secretary, Board Member, GIS Officer, GIS Specialist, GIS Technician, ordinary employee and an unauthorised identity. It tests cross-principal title/snippet/route isolation, active-authority switching, cursor scope and pagination.

**Not yet implemented:** collection-specific ACL adapters, the trusted projection indexer, result-route reauthorization, the full multi-collection index population, and the user-interface wiring. Until these are completed and independently tested, no protected source collection is indexed and the existing search UI remains navigation-only. The callable will return no record results unless a trusted, reviewed server-side indexer has populated eligible projections.
