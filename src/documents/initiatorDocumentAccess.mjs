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
