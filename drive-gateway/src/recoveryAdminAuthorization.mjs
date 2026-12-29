const DEFAULT_LOOKUP_TIMEOUT_MS = 5000;
const REFUSAL_MESSAGE = "Administrator authorization is required.";

function refusal() {
  const error = new Error(REFUSAL_MESSAGE);
  error.status = 403;
  error.code = "RECOVERY_ADMIN_REQUIRED";
  return error;
}

async function withTimeout(promise, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("profile lookup timeout")), timeoutMs);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Authorizes only a currently authenticated Firebase session whose UID has
 * an active Administrator adminProfiles record. No email or fallback path.
 */
export async function requireRecoveryAdministrator({
  request,
  env,
  authenticateFirebaseRequest,
  getFirestoreDocument,
  now = Date.now,
  lookupTimeoutMs = DEFAULT_LOOKUP_TIMEOUT_MS
} = {}) {
  let claims;
  try {
    if (typeof authenticateFirebaseRequest !== "function") throw refusal();
    claims = await authenticateFirebaseRequest(request, env);
  } catch {
    throw refusal();
  }

  const uid = String(claims?.user_id || "").trim();
  const expiry = Number(claims?.exp);
  const currentSeconds = Math.floor(now() / 1000);
  if (!uid || !Number.isFinite(expiry) || expiry <= currentSeconds || !claims?.token) {
    throw refusal();
  }

  let profile;
  try {
    if (typeof getFirestoreDocument !== "function") throw refusal();
    profile = await withTimeout(
      getFirestoreDocument(env, "adminProfiles/" + uid, claims.token),
      Math.max(1, Math.min(5000, Number(lookupTimeoutMs) || DEFAULT_LOOKUP_TIMEOUT_MS))
    );
  } catch {
    throw refusal();
  }

  if (
    profile?.fields?.active?.booleanValue !== true ||
    profile?.fields?.role?.stringValue !== "Administrator"
  ) {
    throw refusal();
  }

  return claims;
}
