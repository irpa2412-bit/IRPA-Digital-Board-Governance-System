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

test("server search derives UID from verified auth and validates the selected active authority", () => {
  assert.match(server, /request\.auth\?\.uid/);
  assert.match(server, /resolveActiveAuthorities\(store, uid\)/);
  assert.match(server, /authorityId === authorityId/);
  assert.match(server, /principalUid !== uid/);
  assert.match(server, /approvedForSearch !== true/);
  assert.match(server, /searchTokens/);
});

test("search response contains safe grouped projections and bounded pagination, not source IDs", () => {
  assert.match(server, /const PAGE_SIZE = 25/);
  assert.match(server, /groups, results, nextCursor, hasMore/);
  assert.doesNotMatch(server, /sourceRecordId\s*:/);
  assert.doesNotMatch(server, /sourceCollection\s*:/);
});
