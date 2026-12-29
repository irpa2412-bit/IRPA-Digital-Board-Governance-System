# IRPA Executive Director / Board Secretary role separation

## Governing office definitions

- **Executive Director (ED):** Day-to-day supervisor and accounting officer of IRPA (operations oversight, staff supervision, accountability for funds and financial records, institutional stamp and signing as ED).
- **Board Secretary (BS):** Operational officer reporting to and receiving instructions from the Board (board papers, minutes, resolutions, board correspondence and instructions, board meeting administration).

These are separate offices even when held by the same person. The access gate and the “Authorized user - access categories” card must use these exact descriptions.

## Scope and method

This is a read-only source map of the current `main` branch as inspected for this change. It distinguishes account eligibility, selected access authority, portal visibility, and server-side action authorization. A UI predicate is not treated as server authorization. No access has been removed or silently changed in this inventory.

## Authority × capability matrix

| Capability / surface | Current behaviour found in code | Current classification | Source evidence | Decision / disposition |
|---|---|---|---|---|
| Access authority gate | `AuthorityCapacityGate` lists each active authority returned for the account and stores the selected role in browser session storage; selection is not a Gateway-owned session context. | both (selection is per authority record) | `src/App.jsx`, `AuthorityCapacityGate`, `Shell`; `drive-gateway/src/loginContext.mjs` | Server-owned session binding is required; browser storage is not authoritative. |
| “Authorized user - access categories” card | Shows only the currently selected authority, but explanatory text says signing authority is selected separately. | both (label only) | `src/App.jsx`, `LoginCategoryBadges` | Replace explanation with the exact ED/BS office description; remove any implication of a separate signing-title selector. |
| Executive Director management portals | ED-specific module expansion includes Executive Office and other management portals. | ED-only (menu derivation) | `src/App.jsx`, `memberModules`, `EXECUTIVE_DIRECTOR_MODULES` | Menu classification only; API authorization must remain authoritative. |
| Board Secretary governance portals | BS is included in Administrative Profiles & Archives and general member modules; Board governance records are separately categorized. | BS-only for board secretariat intent; current menu also includes shared modules | `src/App.jsx`, `memberModules`; `firestore.rules` governance archive predicates | **needs decision** where shared portal visibility exposes ED management controls or non-board records. |
| Institutional electronic stamp image and document stamp | Gateway verifies the account has an ED authority via `authorizeStampUser`; it does not bind the operation to the currently selected access-gate authority. Stamp image controls are rendered when the client resolves ED. | ED-only (account role), not session-scoped | `drive-gateway/src/stampAudit.mjs`, `stampProfileRoutes.mjs`, `stampRoutes.mjs`; `src/pages/AdministrativeProfiles.jsx` | Enforce ED selected session + ED account eligibility now. This is not a grant to BS sessions. |
| Board instructions / Board reporting | Search of Gateway routes and source identifiers found no dedicated Board-instruction or Board-reporting action route. Meeting minutes, agenda, resolutions and Board records exist, but are not named “board instruction/reporting” Gateway routes. | unclear | `drive-gateway/src/router.mjs`, `drive-gateway/src/index.js`, `drive-gateway/src/meetingServices.mjs`, `src/pages/MeetingRoom.jsx` | No BS-only route enforcement can be added until a concrete route is identified. Meeting roles remain meeting-specific. |
| Meeting administration | Chair, secretary, administrator, quorum, voting and resolution controls are assigned per meeting record and meeting capability rules; they are not inferred solely from the institutional Board Secretary office. | unclear / meeting-specific | `src/pages/MeetingRoom.jsx`, `drive-gateway/src/meetingServices.mjs` | **needs decision** before mapping institutional BS to meeting secretary or chair powers. |
| Finance portfolio and approval | Finance page derives approval from profile/employee role and includes Executive Director in `FINANCE_APPROVAL_ROLES`; no selected Gateway authority is passed to this component. | ED-only for the ED approval predicate; other finance roles separate | `src/pages/FinancePortfolio.jsx` | **needs decision**: ED session should retain which finance approval actions, if any, and whether non-ED finance staff remain unaffected. |
| Staff payments / payroll | Finance page exposes “Awaiting Executive Authorization” and includes ED in finance approval roles; reads and actions are also based on finance roles and staff membership. | ED-only for executive authorization; otherwise unclear | `src/pages/FinancePortfolio.jsx`; `firestore.rules` finance predicates | **needs decision** for exact ED-only action boundary and separation from finance staff duties. |
| Administrative Profiles & Archives | Navigation includes this portal for ED and BS; Firestore predicates allow ED for employee profiles and ED/BS for Board member profiles. | both, with collection-specific rules | `src/App.jsx`, `memberModules`; `firestore.rules`, `administrativeProfileManager` | **needs decision**: BS visibility of employee records and ED visibility of Board member records should be narrowed or retained? |
| Governance archive documents | Firestore allows ED, BS, Chair, Vice Chair and Internal Oversight roles to read Governance Documents. | both (among other roles) | `firestore.rules`, governance archive predicate | **needs decision**: whether ED and BS retain identical Governance Documents access or separate scopes. |
| Finance archive documents | Firestore allows ED and finance/oversight roles to read Finance Documents; BS is not listed. | ED-only (among other roles) | `firestore.rules`, finance archive predicate | No BS access observed in this predicate. |
| Procurement archive documents | Firestore allows ED and procurement/finance/oversight roles; BS is not listed. | ED-only (among other roles) | `firestore.rules`, procurement archive predicate | No BS access observed in this predicate. |
| Job-description amendments | ED predicate controls role-description amendments; Administrator is excluded from authoring/approval. | ED-only | `firestore.rules`, `jobDescriptionExecutiveDirector`; `src/pages/JobDescriptionWorkflowPortal.jsx` | Preserve ED-only control; enforce selected ED session before mutation. |
| Generic signing / email-link signing | Gateway signing authority resolver accepts a requested authority from the signing workflow and verifies an account-held role; it is not consistently derived from the access-gate session. | unclear (authority depends on workflow/register) | `drive-gateway/src/index.js`, `signatureAuthority.mjs`, `signing.mjs`; `src/pages/SignaturePlatform.jsx` | **needs decision** for legacy signer capacities and non-owner signers; owner signer must use only the access-gate session authority. |
| My Documents / completed signature records | Signature envelope and completed-copy visibility are based on owner/signer identity and workflow visibility, not a complete ED-vs-BS data partition. | both / unclear | `drive-gateway/src/signatureWorkflowVisibility.mjs`; `src/pages/SignaturePlatform.jsx` | **needs decision** if document queues/counts should be partitioned by institutional authority beyond envelope signer records. |
| General dashboard, reports, actions and portal counts | Several dashboard queries and module lists use account/profile roles or common member access; selection affects some menus but does not uniformly scope all queries and counts. | unclear | `src/App.jsx`, `Dashboard`, `memberModules`; page-level loaders | **needs decision** for any ED/BS cross-role counts, queues and summaries. |
| Firestore rules / direct database access | Rules contain role predicates based on all roles on the authenticated member/employee record; they do not receive the browser-selected access authority as a trusted session attribute. | both when account holds both; unclear by action | `firestore.rules` | No rules are changed in this PR. Server-side session enforcement must not be represented as Firestore rules enforcement. |

## Current route inventory

- Stamp profile routes: `GET /api/admin-profile/stamp-image`; `POST /api/admin-profile/upload-stamp-image`; `POST /api/admin-profile/set-stamp-ink`; `POST /api/admin-profile/disable-stamp-image`; `POST /api/admin-profile/remove-stamp-image`.
- Stamp document routes: `POST /api/documents/:documentId/stamp`; `POST /api/documents/:documentId/remove-stamp`; `POST /api/documents/:documentId/cleanup-fixture`. The cleanup route is destructive and must remain unavailable to ordinary production authority flows.
- No dedicated Gateway Board-instruction or Board-reporting action route was found in the inspected router/service sources. Meeting minutes, resolutions and meeting actions are separate meeting-specific workflows.

## Owner decisions — approved by the owner on 14 Dec 2026

The six cases below are resolved by the written owner decision dated 14 December 2026. These decisions are authority rules, not UI-only visibility hints. Enforcement must be server-side and tied to the current access-authority session.

1. **Administrative Profiles & Archives.** The Executive Director authority may access employee and management records. The Board Secretary authority may access Board-member and Board-secretariat records. Neither authority may cross into the other's record class.
2. **Governance Documents.** The Board Secretary owns Board papers, minutes, resolutions, Board correspondence and Board instructions. The Executive Director may read only approved Board resolutions and Board instructions explicitly marked for management. No other Board records are readable under the ED authority.
3. **Finance.** The Executive Director session performs the final executive authorisation on payments as accounting officer. Finance staff retain preparation, verification and reconciliation duties. The Board Secretary session has no finance approval actions.
   - Existing payment workflow action labels inspected: `Verify & Send to Finance`, `Verify & Send to ED`, `Authorize & Send to Finance`, `Return`, `Reject`, and `Mark Paid / Complete`.
   - The final executive-stage actions to be restricted to the ED session are `Authorize & Send to Finance`, `Return`, and `Reject` when the request is at `Executive Authorization`. Finance-stage `Verify & Send to ED`, `Return`, and `Reject` remain with finance staff at `Finance Verification`; `Mark Paid / Complete` remains with finance staff at `Payment Processing`.
   - No finance action has yet been changed in this commit. The named actions above are the exact existing labels and stage boundaries that the server-side implementation must enforce.
4. **Meetings.** Institutional Board Secretary status alone grants no chair, voting or quorum-override power. Appointment as secretary of a specific meeting grants minutes and document administration for that meeting only. It does not grant chairperson or participant-control powers.
5. **Dashboards.** Every report, action, queue and count must be filtered by the authority selected at the access gate and that authority's approved capability set. The filter must apply to the server-returned data, not merely hide UI elements.
6. **Signing.** The owner's title must equal the server-verified access-gate authority; no alternative title or authority selector is offered to the owner. Invited non-owner signers retain their assigned transaction capacity. Legacy non-owner rules remain unchanged. A stale owner session must be rejected when the authority is switched.

## Access removals that must be separately revertible

Each distinct removal is to be isolated in its own commit and explicitly described in the PR:

- **Administrative Profiles — ED:** remove access to Board-member and Board-secretariat records.
- **Administrative Profiles — BS:** remove access to employee and management records.
- **Governance Documents — ED:** remove access to Board papers, minutes, unapproved resolutions, Board correspondence and Board instructions not marked for management. Retain read access only to approved resolutions and instructions marked for management.
- **Finance — BS:** remove all finance approval actions.
- **Finance — non-ED finance staff:** remove final executive payment authorisation at the `Executive Authorization` stage; retain preparation, verification, payment processing after authorisation, and reconciliation.
- **Meetings — institutional BS status:** remove any chair, voting, quorum-override or participant-control authority inferred solely from institutional Board Secretary status. Meeting-specific secretary appointment retains minutes and document administration for that meeting only.
- **Signing — owner:** remove owner ability to select or submit an alternative title/authority. Do not change invited non-owner signer capacities or legacy non-owner rules.

No Firestore rules deployment is authorised. Any Firestore rules change remains a reviewable diff only. A decision is not considered enforced in production until the relevant server-side path is independently verified.

## Enforcement boundary in this PR

- Enforce institutional stamp profile and document-stamp actions only when the authenticated account holds ED **and** the current Gateway session is ED.
- A BS-selected session must receive a reason-coded 403 and a persisted audit denial for stamp operations, even if the account also holds ED.
- Do not change meeting, finance, archive, approval, dashboard, or generic non-owner signing permissions in this PR where the current cross-role behaviour requires the decisions above.
- No Firestore rules deploy, no record writes/deletes, no secrets or variables changed, and no feature flags enabled.
