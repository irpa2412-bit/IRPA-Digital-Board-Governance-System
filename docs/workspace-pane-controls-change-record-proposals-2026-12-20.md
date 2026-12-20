# PR-A D30 change-record proposals

Status: DRAFT — owner approval required. No owner record, repair window, registry or guard is modified by this PR-A.

## Common presentation-only effect

Extract the existing workspace-pane observer and controls from src/App.jsx into a dedicated shared component. The shell imports and mounts that component. The initial pane state remains expanded exactly as on current main. No authentication, authority, portal routing, permission, approval, business-rule, workflow, data, signature, audit, archive or persistence behaviour changes. The toggle changes only pane visibility and the existing inert/ARIA presentation state.

Prohibited: no portal-specific source, roles, permissions, routes, data, workflows or business rules; no Firestore, Worker, signing, invitation, archive, retention, security or deployment change.

## Protected file: src/App.jsx

Add an independent declaration for this exact file to each owner record:
- Board Members Portal — docs/portal-protection/records/board-members-portal.json
- Communication and Media Portal — docs/portal-protection/records/communication-and-media-portal.json
- GIS Mapping — docs/portal-protection/records/gis-mapping.json
- Grants Intelligence and Funding Opportunities Portal — docs/portal-protection/records/grants-intelligence-and-funding-opportunities-portal.json
- Invitation Portal — docs/portal-protection/records/invitation-portal.json
- Meeting Portal — docs/portal-protection/records/meeting-portal.json
- Members and Employees Portal — docs/portal-protection/records/members-and-employees-portal.json
- Signature Portal — docs/portal-protection/records/signature-portal.json

Per-owner declaration text:
- Exact file: src/App.jsx.
- Expected effect: “Presentation-only extraction of the existing workspace-pane observer/control into an independently mounted shared component. The app shell changes only to import and render the component. Initial pane state remains expanded, identical to main. No authentication, authority, route, permission, workflow, business-rule, data, signature, audit or persistence behaviour changes.”
- Prohibited changes: “No portal-specific source, role, permission, route, data, workflow or business-rule change. No Firestore, Worker, signing, invitation, archive, retention, security or deployment change.”
- Required validation evidence: exact diff; same-main baseline; authenticated-governance-regression.spec.mjs at 390, 768 and 1440 px; all eight owners’ independent lock tests and portal smoke checks; guard result; main-versus-PR-A screenshots for every pane-rendering portal and at least five non-pane portals including Board Members Portal; evidence on one PR-A head SHA. Status: pending CI and owner approval.

## Protected file: src/styles/portal-readability-standard.css

Add an independent declaration for this exact file to each of these seven owner records:
- Board Members Portal — docs/portal-protection/records/board-members-portal.json
- Communication and Media Portal — docs/portal-protection/records/communication-and-media-portal.json
- Grants Intelligence and Funding Opportunities Portal — docs/portal-protection/records/grants-intelligence-and-funding-opportunities-portal.json
- Invitation Portal — docs/portal-protection/records/invitation-portal.json
- Meeting Portal — docs/portal-protection/records/meeting-portal.json
- Members and Employees Portal — docs/portal-protection/records/members-and-employees-portal.json
- Signature Portal — docs/portal-protection/records/signature-portal.json

Per-owner declaration text:
- Exact file: src/styles/portal-readability-standard.css.
- Expected effect: “Remove only the superseded workspace-pane presentation selectors from the shared readability stylesheet. The same presentation rules are supplied by the feature-owned stylesheet imported by the extracted pane component. This is a stylesheet ownership/scope relocation only; all unrelated portal readability rules remain unchanged.”
- Prohibited changes: “No unrelated typography, contrast tokens, portal layout, shared shell/sidebar/main/content selectors, portal-specific styles, business behaviour, role, permission, route, data or workflow change.”
- Required validation evidence: exact stylesheet diff; selector audit proving removed pane selectors moved to component stylesheet and every component stylesheet selector uses only .irpa-workspace-pane-*; contrast measurements for default, hover, focus-visible, active and disabled states in light and dark themes; authenticated viewport tests at 390, 768 and 1440 px; all seven owners’ lock tests and smoke checks; main-versus-PR-A screenshot matrix. Status: pending CI and owner approval.

## Files deliberately untouched

- src/styles/mobile-app-enhancement.css: current main contains no workspace-pane selectors. The generic tablet shell overrides from PR #1455 are not copied; no declaration is requested for that file.
- src/styles/portal-readability-standard.css is the current-main protected stylesheet that contains the superseded pane rules. GIS Mapping does not own that stylesheet path and is excluded from this stylesheet declaration.
- New component files are under src/workspace/, outside all protected paths listed in docs/portal-protection/portal-register.json.
