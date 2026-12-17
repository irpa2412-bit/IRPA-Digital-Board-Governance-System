import test from "node:test";
import assert from "node:assert/strict";
import { selectAdministratorProfile } from "../src/firebase/adminIdentityResolution.js";

test("prefers the direct active Administrator profile", () => {
  const direct = { uid: "admin-uid", active: true, source: "client" };
  const gateway = { uid: "admin-uid", active: true, source: "gateway" };
  assert.equal(selectAdministratorProfile(direct, gateway), direct);
});

test("uses the Gateway-verified active Administrator profile when the client lookup is unavailable", () => {
  const gateway = { uid: "admin-uid", active: true, source: "gateway" };
  assert.equal(selectAdministratorProfile(null, gateway), gateway);
  assert.equal(selectAdministratorProfile({ active: false }, gateway), gateway);
});

test("does not grant Administrator access from an inactive or missing profile", () => {
  assert.equal(selectAdministratorProfile(null, null), null);
  assert.equal(selectAdministratorProfile({ active: false }, { active: false }), null);
});
