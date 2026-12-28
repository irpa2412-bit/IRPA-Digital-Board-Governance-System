import test from "node:test";
import assert from "node:assert/strict";
import {
  UID_IDENTITY_CONTRACT_VERSION,
  createVerifiedUidPrincipal,
  createInstitutionalUidLink,
  assertSameUid
} from "../src/integration/uidIdentityContract.mjs";

const auth = { verified: true, provider: "FIREBASE_AUTH", uid: "firebase-uid-001" };
const principal = createVerifiedUidPrincipal(auth);

test("verified Firebase UID becomes the canonical authenticated principal", () => {
  assert.equal(principal.contractVersion, UID_IDENTITY_CONTRACT_VERSION);
  assert.equal(principal.uid, "firebase-uid-001");
  assert.equal(principal.authenticated, true);
  assert.equal(principal.identityProvider, "FIREBASE_AUTH");
});

test("unverified, missing or non-Firebase identity cannot become a principal", () => {
  assert.throws(() => createVerifiedUidPrincipal({ uid: auth.uid }), e => e.code === "UNVERIFIED_AUTH_UID");
  assert.throws(() => createVerifiedUidPrincipal({ ...auth, verified: false }), e => e.code === "UNVERIFIED_AUTH_UID");
  assert.throws(() => createVerifiedUidPrincipal({ ...auth, provider: "EMAIL" }), e => e.code === "UNVERIFIED_AUTH_UID");
  assert.throws(() => createVerifiedUidPrincipal({ ...auth, uid: "" }), e => e.code === "UNVERIFIED_AUTH_UID");
});

test("Administrative Profiles identity link is keyed by exact UID and preserves tenant and provenance", () => {
  const link = createInstitutionalUidLink({
    verifierPrincipal: principal,
    expectedUid: auth.uid,
    tenantId: "irpa",
    recordType: "EMPLOYEE",
    recordRef: "employees/employee-001",
    personRef: "person/employee-001",
    record: { uid: auth.uid, tenantId: "irpa", status: "ACTIVE", email: "staff@example.org" }
  });
  assert.equal(link.uid, auth.uid);
  assert.equal(link.verifiedByUid, auth.uid);
  assert.equal(link.personRef, "person/employee-001");
  assert.equal(link.recordRef, "employees/employee-001");
  assert.equal(link.recordStatus, "ACTIVE");
  assert.equal(link.permissionsActivated, false);
  assert.deepEqual(link.grantedClaims, []);
});

test("email, name, registration number and document ID cannot substitute for UID", () => {
  const common = { verifierPrincipal: principal, expectedUid: auth.uid, tenantId: "irpa", recordType: "EMPLOYEE", recordRef: "employees/1", personRef: "person/1" };
  assert.throws(() => createInstitutionalUidLink({ ...common, record: { email: "staff@example.org", name: "Staff", registrationNumber: "IRPA-1" } }), e => e.code === "UID_RECORD_MISMATCH");
  assert.throws(() => createInstitutionalUidLink({ ...common, record: { id: auth.uid } }), e => e.code === "UID_RECORD_MISMATCH");
  assert.throws(() => createInstitutionalUidLink({ ...common, record: { uid: "another-uid" } }), e => e.code === "UID_RECORD_MISMATCH");
});

test("UID link rejects cross-tenant identity records", () => {
  assert.throws(() => createInstitutionalUidLink({
    verifierPrincipal: principal, expectedUid: auth.uid, tenantId: "irpa", recordType: "EMPLOYEE", recordRef: "employees/1", personRef: "person/1",
    record: { uid: auth.uid, tenantId: "other-tenant" }
  }), e => e.code === "UID_TENANT_MISMATCH");
});

test("UID equality is exact and never falls back to display identifiers", () => {
  assert.equal(assertSameUid("firebase-uid-001", auth.uid), auth.uid);
  assert.throws(() => assertSameUid("firebase-uid-001", "staff@example.org"), e => e.code === "UID_MISMATCH");
  assert.throws(() => assertSameUid("", auth.uid), e => e.code === "UID_MISMATCH");
});

test("a verified administrator can verify another person's UID link without impersonating that person", () => {
  const administrator = createVerifiedUidPrincipal({ verified: true, provider: "FIREBASE_AUTH", uid: "admin-uid" });
  const link = createInstitutionalUidLink({
    verifierPrincipal: administrator,
    expectedUid: "staff-uid",
    tenantId: "irpa",
    recordType: "EMPLOYEE",
    recordRef: "employees/e-2",
    personRef: "people/p-2",
    record: { uid: "staff-uid", tenantId: "irpa", status: "ACTIVE" }
  });
  assert.equal(link.uid, "staff-uid");
  assert.equal(link.verifiedByUid, "admin-uid");
});
