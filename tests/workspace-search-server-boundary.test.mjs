import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const adapter = readFileSync(new URL("../src/firebase/workspaceSearch.js", import.meta.url), "utf8");
const server = readFileSync(new URL("../functions/workspaceSearch.js", import.meta.url), "utf8");

test("browser search adapter calls only the authenticated server callable", () => {
  assert.match(adapter, /httpsCallable\(functions, "searchWorkspace"\)/);
  assert.match(adapter, /searchWorkspaceCallable\(/);
  assert.doesNotMatch(adapter, /getDocs\(|getDoc\(|collection\(|query\(/);
});

test("server derives principal from verified auth and uses UID-keyed active registers only", () => {
  assert.match(server, /request\.auth\?\.uid/);
  assert.match(server, /resolveActiveAuthorities\(store, uid\)/);
  assert.match(server, /doc\(uid\)/);
  assert.doesNotMatch(server, /where\("email"|firebaseAuthEmail/);
  assert.match(server, /inactiveStatuses/);
  assert.match(server, /statuses.length > 0/);
  assert.match(server, /safeInternalRoute/);
});

test("selected authority and signed cursor are bound to principal and query", () => {
  assert.match(server, /authorityId === authorityId/);
  assert.match(server, /principalUid !== uid/);
  assert.match(server, /approvedForSearch !== true/);
  assert.match(server, /queryHash/);
  assert.match(server, /timingSafeEqual/);
});

test("search responses contain only approved projection fields and safe internal routes", () => {
  assert.match(server, /safeInternalRoute/);
  assert.match(server, /const PAGE_SIZE = 25/);
  assert.match(server, /groups, results, nextCursor, hasMore/);
  assert.doesNotMatch(server, /sourceRecordId\s*:/);
  assert.doesNotMatch(server, /sourceCollection\s*:/);
});
