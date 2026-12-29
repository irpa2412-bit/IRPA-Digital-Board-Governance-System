import test from "node:test";
import assert from "node:assert/strict";
import { requireRecoveryAdministrator } from "../src/recoveryAdminAuthorization.mjs";

const NOW = 1_800_000_000_000;
const PRIMARY_EMAIL = "irpa2412@gmail.com";

function harness({ claims, authError, profile, profileError, profileDelay } = {}) {
  const calls = [];
  return {
    calls,
    authenticateFirebaseRequest: async () => {
      if (authError) throw authError;
      return claims;
    },
    getFirestoreDocument: async (...args) => {
      calls.push(args);
      if (profileDelay) await new Promise(resolve => setTimeout(resolve, profileDelay));
      if (profileError) throw profileError;
      return profile;
    }
  };
}

function activeAdministrator() {
  return { fields: { active: { booleanValue: true }, role: { stringValue: "Administrator" } } };
}

function validClaims(overrides = {}) {
  return {
    user_id: "uid-admin",
    email: "admin@example.org",
    token: "verified-firebase-token",
    exp: Math.floor(NOW / 1000) + 300,
    ...overrides
  };
}

async function authorize(fixture, options = {}) {
  return requireRecoveryAdministrator({
    request: new Request("https://gateway.test/admin"),
    env: { FIREBASE_PROJECT_ID: "test-project" },
    authenticateFirebaseRequest: fixture.authenticateFirebaseRequest,
    getFirestoreDocument: fixture.getFirestoreDocument,
    now: () => NOW,
    ...options
  });
}

test("accepts an active Administrator profile for a valid unexpired session", async () => {
  const fixture = harness({ claims: validClaims(), profile: activeAdministrator() });
  const claims = await authorize(fixture);
  assert.equal(claims.user_id, "uid-admin");
  assert.deepEqual(fixture.calls, [[
    { FIREBASE_PROJECT_ID: "test-project" },
    "adminProfiles/uid-admin",
    "verified-firebase-token"
  ]]);
});

test("refuses an unauthenticated request", async () => {
  const fixture = harness({ authError: new Error("invalid token") });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED", status: 403 });
  assert.equal(fixture.calls.length, 0);
});

test("refuses an expired session before profile lookup", async () => {
  const fixture = harness({
    claims: validClaims({ exp: Math.floor(NOW / 1000) }),
    profile: activeAdministrator()
  });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED" });
  assert.equal(fixture.calls.length, 0);
});

test("refuses an ordinary member profile", async () => {
  const fixture = harness({
    claims: validClaims(),
    profile: { fields: { active: { booleanValue: true }, role: { stringValue: "Member" } } }
  });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED" });
});

test("refuses an active profile with a different role", async () => {
  const fixture = harness({
    claims: validClaims(),
    profile: { fields: { active: { booleanValue: true }, role: { stringValue: "Owner" } } }
  });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED" });
});

test("refuses an inactive Administrator profile", async () => {
  const fixture = harness({
    claims: validClaims(),
    profile: { fields: { active: { booleanValue: false }, role: { stringValue: "Administrator" } } }
  });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED" });
});

test("refuses when the caller has no adminProfiles document", async () => {
  const fixture = harness({ claims: validClaims(), profile: null });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED" });
});

test("fails closed with a generic refusal when profile lookup fails", async () => {
  const fixture = harness({ claims: validClaims(), profileError: new Error("Firestore internals") });
  await assert.rejects(authorize(fixture), error => {
    assert.equal(error.code, "RECOVERY_ADMIN_REQUIRED");
    assert.equal(error.message, "Administrator authorization is required.");
    assert.equal(error.message.includes("Firestore"), false);
    return true;
  });
});

test("fails closed with a generic refusal when profile lookup times out", async () => {
  const fixture = harness({ claims: validClaims(), profileDelay: 50 });
  await assert.rejects(authorize(fixture, { lookupTimeoutMs: 1 }), {
    code: "RECOVERY_ADMIN_REQUIRED",
    message: "Administrator authorization is required."
  });
});

test("primary administrator email without an active profile is refused", async () => {
  const fixture = harness({
    claims: validClaims({ email: PRIMARY_EMAIL }),
    profile: null
  });
  await assert.rejects(authorize(fixture), { code: "RECOVERY_ADMIN_REQUIRED" });
});
