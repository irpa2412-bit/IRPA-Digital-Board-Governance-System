export function documentPathwayFlags(env = {}) {
  const canaryUids = [...new Set(
    String(env.IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS || "")
      .split(",")
      .map(uid => uid.trim())
      .filter(Boolean)
  )];
  const enabled = env.IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS === "true";
  const allUsersRequested = env.IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS === "true";
  const mode = !enabled ? "disabled"
    : allUsersRequested && canaryUids.length === 0 ? "all-users"
    : allUsersRequested ? "misconfigured"
    : canaryUids.length > 0 ? "canary"
    : "misconfigured";
  return {
    enabled,
    mode,
    canaryCount: canaryUids.length,
    allowsUid: uid => mode === "all-users"
      ? Boolean(String(uid || "").trim())
      : mode === "canary" && canaryUids.includes(String(uid || "").trim())
  };
}
