import { canonicalJson, HttpError, sha256Hex } from "./util.mjs";

const CURSOR_CONTEXT = "IRPA-DBGS:recovery-queue:cursor-signing:v1";
const CURSOR_TTL_SECONDS = 15 * 60;
const MAX_CURSOR_LENGTH = 8192;

function decodeBase64(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw new Error("Invalid base64");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function cursorExpired() {
  return new HttpError(400, "Cursor expired; reload.");
}

function cursorQueryMismatch() {
  return new HttpError(400, "Cursor does not match this recovery query; reload.");
}

async function deriveCursorSigningKey(env) {
  const secret = String(env?.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY || "").trim();
  if (!secret) throw new Error("Recovery cursor signing material is unavailable.");
  const material = decodeBase64(secret);
  if (![16, 24, 32].includes(material.byteLength)) {
    throw new Error("Recovery cursor signing material has an unsupported length.");
  }
  const hkdfMaterial = await crypto.subtle.importKey("raw", material, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode(CURSOR_CONTEXT),
      info: new TextEncoder().encode("HMAC-SHA-256 signing key; purpose separated from AES-GCM")
    },
    hkdfMaterial,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"]
  );
}

async function queryFingerprint(query) {
  return sha256Hex(canonicalJson(query ?? {}));
}

export async function createRecoveryCursor(
  env,
  { uid, query, sourceCursors = {}, globalBoundary = null, now = Date.now(), ttlSeconds = CURSOR_TTL_SECONDS } = {}
) {
  const ownerUid = String(uid || "").trim();
  if (!ownerUid || !sourceCursors || typeof sourceCursors !== "object" || Array.isArray(sourceCursors)) {
    throw new HttpError(400, "A valid recovery cursor context is required.");
  }
  const issuedAt = Math.floor(now / 1000);
  const payload = {
    v: 1,
    uid: ownerUid,
    query: await queryFingerprint(query),
    exp: issuedAt + Math.max(1, Math.min(CURSOR_TTL_SECONDS, Number(ttlSeconds) || CURSOR_TTL_SECONDS)),
    sourceCursors,
    globalBoundary
  };
  const encodedPayload = encodeBase64Url(new TextEncoder().encode(canonicalJson(payload)));
  const key = await deriveCursorSigningKey(env);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encodedPayload));
  return encodedPayload + "." + encodeBase64Url(new Uint8Array(signature));
}

export async function readRecoveryCursor(
  env,
  token,
  { uid, query, now = Date.now() } = {}
) {
  try {
    const value = String(token || "");
    if (!value || value.length > MAX_CURSOR_LENGTH) throw cursorExpired();
    const parts = value.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) throw cursorExpired();
    const key = await deriveCursorSigningKey(env);
    const signature = decodeBase64(parts[1]);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature,
      new TextEncoder().encode(parts[0])
    );
    if (!valid) throw cursorExpired();
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64(parts[0])));
    if (
      payload?.v !== 1 ||
      typeof payload.uid !== "string" ||
      !payload.uid ||
      !Number.isFinite(payload.exp) ||
      !payload.sourceCursors ||
      typeof payload.sourceCursors !== "object" ||
      Array.isArray(payload.sourceCursors)
    ) throw cursorExpired();
    if (payload.exp <= Math.floor(now / 1000)) throw cursorExpired();
    if (payload.uid !== String(uid || "").trim()) throw cursorExpired();
    if (payload.query !== await queryFingerprint(query)) throw cursorQueryMismatch();
    return {
      sourceCursors: payload.sourceCursors,
      globalBoundary: payload.globalBoundary ?? null,
      expiresAt: payload.exp
    };
  } catch (error) {
    if (error?.message === "Cursor does not match this recovery query; reload.") throw error;
    throw cursorExpired();
  }
}
