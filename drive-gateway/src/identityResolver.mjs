const active = value => ["active","activated"].includes(String(value || "").trim().toLowerCase());

// Cache raw identity-profile documents briefly to absorb repeated login retries during
// Firestore capacity incidents. Activation and authority decisions are recomputed on
// every request from these records; no authorization result is cached.
const IDENTITY_PROFILE_CACHE_TTL_MS = 15_000;
const IDENTITY_PROFILE_CACHE_MAX_ENTRIES = 512;
const IDENTITY_PROFILE_RETRY_MAX_ATTEMPTS = 3;
const IDENTITY_PROFILE_RETRY_BASE_DELAY_MS = 100;
const IDENTITY_PROFILE_RETRY_MAX_DELAY_MS = 250;
const IDENTITY_PROFILE_RETRY_MAX_TOTAL_WAIT_MS = 500;
const defaultSleep = delay => new Promise(resolve => setTimeout(resolve, delay));
const identityProfileCache = new Map();

function identityProfileCacheKey(env, uid, email) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || "").trim();
  return projectId ? projectId + ":" + uid + ":" + String(email || "").trim().toLowerCase() : "";
}

export function isFirestoreCapacityFailure(error) {
  let current = error;
  for (let depth = 0; current && depth < 6; depth += 1) {
    const status = Number(current.status || current.statusCode || 0);
    const detail = [current.code, current.message, current.details].filter(Boolean).join(" ");
    if (status === 429 || Number(current.code) === 8 || /RESOURCE_EXHAUSTED|quota.{0,30}exceed|HTTP\s*429|\b429\b|TOO_MANY_REQUESTS/i.test(detail)) return true;
    current = current.cause;
  }
  return false;
}

export function isHardFirestoreQuotaFailure(error) {
  let current = error;
  for (let depth = 0; current && depth < 6; depth += 1) {
    const detail = [current.code, current.message, current.details].filter(Boolean).join(" ");
    if (/quota\\s+(?:exceeded|exhausted|limit)|daily\\s+quota|per[- ]day\\s+quota|billing\\s+quota/i.test(detail)) return true;
    current = current.cause;
  }
  return false;
}

function redactedIdentityError(error) {
  const message = String(error?.message || "Firestore identity lookup failed.")
    .replace(/(Bearer\\s+)[^\\s,;]+/gi, "$1[REDACTED]")
    .replace(/\\bAIza[0-9A-Za-z_-]{20,}\\b/g, "[REDACTED_API_KEY]")
    .replace(/((?:access|refresh|id)_token|api[_-]?key|client_secret)(["'=:\\s]+)[^\\s,;]+/gi, "$1$2[REDACTED]");
  const safe = new Error(message);
  for (const key of ["status", "statusCode", "code"]) {
    if (error?.[key] !== undefined) safe[key] = error[key];
  }
  return safe;
}

export function isActivePersonalSignatureProfile(profile) {
  if (!profile) return false;
  const fields = profile.fields || profile;
  return (
    active(fields.status?.stringValue ?? fields.status) ||
    active(fields.registrationStatus?.stringValue ?? fields.registrationStatus) ||
    (fields.active?.booleanValue ?? fields.active) === true ||
    (fields.accountActivated?.booleanValue ?? fields.accountActivated) === true
  ) && (fields.accountActivated?.booleanValue ?? fields.accountActivated) !== false;
}

export async function resolveActivatedIdentity({
  env,
  claims,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getInstitutionalProfileForUser,
  getFirestoreDocumentsByEmail,
  sleep = defaultSleep,
  random = Math.random
}) {
  const uid = String(claims?.user_id || claims?.uid || "").trim();
  if (!uid) throw Object.assign(new Error("Authenticated user UID is required."), { status: 401, code: "TOKEN_INVALID" });
  const adminToken = await getFirestoreAdminAccessToken(env);
  const loadProfiles = async () => {
    const [adminRecord, institutional] = await Promise.all([
      getFirestoreDocument(env, "adminProfiles/" + uid, adminToken),
      getInstitutionalProfileForUser(env, claims, adminToken)
    ]);
    let personalProfile = await getFirestoreDocument(env, "signatureProfiles/" + uid, adminToken);
    if (!personalProfile && claims?.email) {
      const matches = await getFirestoreDocumentsByEmail(env, "signatureProfiles", claims.email, adminToken);
      personalProfile = matches[0] || null;
    }
    return {adminRecord, institutional, personalProfile};
  };
  const loadProfilesWithCapacityRetry = async () => {
    let totalWaitMs = 0;
    for (let attempt = 1; attempt <= IDENTITY_PROFILE_RETRY_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await loadProfiles();
      } catch (error) {
        if (isHardFirestoreQuotaFailure(error)) throw redactedIdentityError(error);
        if (!isFirestoreCapacityFailure(error) || attempt >= IDENTITY_PROFILE_RETRY_MAX_ATTEMPTS) {
          throw isFirestoreCapacityFailure(error) ? redactedIdentityError(error) : error;
        }
        const exponentialDelay = Math.min(
          IDENTITY_PROFILE_RETRY_MAX_DELAY_MS,
          IDENTITY_PROFILE_RETRY_BASE_DELAY_MS * (2 ** (attempt - 1))
        );
        const jitterFactor = 0.5 + Math.max(0, Math.min(1, Number(random()) || 0));
        const remainingWaitMs = IDENTITY_PROFILE_RETRY_MAX_TOTAL_WAIT_MS - totalWaitMs;
        if (remainingWaitMs <= 0) throw redactedIdentityError(error);
        const delay = Math.min(remainingWaitMs, IDENTITY_PROFILE_RETRY_MAX_DELAY_MS, Math.round(exponentialDelay * jitterFactor));
        if (delay <= 0) throw redactedIdentityError(error);
        totalWaitMs += delay;
        await sleep(delay);
      }
    }
  };
  const cacheKey = identityProfileCacheKey(env, uid, claims?.email);
  let profiles;
  if (!cacheKey) {
    profiles = await loadProfilesWithCapacityRetry();
  } else {
    const now = Date.now();
    const cached = identityProfileCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      profiles = cached.value || await cached.promise;
    } else {
      if (cached) identityProfileCache.delete(cacheKey);
      const promise = loadProfilesWithCapacityRetry();
      if (identityProfileCache.size >= IDENTITY_PROFILE_CACHE_MAX_ENTRIES) {
        const oldestKey = identityProfileCache.keys().next().value;
        if (oldestKey) identityProfileCache.delete(oldestKey);
      }
      identityProfileCache.set(cacheKey, {promise, expiresAt: now + IDENTITY_PROFILE_CACHE_TTL_MS});
      try {
        profiles = await promise;
        // Cache only an existing profile record; never cache a missing identity.
        if (profiles.adminRecord || profiles.institutional?.memberRecord || profiles.institutional?.employeeRecord || profiles.personalProfile) {
          identityProfileCache.set(cacheKey, {value: profiles, expiresAt: Date.now() + IDENTITY_PROFILE_CACHE_TTL_MS});
        } else {
          identityProfileCache.delete(cacheKey);
        }
      } catch (error) {
        identityProfileCache.delete(cacheKey);
        throw error;
      }
    }
  }
  const {adminRecord, institutional, personalProfile} = profiles;
  const adminActive = adminRecord?.fields?.active?.booleanValue === true;
  const member = institutional?.memberRecord || null;
  const employee = institutional?.employeeRecord || null;
  const memberActivated = Boolean(member && (
    [member.fields?.registrationStatus?.stringValue, member.fields?.status?.stringValue]
      .some(value => ["active", "activated"].includes(String(value || "").trim().toLowerCase())) ||
    member.fields?.accountActivated?.booleanValue === true
  ));
  const employeeActive = Boolean(employee && (
    [employee.fields?.registrationStatus?.stringValue, employee.fields?.status?.stringValue, employee.fields?.employmentStatus?.stringValue]
      .some(value => ["active", "activated"].includes(String(value || "").trim().toLowerCase()))
  ) && employee.fields?.accountActivated?.booleanValue !== false);
  const personalActive = isActivePersonalSignatureProfile(personalProfile);
  return {
    uid, adminRecord, memberRecord: member, employeeRecord: employee, personalProfile,
    adminActive, memberActivated, employeeActive, personalActive,
    activated: adminActive || memberActivated || employeeActive || personalActive
  };
}
