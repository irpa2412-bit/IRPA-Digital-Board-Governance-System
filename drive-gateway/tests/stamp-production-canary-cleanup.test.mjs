import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { adminProfileCleanupPlan } = require("../scripts/stamp-canary-cleanup.cjs");

test("unknown initial admin profile state never deletes or overwrites production data", () => {
  assert.deepEqual(adminProfileCleanupPlan({ snapshotKnown: false, existed: false }), { action: "skip" });
});

test("a known pre-existing fixture profile is restored from its snapshot", () => {
  const before = { uid: "zz-stamp-release-canary", fixture: true, role: "Executive Director" };
  assert.deepEqual(adminProfileCleanupPlan({ snapshotKnown: true, existed: true, before }), { action: "restore", value: before });
});

test("a known absent fixture profile is deleted during cleanup", () => {
  assert.deepEqual(adminProfileCleanupPlan({ snapshotKnown: true, existed: false }), { action: "delete" });
});
