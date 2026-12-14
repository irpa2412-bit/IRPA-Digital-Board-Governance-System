import { HttpError, sha256Hex } from "./util.mjs";
import { authorityHasCapability } from "./authorityRegistry.mjs";

export const STAMP_AUDIT_ACTIONS = Object.freeze(["STAMP", "REMOVE_STAMP"]);
export const STAMP_DOCUMENT_TYPES = Object.freeze(["pdf", "docx"]);

/**
 * Stamp authority is deliberately narrower than general Gateway administration.
 * The current Gateway session must carry the institutional-stamp capability.
 */
export function requireStampCapability(user) {
  if (user?.disabled === true) {
    const error = new HttpError(403, "Disabled Firebase accounts cannot manage document stamps.");
    error.code = "STAMP_AUTH_ACCOUNT_DISABLED";
    throw error;
  }
  if (user?.emailVerified === false) {
    const error = new HttpError(403, "A verified Firebase identity is required for document stamps.");
    error.code = "STAMP_EMAIL_UNVERIFIED";
    throw error;
  }
  if (!authorityHasCapability(user?.role, "institutional-stamp") || !Array.isArray(user?.capabilities) || !user.capabilities.includes("institutional-stamp")) {
    const error = new HttpError(403, "The selected access authority does not have the institutional-stamp capability.");
    error.code = "ACCESS_AUTHORITY_CAPABILITY_REQUIRED";
    throw error;
  }
  if (typeof user?.uid !== "string" || !user.uid.trim()) {
    const error = new HttpError(401, "Authenticated user identity is required.");
    error.code = "STAMP_AUTH_REQUIRED";
    throw error;
  }
  return user;
}

/** Identify supported stamp formats from the filename; never trust the MIME header. */
export function stampDocumentType(filename) {
  const name = String(filename ?? "").trim();
  if (/\.doc$/i.test(name)) throw new HttpError(415, "Save as .docx to stamp");
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.docx$/i.test(name)) return "docx";
  throw new HttpError(415, "Only PDF and .docx documents can be stamped.");
}

/** Create the immutable, hash-attributed audit payload for a stamp mutation. */
export async function buildStampAuditEntry({
  user,
  documentId,
  action,
  beforeBytes,
  afterBytes,
  now = new Date()
}) {
  requireStampCapability(user);
  if (!STAMP_AUDIT_ACTIONS.includes(action)) throw new HttpError(400, "Invalid stamp audit action.");
  const id = String(documentId ?? "").trim();
  if (!id || id.length > 160) throw new HttpError(400, "A valid document identifier is required.");
  if (!(beforeBytes instanceof Uint8Array) || !(afterBytes instanceof Uint8Array)) {
    throw new HttpError(400, "Stamp audit requires original and resulting document bytes.");
  }
  const instant = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(instant.getTime())) throw new HttpError(400, "A valid audit timestamp is required.");
  return Object.freeze({
    userUid: user.uid,
    documentId: id,
    action,
    occurredAt: instant.toISOString(),
    timeZone: "Africa/Dar_es_Salaam",
    beforeSha256: await sha256Hex(beforeBytes),
    afterSha256: await sha256Hex(afterBytes)
  });
}

/** Refuse to report successful restoration unless bytes match the preserved source hash. */
export async function verifyStampRestoration(restoredBytes, originalSha256) {
  if (!(restoredBytes instanceof Uint8Array) || !/^[a-f0-9]{64}$/i.test(String(originalSha256 ?? ""))) {
    throw new HttpError(400, "Original document hash is missing or invalid.");
  }
  const restoredSha256 = await sha256Hex(restoredBytes);
  if (restoredSha256.toLowerCase() !== String(originalSha256).toLowerCase()) {
    throw new HttpError(409, "Restored document hash does not match the pre-stamp original.");
  }
  return { restoredSha256, verified: true };
}
