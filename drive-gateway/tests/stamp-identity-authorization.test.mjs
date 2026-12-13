import test from "node:test";
import assert from "node:assert/strict";
import { assertActiveVerifiedFirebaseIdentity } from "../src/stampIdentityAuthorization.mjs";

const user = { uid: "verified-ed-uid", emailVerified: true };

test("active, verified Firebase identity is accepted", async () => {
  const result = await assertActiveVerifiedFirebaseIdentity(user, async uid => ({
    uid, disabled: false, emailVerified: true
  }));
  assert.deepEqual(result, { emailVerified: true, disabled: false });
});

test("unverified ID-token identity is denied before account lookup", async () => {
  let lookedUp = false;
  await assert.rejects(
    assertActiveVerifiedFirebaseIdentity({ ...user, emailVerified: false }, async () => {
      lookedUp = true;
      return { uid: user.uid, disabled: false, emailVerified: true };
    }),
    error => error.status === 403 && error.code === "STAMP_EMAIL_UNVERIFIED"
  );
  assert.equal(lookedUp, false);
});

test("disabled Firebase Auth account is denied", async () => {
  await assert.rejects(
    assertActiveVerifiedFirebaseIdentity(user, async uid => ({
      uid, disabled: true, emailVerified: true
    })),
    error => error.status === 403 && error.code === "STAMP_AUTH_ACCOUNT_DISABLED"
  );
});

test("missing or unverified Firebase Auth account is denied", async () => {
  await assert.rejects(
    assertActiveVerifiedFirebaseIdentity(user, async () => null),
    error => error.status === 403 && error.code === "STAMP_AUTH_ACCOUNT_MISSING"
  );
  await assert.rejects(
    assertActiveVerifiedFirebaseIdentity(user, async uid => ({
      uid, disabled: false, emailVerified: false
    })),
    error => error.status === 403 && error.code === "STAMP_EMAIL_UNVERIFIED"
  );
});

test("Firebase Auth lookup failure fails closed with a service error", async () => {
  await assert.rejects(
    assertActiveVerifiedFirebaseIdentity(user, async () => { throw new Error("network unavailable"); }),
    error => error.status === 503 && error.code === "STAMP_AUTH_STATUS_UNAVAILABLE"
  );
});

test("missing Firebase UID is rejected as unauthenticated", async () => {
  await assert.rejects(
    assertActiveVerifiedFirebaseIdentity({ emailVerified: true }, async () => null),
    error => error.status === 401 && error.code === "STAMP_AUTH_REQUIRED"
  );
});
