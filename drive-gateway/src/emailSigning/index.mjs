import { HttpError, randomHex, safeEqual, sha256Hex } from "../util.mjs";

// Owner-authorised release: new email-link envelopes use the reusable v2 invitation/session lifecycle.
export const EMAIL_SIGNING_REBUILD_ENABLED = true;
export const EMAIL_SIGNING_ALREADY_SIGNED = "This document is already signed.";
export const EMAIL_SIGNING_RESEND_STATUSES = Object.freeze([
  "invited", "opened", "expired", "replaced", "revoked", "send failed", "signing interrupted"
]);
const CLOSED_ENVELOPES = new Set(["Completed", "Voided", "Declined", "Cancelled", "Canceled"]);
const normalizeEmail = value => String(value || "").trim().toLowerCase();

export async function issueEmailSigningLink({ envelopeId, signerId, email, now = new Date(), secret = randomHex(32), expiresAt = null }) {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new HttpError(400, "A valid signer email is required.");
  if (!/^[0-9a-f]{64}$/i.test(String(secret))) throw new HttpError(400, "Email signing links require a 256-bit secret.");
  const createdAt = new Date(now).toISOString();
  const expiry = expiresAt == null ? null : new Date(expiresAt);
  if (expiresAt != null && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= new Date(now).getTime())) throw new HttpError(400, "Email signing-link expiry must be a valid future time.");
  return {
    token: String(secret).toLowerCase(),
    record: {
      tokenHash: await sha256Hex(String(secret).toLowerCase()),
      emailHash: await sha256Hex(normalized),
      envelopeId: String(envelopeId),
      signerId: String(signerId),
      createdAt,
      // Expiry is optional. Payment Sheet invitations intentionally omit it and remain valid until completion or explicit revocation/replacement.
      ...(expiry ? { expiresAt: expiry.toISOString() } : {}),
      status: "issued",
      attemptCount: 0,
      openCount: 0,
      ipAttempts: {},
      lastIpHash: null,
      usedAt: null,
      revokedAt: null
    }
  };
}

export async function inspectEmailSigningLink({ token, envelope, signer, now = new Date() }) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== String(envelope?.id || "") || parts[1] !== String(signer?.id || "") || !/^[0-9a-f]{64}$/i.test(parts[2])) {
    throw new HttpError(401, "This signing link is unavailable. Contact the document owner for a new invitation.");
  }
  const suppliedHash = await sha256Hex(parts[2].toLowerCase());
  const currentHash = String(signer?.tokenHash || "");
  const matchesCurrent = Boolean(currentHash) && safeEqual(suppliedHash, currentHash);
  // A forwarded invitation can be opened by more than one browser. Keep each
  // short-lived session independently valid instead of replacing the previous
  // recipient's session whenever another person opens the same invitation.
  const sessions = Array.isArray(signer?.emailLinkSessions) ? signer.emailLinkSessions : [];
  const sessionRecord = sessions.find(item => item?.tokenHash && safeEqual(suppliedHash, String(item.tokenHash)));
  const legacySessionMatch = !sessionRecord && Boolean(signer?.emailLinkSessionHash) && safeEqual(suppliedHash, String(signer.emailLinkSessionHash));
  const sessionMatch = Boolean(sessionRecord || legacySessionMatch);

  const completed = envelope?.status === "Completed";
  if (!matchesCurrent && !sessionMatch) {
    const replaced = (signer?.emailLinkTokenHistory || []).some(item => item?.status === "replaced" && safeEqual(suppliedHash, String(item.tokenHash || "")));
    if (replaced) throw new HttpError(410, "This link was replaced. Please use the newest email.");
    throw new HttpError(401, "This signing link is unavailable. Contact the document owner for a new invitation.");
  }
  const tokenKind = sessionMatch ? "session" : "invitation";
  const expiryValue = tokenKind === "session" ? sessionRecord?.expiresAt : signer?.paymentInvitationExpiresAt;
  if (expiryValue) {
    const expiryTime = Date.parse(String(expiryValue));
    if (!Number.isFinite(expiryTime) || expiryTime <= new Date(now).getTime()) throw new HttpError(410, "This signing link has expired. Contact the document owner for a new invitation.");
  }
  const completedReadOnly = completed && tokenKind === "invitation" && signer?.status === "Signed" && matchesCurrent;
  const status = String(tokenKind === "session" ? (sessionRecord?.status || signer.emailLinkSessionStatus || "") : signer.emailLinkStatus || "");
  const completedSession = tokenKind === "session" && completed && signer.status === "Signed" && status === "used";
  if (CLOSED_ENVELOPES.has(String(envelope?.status || "")) && !completedSession && !completedReadOnly) {
    throw new HttpError(410, "This signing envelope is no longer active.");
  }
  const permitted = tokenKind === "session"
    ? status === "active" || completedSession
    : ["issued", "opened", "expired"].includes(status) || completedReadOnly;
  if (!permitted) {
    if (signer?.status === "Signed" && tokenKind === "invitation" && !completedReadOnly) throw new HttpError(410, EMAIL_SIGNING_ALREADY_SIGNED);
    throw new HttpError(410, "This signing link has expired or is no longer active.");
  }
  // Email-link access is invitation-scoped, not device-session-scoped.
  // A device session remains valid until the signer submits, or the owner
  // revokes/replaces the invitation. Legacy expiry timestamps are ignored.
  return { ok: true, tokenKind, suppliedHash, sessionRecord: sessionRecord || null, expiry: null };
}
export function createFreshSigningSession({ envelopeId, signerId }) {
  const secret = randomHex(32);
  return {
    token: `${envelopeId}.${signerId}.${secret}`,
    secret,
    expiresAt: null
  };
}

function hasPendingSequentialPredecessor(envelope, signer) {
  return (envelope?.signingMode || "Sequential") === "Sequential" &&
    (Array.isArray(envelope?.signers) ? envelope.signers : []).some(item =>
      Number(item?.order) < Number(signer?.order) && item?.status !== "Signed"
    );
}

export function canResendEmailSigningLink(envelope, signer) {
  return Boolean(envelope && signer && signer.status !== "Signed" &&
    !CLOSED_ENVELOPES.has(String(envelope.status || "")) &&
    !hasPendingSequentialPredecessor(envelope, signer));
}

export function assertCanResendEmailSigningLink(envelope, signer) {
  if (!envelope || !signer) throw new HttpError(404, "Signer assignment not found.");
  if (signer.status === "Signed") throw new HttpError(409, "A signer who has completed signing cannot receive another link.");
  if (hasPendingSequentialPredecessor(envelope, signer)) throw new HttpError(409, "This signer is not yet at the current signing position. Later signers cannot be emailed early.");
  if (CLOSED_ENVELOPES.has(String(envelope.status || ""))) throw new HttpError(409, "A completed or cancelled signing envelope cannot send another link.");
}

export function reserveEmailSigningResend(signer, attemptId, now = new Date()) {
  const attempts = Array.isArray(signer?.resendAttempts) ? signer.resendAttempts : [];
  return { ...signer, resendAttempts: [...attempts, { id: String(attemptId), startedAt: new Date(now).toISOString() }] };
}

export function rollbackEmailSigningResend(signer, attemptId) {
  const attempts = Array.isArray(signer?.resendAttempts) ? signer.resendAttempts : [];
  return { ...signer, resendAttempts: attempts.filter(item => item?.id !== String(attemptId)) };
}

export async function commitEmailSigningResend(signer, { attemptId, tokenHash, now = new Date(), emailHash = null }) {
  if (!signer || signer.status === "Signed" || !(Array.isArray(signer.resendAttempts) && signer.resendAttempts.some(item => item?.id === String(attemptId)))) {
    throw new HttpError(409, "The invitation was sent but its signer reservation changed; refresh delivery status before another resend.");
  }
  const at = new Date(now).toISOString();
  const oldHash = String(signer.tokenHash || "");
  const priorHistory = signer.emailLinkTokenHistory || [];
  const alreadyRecorded = oldHash && priorHistory.some(item => item?.tokenHash === oldHash);
  const history = [...priorHistory, ...(oldHash && !alreadyRecorded ? [{ tokenHash: oldHash, status: "replaced", replacedAt: at }] : [])].slice(-20);
  const next = {
    ...signer,
    tokenHash: String(tokenHash),
    emailHash: emailHash || signer.emailHash || null,
    emailLinkStatus: "issued",
    emailLinkSessionStatus: "revoked",
    emailLinkSessionHash: null,
    emailLinkSessionExpiresAt: null,
    emailLinkSessions: [],
    emailLinkExpiresAt: null,
    tokenExpiresAt: null,
    emailLinkAttemptCount: 0,
    emailLinkOpenCount: 0,
    emailLinkIpAttempts: {},
    emailLinkLastIpHash: null,
    emailLinkOpenedAt: null,
    emailLinkTokenHistory: history,
    invitation: "Sent"
  };
  next.resendAttempts = (Array.isArray(next.resendAttempts) ? next.resendAttempts : []).filter(item => item?.id !== String(attemptId));
  return next;
}

export async function updateEmailSignerContact(signer, { email, name, now = new Date() }) {
  if (!signer || signer.status === "Signed") throw new HttpError(409, "Signer details cannot be changed after signing.");
  const normalizedEmail = normalizeEmail(email ?? signer.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new HttpError(400, "A valid signer email is required.");
  const normalizedName = String(name ?? signer.name ?? "").trim();
  if (!normalizedName || normalizedName.length > 160) throw new HttpError(400, "A valid signer name is required.");
  return {
    signer: {
      ...signer,
      email: normalizedEmail,
      emailHash: await sha256Hex(normalizedEmail),
      name: normalizedName,
      declaredParticulars: { ...(signer.declaredParticulars || {}), name: normalizedName }
    },
    audit: {
      type: "email_link.signer_contact_updated",
      signerId: signer.id,
      at: new Date(now).toISOString(),
      previousEmailHash: signer.emailHash || await sha256Hex(normalizeEmail(signer.email)),
      nextEmailHash: await sha256Hex(normalizedEmail),
      previousName: String(signer.name || ""),
      nextName: normalizedName,
      fieldsPreserved: true
    }
  };
}

export function markEmailSignerSigned(signer, at = new Date()) {
  return {
    ...signer,
    status: "Signed",
    emailLinkStatus: "used",
    emailLinkSessionStatus: "used",
    emailLinkSessionConsumedAt: new Date(at).toISOString(),
    emailLinkSessions: (Array.isArray(signer.emailLinkSessions) ? signer.emailLinkSessions : []).map(session => ({ ...session, status: "used", consumedAt: new Date(at).toISOString() }))
  };
}

export function maskEmailForConfirmation(email) {
  const value = normalizeEmail(email);
  const [local, domain] = value.split("@");
  if (!local || !domain) return "recipient";
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

export function formatEmailLinkExpiryEAT(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "expiry unavailable";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam",
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).format(date) + " EAT";
}
