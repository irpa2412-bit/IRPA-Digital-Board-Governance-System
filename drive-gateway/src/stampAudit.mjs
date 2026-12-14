import { requireExecutiveDirector as resolveExecutiveDirector } from "./documentStamp.mjs";
import { HttpError, randomHex } from "./util.mjs";
import { normalizeGatewayAuthority } from "./signatureAuthority.mjs";

// Reuse the Gateway's established stamp-authority resolver; do not duplicate role policy.
export function requireExecutiveDirector(user) {
  return resolveExecutiveDirector(user);
}

export async function authorizeStampUser(user, ctx, request) {
  try {
    const sessionId = String(request?.headers?.get?.("x-irpa-session-id") || "").trim();
    if (!sessionId) {
      const error = new HttpError(403, "Select your access authority first.");
      error.code = "STAMP_ED_AUTHORITY_REQUIRED";
      throw error;
    }
    if (typeof ctx?.verifyStampSessionAuthority !== "function") {
      const error = new HttpError(403, "Select your access authority first.");
      error.code = "STAMP_ED_AUTHORITY_REQUIRED";
      throw error;
    }
    const sessionAuthority = await ctx.verifyStampSessionAuthority(user, sessionId);
    if (normalizeGatewayAuthority(sessionAuthority?.authorityRole) !== "executive director") {
      const error = new HttpError(403, "The current session access authority must be Executive Director to use the electronic stamp.");
      error.code = "STAMP_ED_AUTHORITY_REQUIRED";
      throw error;
    }
    const resolution = typeof ctx?.verifyExecutiveDirector === "function"
      ? await ctx.verifyExecutiveDirector(user)
      : { authorityRole: resolveExecutiveDirector(user).role || "Executive Director", emailVerified: user?.emailVerified, disabled: user?.disabled };
    const authorityRole = String(resolution?.authorityRole || "").trim();
    if (normalizeGatewayAuthority(authorityRole) !== "executive director") {
      const error = new HttpError(403, "No Executive Director role resolved for this account.");
      error.code = "STAMP_ED_ROLE_REQUIRED";
      throw error;
    }
    const existingRoles = Array.isArray(user?.roles) ? user.roles
      : typeof user?.roles === "string" ? user.roles.split(",") : [];
    const existingAssigned = Array.isArray(user?.assignedRoles) ? user.assignedRoles
      : typeof user?.assignedRoles === "string" ? user.assignedRoles.split(",") : [];
    const authorizedUser = {
      ...user,
      emailVerified: resolution.emailVerified === true,
      disabled: resolution.disabled === true,
      role: user?.role || authorityRole,
      roles: [...new Set([...existingRoles, authorityRole])],
      assignedRoles: [...new Set([...existingAssigned, authorityRole])]
    };
    return resolveExecutiveDirector(authorizedUser);
  } catch (cause) {
    const reasonCode = String(cause?.code || (Number(cause?.status) === 503
      ? "STAMP_AUTH_STATUS_UNAVAILABLE" : "STAMP_ED_ROLE_REQUIRED"));
    const status = Number(cause?.status) === 503 ? 503 : 403;
    const auditEvent = {
      userUid: String(user?.uid || ""),
      action: "STAMP_AUTHORIZATION_DENIED",
      reasonCode,
      timestampEAT: formatTimestampEAT(new Date())
    };
    console.warn("STAMP_AUTHORIZATION_DENIED", {
      reasonCode,
      uidSuffix: String(user?.uid || "").slice(-4)
    });
    try {
      await ctx.meta?.create?.("stampAudit", "stamp-denied-" + randomHex(10), auditEvent);
    } catch {
      console.warn("STAMP_AUTHORIZATION_DENIAL_AUDIT_WRITE_FAILED", { reasonCode });
    }
    const safeMessages = {
      STAMP_AUTH_ACCOUNT_DISABLED: "Disabled Firebase accounts cannot manage document stamps.",
      STAMP_EMAIL_UNVERIFIED: "A verified Firebase identity is required for document stamps.",
      STAMP_AUTH_ACCOUNT_MISSING: "The Firebase account is not eligible to manage document stamps.",
      STAMP_AUTH_STATUS_UNAVAILABLE: "Executive Director identity could not be verified.",
      STAMP_ED_ROLE_REQUIRED: "No Executive Director role resolved for this account.",
      STAMP_ED_AUTHORITY_REQUIRED: "Select your access authority first, then select Executive Director for this session.",
    };
    const error = new HttpError(status,
      safeMessages[reasonCode] || "Executive Director authorization could not be verified.");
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
  requireExecutiveDirector(user);
  return {
    user,
    documentId,
    action,
    timestampEAT: formatTimestampEAT(new Date()),
    sha256Before,
    sha256After
  };
}
