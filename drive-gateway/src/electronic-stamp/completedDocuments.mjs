const clean = value => String(value ?? "").trim();

export function selectCompletedStampDocuments(rows, { limit = 50, offset = 0 } = {}) {
  const safeLimit = Math.max(1, Math.min(50, Number.isInteger(Number(limit)) ? Number(limit) : 50));
  const safeOffset = Math.max(0, Math.min(10000, Number.isInteger(Number(offset)) ? Number(offset) : 0));
  const eligible = (Array.isArray(rows) ? rows : []).filter(envelope => {
    const signers = Array.isArray(envelope?.signers) ? envelope.signers : [];
    const completion = envelope?.completion || {};
    const ownerUid = clean(envelope?.createdBy || envelope?.createdByUid || envelope?.ownerUid);
    const origin = String(envelope?.recordOrigin || envelope?.dataEnvironment || "ACTUAL").toUpperCase();
    return String(envelope?.status || "").trim() === "Completed" &&
      signers.length > 0 &&
      signers.every(signer => String(signer?.status || "") === "Signed") &&
      Boolean(ownerUid && completion.primaryStorageId && completion.finalHash && completion.completedAt) &&
      envelope?.trialData !== true && envelope?.fixture !== true &&
      origin !== "TRIAL" && origin !== "TEST";
  }).sort((left, right) => {
    const leftAt = Date.parse(String(left?.completion?.completedAt || "")) || 0;
    const rightAt = Date.parse(String(right?.completion?.completedAt || "")) || 0;
    return rightAt - leftAt;
  });
  const documents = eligible.slice(safeOffset, safeOffset + safeLimit).map(envelope => ({
    envelopeId: clean(envelope.id || envelope.envelopeId),
    documentId: clean(envelope.documentId),
    reference: clean(envelope.externalReference || envelope.documentReference || envelope.documentId),
    title: clean(envelope.title || envelope.documentTitle || envelope.completion?.fileName) || "Completed signed document",
    fileName: clean(envelope.completion?.fileName),
    completedAt: clean(envelope.completion?.completedAt)
  })).filter(item => item.envelopeId);
  return { documents, total: eligible.length, limit: safeLimit, offset: safeOffset };
}
