import { HttpError } from "./util.mjs";

/**
 * Require both the verified Firebase ID-token claim and a current Admin SDK
 * account lookup. The callback must return the Auth record for this UID.
 */
export async function assertActiveVerifiedFirebaseIdentity(user, getAuthUserByUid) {
  const uid = String(user?.uid || "").trim();
  if (!uid) {
    const error = new HttpError(401, "Authenticated user identity is required.");
    error.code = "STAMP_AUTH_REQUIRED";
    throw error;
  }
  if (user?.emailVerified !== true) {
    const error = new HttpError(403, "A verified Firebase identity is required for document stamps.");
    error.code = "STAMP_EMAIL_UNVERIFIED";
    throw error;
  }
  if (typeof getAuthUserByUid !== "function") {
    const error = new HttpError(503, "Firebase account status could not be verified.");
    error.code = "STAMP_AUTH_STATUS_UNAVAILABLE";
    throw error;
  }
  let account;
  try {
    account = await getAuthUserByUid(uid);
  } catch {
    const error = new HttpError(503, "Firebase account status could not be verified.");
    error.code = "STAMP_AUTH_STATUS_UNAVAILABLE";
    throw error;
  }
  const accountUid = String(account?.uid || account?.localId || "").trim();
  if (!account || accountUid !== uid) {
    const error = new HttpError(403, "The Firebase account is not eligible to manage document stamps.");
    error.code = "STAMP_AUTH_ACCOUNT_MISSING";
    throw error;
  }
  if (account.disabled === true) {
    const error = new HttpError(403, "Disabled Firebase accounts cannot manage document stamps.");
    error.code = "STAMP_AUTH_ACCOUNT_DISABLED";
    throw error;
  }
  if (account.emailVerified !== true) {
    const error = new HttpError(403, "A verified Firebase identity is required for document stamps.");
    error.code = "STAMP_EMAIL_UNVERIFIED";
    throw error;
  }
  return { emailVerified: true, disabled: false };
}
