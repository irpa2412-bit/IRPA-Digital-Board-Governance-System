# PR-A Change Record proposals — D30/D31

Status: DRAFT — owner approval is required. No owner record, repair window, registry, or guard is changed in this PR.

## Common effect / prohibitions

Extract the existing shared workspace-pane observer and controls from `src/App.jsx` into `src/workspace/WorkspacePaneCollapseControls.jsx`. The app shell changes only to import and render the component. Initial pane state remains expanded, identical to current `main`. The new component stylesheet owns pane presentation. No authentication, authority, routing, permissions, approvals, business rules, workflow, data, signature, audit, archive or persistence behaviour changes. The toggle changes only pane visibility and the existing inert/ARIA presentation state.

Prohibited: portal-specific source, roles, permissions, routes, data, workflows or business rules; Firestore, Worker, signing, invitation, archive, retention, security, secrets, deployment and environment changes; changing guard logic, repair-window state, or portal registry.

## Protected file: `src/App.jsx` — eight independent owner declarations

Create a separate declaration for this exact path in each named owner record:

- Board Members Portal — `docs/portal-protection/records/board-members-portal.json`; window expires `2026-12-21T06:15:28.749Z`.
- Communication and Media Portal — `docs/portal-protection/records/communication-and-media-portal.json`; window expires `2026-12-21T06:16:57.158Z`.
- GIS Mapping — `docs/portal-protection/records/gis-mapping.json`; window expires `2026-12-21T06:17:20.640Z`.
- Grants Intelligence and Funding Opportunities Portal — `docs/portal-protection/records/grants-intelligence-and-funding-opportunities-portal.json`; window expires `2026-12-21T06:18:02.571Z`.
- Invitation Portal — `docs/portal-protection/records/invitation-portal.json`; window expires `2026-12-21T06:18:30.498Z`.
- Meeting Portal — `docs/portal-protection/records/meeting-portal.json`; window expires `2026-12-21T06:18:55.242Z`.
- Members and Employees Portal — `docs/portal-protection/records/members-and-employees-portal.json`; window expires `2026-12-21T06:19:25.854Z`.
- Signature Portal — `docs/portal-protection/records/signature-portal.json`; window expires `2026-12-21T06:19:54.123Z`.

For each owner, exact path `src/App.jsx`; expected effect: “Presentation-only extraction of the existing workspace-pane observer/control into an independently mounted shared component. App.jsx changes only to import and use the extracted component. Initial pane state remains expanded, identical to main.” Prohibited changes: “No portal-specific source, role, permission, route, data, workflow or business-rule change; no Firestore, Worker, signing, invitation, archive, retention, security, secrets or deployment change.”

Required validation: exact App.jsx diff proves only import/removal of the inline component while the existing mount remains; same-main baseline; `authenticated-governance-regression.spec.mjs` at 390, 768 and 1440 px; each owner’s lock tests and portal smoke; guard; no auth/business/data/route/workflow changes.

## Protected file: `src/styles/portal-readability-standard.css` — seven independent owner declarations

Owners: Board Members Portal, Communication and Media Portal, Grants Intelligence and Funding Opportunities Portal, Invitation Portal, Meeting Portal, Members and Employees Portal, and Signature Portal. Use each matching `docs/portal-protection/records/<owner>.json`; their repair windows expire at the respective UTC times listed above (GIS does not own this shared stylesheet).

Exact path: `src/styles/portal-readability-standard.css`. Expected effect: “Remove only the superseded workspace-pane selectors; the pane presentation is owned by `src/workspace/WorkspacePaneCollapseControls.css`. All unrelated readability rules remain unchanged.” Prohibited changes: “No unrelated typography, contrast tokens, portal layout, shell/sidebar/main/content selectors, portal styles, or business, role, permission, route, data or workflow behaviour.”

Required validation: exact removed-block diff; component stylesheet selector audit; contrast ratios >=4.8:1 in light and dark themes for default, hover, focus-visible, active and disabled; 390/768/1440 browser results; each of the seven owners’ lock tests and portal smoke; guard.

## Protected file: `src/styles/mobile-app-enhancement.css` — seven independent owner declarations

Owners: Board Members Portal, Communication and Media Portal, Grants Intelligence and Funding Opportunities Portal, Invitation Portal, Meeting Portal, Members and Employees Portal, and Signature Portal. Use each matching owner record above; window expiries are Board `2026-12-21T06:15:28.749Z`, Communication `2026-12-21T06:16:57.158Z`, Grants `2026-12-21T06:18:02.571Z`, Invitation `2026-12-21T06:18:30.498Z`, Meeting `2026-12-21T06:18:55.242Z`, Members and Employees `2026-12-21T06:19:25.854Z`, Signature `2026-12-21T06:19:54.123Z`.

Exact path: `src/styles/mobile-app-enhancement.css`. Expected effect: “Presentation-only tablet viewport correction: constrain active portal content, its direct children, enhanced pane roots and table wrappers to the available 761–1100px width so min-content descendants cannot push the pane control outside the viewport. Preserve the sticky-safe document clip, existing phone (<=760px) rules and desktop (>1100px) rules. No shell layout, navigation, route or portal-specific behaviour changes.” Prohibited changes: “No `.app-shell`, `.sidebar`, `.main-area` or `.content-area` selectors; no other mobile layout changes; no authorization, business, data, workflow or routing changes.”

Required validation: before/after tablet trace; assertion that the 761–1100px portal-content constraints keep the EXPAND control within the viewport while the <=760px phone rule and sticky-safe document clipping remain unchanged; 390/768/1440 browser run; screenshot comparison for all pane-rendering portals plus at least five non-pane portals including Board Members; owner lock tests and smoke checks. Note: existing repair-window scope does not currently list this exact path; scope approval/renewal must be handled by the owner without changing the window in this PR.

## Unprotected component files

`src/workspace/WorkspacePaneCollapseControls.jsx` and `.css` are newly added component-owned files outside the exact protected paths enumerated in `docs/portal-protection/portal-register.json`. The registry is not changed.

## Deferred stage

PR-B changes only the initial pane state to collapsed and begins only after PR-A merges. It is intentionally not included in this PR.