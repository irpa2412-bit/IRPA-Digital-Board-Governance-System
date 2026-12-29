/**
 * Canonical UID identity contract for system-wide IRPA identity flow.
 *
 * Firebase Authentication UID is the person/account join key. It is not a
 * role, appointment, delegation, portal permission or authority grant.
 * Callers must supply a principal produced by trusted Firebase token
 * verification; names, email addresses and document IDs are not substitutes.
 */
const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code) => {
  throw Object.assign(new Error(message), { code });
};

export const UID_IDENTITY_CONTRACT_VERSION = "IRPA-UID-IDENTITY-V1";
export const UID_IDENTITY_PROVIDER = "FIREBASE_AUTH";

export function createVerifiedUidPrincipal(verifiedAuthContext = {}) {
  const uid = clean(verifiedAuthContext.uid);
  if (verifiedAuthContext.verified !== true ||
      verifiedAuthContext.provider !== UID_IDENTITY_PROVIDER ||
      !uid) {
    fail("A UID from verified Firebase Authentication is required.", "UNVERIFIED_AUTH_UID");
  }
  return Object.freeze({
    contractVersion: UID_IDENTITY_CONTRACT_VERSION,
    uid,
    identityProvider: UID_IDENTITY_PROVIDER,
    authenticated: true
  });
}

export function createInstitutionalUidLink({
  verifierPrincipal,
  expectedUid,
  tenantId,
  recordType,
  recordRef,
  personRef,
  record
} = {}) {
  if (!verifierPrincipal || verifierPrincipal.contractVersion !== UID_IDENTITY_CONTRACT_VERSION ||
      verifierPrincipal.authenticated !== true || verifierPrincipal.identityProvider !== UID_IDENTITY_PROVIDER ||
      !clean(verifierPrincipal.uid)) {
    fail("Institutional identity links require a verified Firebase UID principal.", "UNVERIFIED_AUTH_UID");
  }
  const targetUid = clean(expectedUid);
  const scope = clean(tenantId);
  const type = clean(recordType);
  const ref = clean(recordRef);
  const person = clean(personRef);
  if (!targetUid || !scope || !type || !ref || !person || !record || typeof record !== "object") {
    fail("Tenant, record type, record reference, person reference and source record are required.", "INCOMPLETE_UID_LINK");
  }

  // Deliberately do not fall back to email, name, registration number or doc ID.
  const recordedUid = clean(record.uid || record.firebaseAuthUid || record.authUid);
  if (!recordedUid || recordedUid !== targetUid) {
    fail("Institutional record does not explicitly match the authenticated Firebase UID.", "UID_RECORD_MISMATCH");
  }
  const recordTenant = clean(record.tenantId || record.institutionalTenantId);
  if (recordTenant && recordTenant !== scope) {
    fail("Institutional identity record belongs to a different tenant.", "UID_TENANT_MISMATCH");
  }

  const status = clean(record.status || record.employmentStatus || record.registrationStatus).toUpperCase();
  return Object.freeze({
    contractVersion: UID_IDENTITY_CONTRACT_VERSION,
    uid: targetUid,
    verifiedByUid: verifierPrincipal.uid,
    identityProvider: UID_IDENTITY_PROVIDER,
    tenantId: scope,
    personRef: person,
    recordType: type,
    recordRef: ref,
    recordStatus: status || "UNSPECIFIED",
    identityVerified: true,
    permissionsActivated: false,
    grantedClaims: Object.freeze([])
  });
}

export function assertSameUid(expectedUid, actualUid) {
  const expected = clean(expectedUid);
  const actual = clean(actualUid);
  if (!expected || !actual || expected !== actual) {
    fail("Authenticated UID does not match the requested identity.", "UID_MISMATCH");
  }
  return expected;
}
