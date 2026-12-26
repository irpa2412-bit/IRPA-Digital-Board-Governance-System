const GRANT_INTELLIGENCE_PORTAL = "Grant Intelligence & Funding Opportunities";

/**
 * Preserve the legacy global notification listener unless the opt-in scope flag is enabled.
 * When enabled, only the active Grant Intelligence portal mounts the listener.
 */
export function shouldShowGrantOpportunityNotifications(activePortal, scopeEnabled) {
  return scopeEnabled !== true || String(activePortal || "") === GRANT_INTELLIGENCE_PORTAL;
}
