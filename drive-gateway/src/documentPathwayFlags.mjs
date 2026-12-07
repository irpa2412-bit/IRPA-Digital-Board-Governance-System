export function documentPathwayFlags(env = {}) {
  const canaryUids = [...new Set(
    String(env.IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS || "")
      .split(",")
      .map(uid => uid.trim())
      .filter(Boolean)
  )];
  return {
    enabled: env.IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS === "true",
    canaryCount: canaryUids.length,
    allowsUid: uid => env.IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS === "true" &&
      canaryUids.includes(String(uid || ""))
  };
}
