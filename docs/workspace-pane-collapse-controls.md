# Workspace pane collapse controls

Import WorkspacePaneCollapseControls from src/workspace/WorkspacePaneCollapseControls.jsx and render it exactly once inside the authenticated application shell.

The component observes [data-active-portal-content] and enhances eligible .panel, .module-panel, .welcome-panel, section[aria-labelledby], and section[aria-label] roots that have a usable heading or accessible label. It owns generated IDs, the mutation observer, event delegation, and inert/ARIA state restoration. Existing buttons, inputs, status/live regions, workflow stages, identity/stat cards, record details, tables, PDF designers and signing surfaces are excluded. A feature can opt out by setting data-irpa-no-collapse on the pane or an ancestor. Do not add a second observer or a second global click handler.

PR-A preserves the current main baseline at 08f55b2: eligible panes start collapsed. This PR extracts that existing behaviour without changing it; it does not add a second collapse-default change. The component adds no authentication, authority, route, permission, approval, data, signature, audit or persistence behaviour. Collapse changes only visual visibility and inert/ARIA presentation state on the pane's direct children; it does not remove or mutate portal records. Expanding restores each direct child's original inert and aria-hidden values.

Keep D28 persistent elements (route banner, confidentiality badge and one-line principles statement) outside collapsible panes. Modal review popups retain the existing feature-owned pattern.

The component imports WorkspacePaneCollapseControls.css from the same folder. Selectors must use only the .irpa-workspace-pane-* namespace. Do not style shared shell selectors, shared design tokens or portal-specific selectors here. For each new feature, render inside the active portal content root, provide an accessible heading, opt critical workflow/editor regions out with data-irpa-no-collapse, keep D28 persistent elements outside panes, and validate 390, 768 and 1440 px plus all owning portal lock tests and the cross-portal screenshot comparison before merge.
