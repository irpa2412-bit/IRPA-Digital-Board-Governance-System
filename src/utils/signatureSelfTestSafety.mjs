export const SELF_TEST_PAGE_SIZE = 20;
export const SELF_TEST_DOCUMENT_TIMEOUT_MS = 15_000;
export const SELF_TEST_PAGE_TIMEOUT_MS = 60_000;
export const SELF_TEST_DOWNLOAD_MAX_BYTES = 18 * 1024 * 1024;
export const SELF_TEST_DOWNLOAD_MAX_BASE64_CHARS = Math.ceil(SELF_TEST_DOWNLOAD_MAX_BYTES / 3) * 4 + 8;
export const SELF_TEST_JSON_MAX_CHARS = 512_000;

const safeString = (value, max = 240) => String(value ?? "")
  .replace(/[\u0000-\u001f\u007f]/g, " ")
  .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
  .replace(/([?&](?:token|key|secret|code|signature)=)[^&\s]+/gi, "$1[redacted]")
  .trim()
  .slice(0, max);

export function safeSelfTestError(error, fallback = "The diagnostic could not complete. Sensitive response details were suppressed.") {
  if (typeof error === "string") return safeString(error, 220) || fallback;
  if (error?.name === "AbortError") return "The diagnostic was cancelled.";
  if (error?.code === "SELF_TEST_DOCUMENT_TIMEOUT") return "This document exceeded the 15-second diagnostic limit.";
  if (error?.code === "SELF_TEST_PAGE_TIMEOUT") return "The page reached its 60-second diagnostic limit; remaining documents were not checked.";
  if (Number.isInteger(Number(error?.httpStatus))) return "The authenticated Gateway request failed with HTTP " + Number(error.httpStatus) + ".";
  const message = safeString(error?.message || "");
  if (/pdf|worker|canvas/i.test(message)) return safeString(message, 220);
  return fallback;
}

export function normalizeSelfTestReconcileResponse(payload, expectedDocumentId) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.ok !== true ||
      !Array.isArray(payload.results) || payload.results.length !== 1) {
    throw new Error("The Gateway returned an invalid one-document reconciliation response.");
  }
  const item = payload.results[0];
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error("The Gateway returned an invalid diagnostic record.");
  }
  const documentId = safeString(item.documentId || "", 160);
  if (!documentId || documentId !== String(expectedDocumentId || "")) {
    throw new Error("The Gateway diagnostic record does not match the requested document ID.");
  }
  const result = {
    documentId,
    title: safeString(item.title, 240),
    fileId: safeString(item.fileId, 180),
    status: safeString(item.status, 48) || "unreadable",
    classification: safeString(item.classification, 64) || "UNKNOWN",
    step: safeString(item.step, 120),
    httpStatus: Number.isInteger(Number(item.httpStatus)) ? Number(item.httpStatus) : null,
    driveErrorReason: safeString(item.driveErrorReason, 120),
    mimeType: safeString(item.mimeType, 120),
    driveSize: Number.isFinite(Number(item.driveSize)) ? Number(item.driveSize) : null,
    storedSize: Number.isFinite(Number(item.storedSize)) ? Number(item.storedSize) : null,
    storedSha256: safeString(item.storedSha256, 64),
    computedSha256: safeString(item.computedSha256, 64),
    trashed: typeof item.trashed === "boolean" ? item.trashed : null,
    parents: Array.isArray(item.parents) ? item.parents.slice(0, 20).map(value => safeString(value, 180)) : [],
    createdTime: safeString(item.createdTime, 60),
    uploadedBy: safeString(item.uploadedBy, 160),
    uploadedAt: safeString(item.uploadedAt, 60),
    pdfParses: typeof item.pdfParses === "boolean" ? item.pdfParses : null,
    pdfPageCount: Number.isInteger(Number(item.pdfPageCount)) ? Number(item.pdfPageCount) : null,
    storedPageCount: Number.isInteger(Number(item.storedPageCount)) ? Number(item.storedPageCount) : null,
    pageCountComparison: safeString(item.pageCountComparison, 180),
    previousDescriptionDocumentId: safeString(item.previousDescriptionDocumentId, 160),
    reason: safeString(item.reason, 300)
  };
  if (result.driveSize !== null && (result.driveSize < 0 || result.driveSize > SELF_TEST_DOWNLOAD_MAX_BYTES)) {
    result.reason = "The stored file exceeds the self-test's 18 MiB download limit.";
    result.status = "unreadable";
    result.classification = "SIZE_LIMIT";
    result.fileId = "";
  }
  return result;
}

export function decodeSelfTestPdfBase64(value) {
  if (typeof value !== "string" || !value.length ||
      value.length > SELF_TEST_DOWNLOAD_MAX_BASE64_CHARS ||
      value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error("The controlled-document download returned invalid or oversized PDF data.");
  }
  const binary = atob(value);
  if (binary.length > SELF_TEST_DOWNLOAD_MAX_BYTES) {
    throw new Error("The controlled PDF exceeds the self-test's 18 MiB safety limit.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  if (bytes.length < 5 || String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") {
    throw new Error("The controlled-document download is not a valid PDF file.");
  }
  return bytes;
}

export function makeSelfTestFailureResult(item, error) {
  return {
    documentId: safeString(item?.documentId || item?.id, 160),
    title: safeString(item?.title || item?.fileName || item?.reference || item?.documentId || item?.id, 240),
    fileId: safeString(item?.fileId || item?.driveFileId || item?.archiveFileId, 180),
    status: "unreadable",
    classification: "REQUEST_FAILED",
    step: "Self-test document check",
    httpStatus: Number.isInteger(Number(error?.httpStatus)) ? Number(error.httpStatus) : null,
    reason: safeSelfTestError(error)
  };
}
