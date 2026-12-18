/**
 * Restrict an INITIATOR workspace to the document types returned by the
 * authenticated Gateway grant resolver. The caller supplies portal-filtered
 * entries; an empty or missing scope fails closed.
 */
export function filterInitiatorDocumentEntries(entries, allowedDocumentTypes) {
  const scope = new Set(
    (Array.isArray(allowedDocumentTypes) ? allowedDocumentTypes : [])
      .map(value => String(value ?? "").trim())
      .filter(Boolean)
  );
  if (!scope.size) return [];
  return entries.filter(([type, spec]) =>
    type !== "DOCUMENT_REGISTER" &&
    spec?.registration !== false &&
    (scope.has("*") || scope.has(type))
  );
}

/**
 * Preserve an employee's existing role-based document entries while adding
 * only the additional types covered by their active INITIATOR grant.
 */
export function mergeInitiatorDocumentEntries(roleEntries, initiatorEntries) {
  const merged = new Map();
  for (const entry of [...roleEntries, ...initiatorEntries]) {
    if (Array.isArray(entry) && entry.length >= 2) merged.set(entry[0], entry);
  }
  return [...merged.values()];
}
