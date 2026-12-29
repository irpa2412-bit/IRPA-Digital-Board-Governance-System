export async function withLegacyDocumentFallback(v2Operation, legacyOperation) {
  try {
    const result = await v2Operation();
    if (result === null || result === undefined) throw new Error("V2 document pathway returned no result.");
    return result;
  } catch (error) {
    if (Number(error?.status) !== 404) throw error;
    const fallback = await legacyOperation();
    if (fallback === null || fallback === undefined) {
      throw new Error("Legacy document pathway returned no result.");
    }
    return fallback;
  }
}
