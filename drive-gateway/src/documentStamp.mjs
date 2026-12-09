import { HttpError, sha256Hex } from "./util.mjs";

export const STAMP_AUDIT_ACTIONS = Object.freeze(["STAMP", "REMOVE_STAMP"]);
export const STAMP_DOCUMENT_TYPES = Object.freeze(["pdf", "docx"]);

/**
 * Stamp authority is deliberately narrower than general Gateway administration.
 * The verified identity must carry the institutional Executive Director role.
 */
export function requireExecutiveDirector(user) {
  const values = [
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
    ...(Array.isArray(user?.assignedRoles) ? user.assignedRoles : [])
  ].map(value => String(value ?? "").trim());
  if (!values.includes("Executive Director")) {
    throw new HttpError(403, "Executive Director authorization is required for document stamps.");
  }
  if (typeof user?.uid !== "string" || !user.uid.trim()) {
    throw new HttpError(401, "Authenticated user identity is required.");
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
  requireExecutiveDirector(user);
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
