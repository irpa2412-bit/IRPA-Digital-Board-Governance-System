import test from "node:test";
import assert from "node:assert/strict";
import { resolveAdministratorProfile, selectAdministratorProfile } from "../src/firebase/adminIdentityResolution.js";

test("prefers the direct active Administrator profile without calling the Gateway", async () => {
  const direct = { uid: "admin-uid", active: true, source: "client" };
  let gatewayCalls = 0;
  const result = await resolveAdministratorProfile("admin-uid", async () => direct, async () => {
    gatewayCalls++;
    return { uid: "admin-uid", administrator: { active: true, source: "gateway" } };
  });
  assert.equal(result, direct);
  assert.equal(gatewayCalls, 0);
});

test("uses the Gateway-verified active Administrator profile when the direct profile is missing", async () => {
  const gatewayProfile = { uid: "admin-uid", active: true, source: "gateway" };
  let gatewayCalls = 0;
  const result = await resolveAdministratorProfile("admin-uid", async () => null, async () => {
    gatewayCalls++;
    return { uid: "admin-uid", administrator: gatewayProfile };
  });
  assert.equal(result, gatewayProfile);
  assert.equal(gatewayCalls, 1);
});

test("uses the Gateway-verified active Administrator profile after direct lookup failure", async () => {
  const gatewayProfile = { uid: "admin-uid", active: true, source: "gateway" };
  let gatewayCalls = 0;
  const result = await resolveAdministratorProfile("admin-uid", async () => {
    throw new Error("Firestore RESOURCE_EXHAUSTED");
  }, async () => {
    gatewayCalls++;
    return { uid: "admin-uid", administrator: gatewayProfile };
  });
  assert.equal(result, gatewayProfile);
  assert.equal(gatewayCalls, 1);
});

test("rejects Gateway profiles for a different UID or inactive Administrator", async () => {
  const wrongUid = await resolveAdministratorProfile("admin-uid", async () => null,
    async () => ({ uid: "different-uid", administrator: { active: true } }));
  const inactive = await resolveAdministratorProfile("admin-uid", async () => ({ active: false }),
    async () => ({ uid: "admin-uid", administrator: { active: false } }));
  assert.equal(wrongUid, null);
  assert.equal(inactive, null);
});

test("does not grant Administrator access when both direct and Gateway profiles are missing", async () => {
  const result = await resolveAdministratorProfile("employee-uid", async () => null,
    async () => ({ uid: "employee-uid", administrator: null }));
  assert.equal(result, null);
});

test("profile selector does not grant Administrator access from inactive or missing profiles", () => {
  assert.equal(selectAdministratorProfile(null, null), null);
  assert.equal(selectAdministratorProfile({ active: false }, { active: false }), null);
});
