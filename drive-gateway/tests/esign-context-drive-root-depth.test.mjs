import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MAX_DRIVE_FOLDER_DEPTH,
  buildDriveFolderQuery,
  assertDriveFolderPathDepth
} from "../src/esignContext.mjs";

test("signature archive root lookup is constrained to direct children of My Drive", () => {
  const query = buildDriveFolderQuery("IRPA Governance System");
  assert.ok(query.includes("'root' in parents"));
  assert.ok(query.includes("mimeType='application/vnd.google-apps.folder'"));
  assert.ok(query.includes("trashed=false"));
  assert.ok(!query.includes("undefined"));
});

test("signature archive child lookup is constrained to its explicit parent ID", () => {
  const query = buildDriveFolderQuery("Completed Signed Documents", "profile-folder-id");
  assert.ok(query.includes("'profile-folder-id' in parents"));
  assert.ok(!query.includes("'root' in parents"));
});

test("signature archive path depth counts the archive root as level one", () => {
  assert.equal(assertDriveFolderPathDepth("", 1), 1);
  assert.equal(assertDriveFolderPathDepth("Signature Profile", 2), 2);
  assert.equal(assertDriveFolderPathDepth("Signature Profile/Completed Signed Documents", 3), 3);
});

test("signature archive depth guard rejects paths above the configured maximum", () => {
  assert.throws(
    () => assertDriveFolderPathDepth("a/b", 2),
    error => error.code === "DRIVE_FOLDER_DEPTH_LIMIT" && error.depth === 3
  );
  assert.throws(
    () => assertDriveFolderPathDepth("a", 101),
    error => error.code === "DRIVE_FOLDER_DEPTH_CONFIGURATION_INVALID"
  );
  assert.equal(DEFAULT_MAX_DRIVE_FOLDER_DEPTH, 100);
});
