import { requireExecutiveDirector as resolveExecutiveDirector } from "./documentStamp.mjs";
import { HttpError, randomHex } from "./util.mjs";
import { normalizeGatewayAuthority } from "./signatureAuthority.mjs";

// Reuse the Gateway's established stamp-authority resolver; do not duplicate role policy.
export function requireExecutiveDirector(user) {
  return resolveExecutiveDirector(user);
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
