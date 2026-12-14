import { requireStampCapability as resolveStampCapability } from "./documentStamp.mjs";
import { HttpError, randomHex } from "./util.mjs";

// The Gateway supplies the active authority and capability set from the current session.
export function requireStampCapability(user) {
  return resolveStampCapability(user);
}

export async function authorizeStampUser(user, ctx) {
  try {
    if (typeof ctx?.verifyStampCapability !== "function") {
      const error = new HttpError(403, "A server-verified access-authority session is required.");
      error.code = "ACCESS_AUTHORITY_REQUIRED";
      throw error;
    }
    const resolution = await ctx.verifyStampCapability(user);
    const authorityRole = String(resolution?.authorityRole || "").trim();
    const capabilities = Array.isArray(resolution?.capabilities) ? resolution.capabilities : [];
    const authorizedUser = {
      ...user,
      emailVerified: resolution.emailVerified === true,
      disabled: resolution.disabled === true,
      role: authorityRole,
      roles: authorityRole ? [authorityRole] : [],
      assignedRoles: authorityRole ? [authorityRole] : [],
      capabilities
    };
    return resolveStampCapability(authorizedUser);
  } catch (cause) {
    const reasonCode = String(cause?.code || (Number(cause?.status) === 503
      ? "STAMP_AUTH_STATUS_UNAVAILABLE" : "ACCESS_AUTHORITY_CAPABILITY_REQUIRED"));
    const status = Number(cause?.status) === 503 ? 503 : 403;
    const auditEvent = {
      userUid: String(user?.uid || ""),
      authorityRole: String(user?.role || ""),
      action: "STAMP_AUTHORIZATION_DENIED",
      reasonCode,
      timestampEAT: formatTimestampEAT(new Date())
    };
    console.warn("STAMP_AUTHORIZATION_DENIED", { reasonCode });
    try {
      await ctx.meta?.create?.("stampAudit", "stamp-denied-" + randomHex(10), auditEvent);
    } catch {
      console.warn("STAMP_AUTHORIZATION_DENIAL_AUDIT_WRITE_FAILED", { reasonCode });
    }
    const safeMessages = {
      STAMP_AUTH_ACCOUNT_DISABLED: "Disabled Firebase accounts cannot manage document stamps.",
      STAMP_EMAIL_UNVERIFIED: "A verified Firebase identity is required for document stamps.",
      STAMP_AUTH_ACCOUNT_MISSING: "The Firebase account is not eligible to manage document stamps.",
      STAMP_AUTH_STATUS_UNAVAILABLE: "The authenticated identity could not be verified.",
      ACCESS_AUTHORITY_REQUIRED: "Select your access authority first.",
      ACCESS_AUTHORITY_MISMATCH: "The current access authority does not permit this action.",
      ACCESS_AUTHORITY_CAPABILITY_REQUIRED: "The selected access authority does not have permission to manage institutional stamps."
    };
    const error = new HttpError(status, safeMessages[reasonCode] || "Institutional stamp authorization could not be verified.");
    error.code = reasonCode;
    throw error;
  }
}

function formatTimestampEAT(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("A valid audit timestamp is required.");
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day} ${fields.hour}:${fields.minute}:${fields.second} EAT`;
}

export function buildAuditEntry({ user, documentId, action, sha256Before, sha256After }) {
  requireStampCapability(user);
  return {
    userUid: user.uid,
    authorityRole: user.role,
    documentId,
    action,
    timestampEAT: formatTimestampEAT(new Date()),
    sha256Before,
    sha256After
  };
}
