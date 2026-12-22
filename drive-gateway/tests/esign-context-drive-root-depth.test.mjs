import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MAX_DRIVE_FOLDER_DEPTH,
  assertDriveFolderPathDepth,
  buildDriveFolderQuery,
  driveFolder
} from "../src/esignContext.mjs";

test("signature archive root lookup is constrained to direct children of My Drive", () => {
  const query = buildDriveFolderQuery("IRPA Governance System");
  assert.match(query, /'root' in parents/);
  assert.match(query, /mimeType='application\\/vnd\\.google-apps\\.folder'/);
  assert.match(query, /trashed=false/);
  assert.doesNotMatch(query, /\\bundefined\\b/);
});

test("signature archive child lookup is constrained to its explicit parent ID", () => {
  const query = buildDriveFolderQuery("Completed Signed Documents", "profile-folder-id");
  assert.match(query, /'profile-folder-id' in parents/);
  assert.doesNotMatch(query, /'root' in parents/);
});

test("Drive folder query escapes apostrophes in names and parent IDs", () => {
  const rootQuery = buildDriveFolderQuery("O'Brien");
  const childQuery = buildDriveFolderQuery("Signer Folder", "folder'123");
  assert.ok(rootQuery.includes("O\\\\'Brien"));
  assert.ok(childQuery.includes("folder\\\\'123"));
});

test("signature archive path depth counts the IRPA archive root as level one", () => {
  assert.equal(assertDriveFolderPathDepth("", 1), 1);
  assert.equal(assertDriveFolderPathDepth("Signature Profile", 2), 2);
  assert.equal(assertDriveFolderPathDepth("Signature Profile/Completed Signed Documents", 3), 3);
  assert.equal(DEFAULT_MAX_DRIVE_FOLDER_DEPTH, 100);
});

test("signature archive depth guard rejects paths and configuration above the 100-level cap", () => {
  assert.throws(
    () => assertDriveFolderPathDepth("a/b", 2),
    error => error.code === "DRIVE_FOLDER_DEPTH_LIMIT" && error.depth === 3 && error.maxDepth === 2
  );
  assert.throws(
    () => assertDriveFolderPathDepth("a", 101),
    error => error.code === "DRIVE_FOLDER_DEPTH_CONFIGURATION_INVALID"
  );
  assert.throws(
    () => assertDriveFolderPathDepth("a", 0),
    error => error.code === "DRIVE_FOLDER_DEPTH_CONFIGURATION_INVALID"
  );
});

test("Drive folder resolver queries the My Drive root and then explicit child parents", async () => {
  const calls = [];
  let folderNumber = 0;
  const driveFetch = async (_env, _token, path, options = {}) => {
    calls.push({ path, options });
    if (path.startsWith("/drive/v3/files?q=")) return { files: [] };
    if (path === "/drive/v3/files" && options.method === "POST") {
      const body = JSON.parse(options.body);
      return { id: "folder-" + (++folderNumber), ...body };
    }
    throw new Error("Unexpected Drive request: " + path);
  };

  const result = await driveFolder(
    { DRIVE_MAX_FOLDER_DEPTH: "100" },
    "fixture-token",
    "Signature Profile/Completed Signed Documents",
    driveFetch
  );

  assert.equal(result, "folder-3");
  const queries = calls.filter(call => call.path.startsWith("/drive/v3/files?q="))
    .map(call => new URL("https://drive.example" + call.path).searchParams.get("q"));
  assert.equal(queries.length, 3);
  assert.ok(queries[0].includes("'root' in parents"));
  assert.ok(queries[1].includes("'folder-1' in parents"));
  assert.ok(queries[2].includes("'folder-2' in parents"));
  assert.ok(!queries[1].includes("'root' in parents"));
  assert.ok(!queries[2].includes("'root' in parents"));
});

test("Drive folder resolver refuses excessive depth before making a Drive request", async () => {
  let calls = 0;
  const driveFetch = async () => { calls += 1; return { files: [] }; };
  await assert.rejects(
    driveFolder({}, "fixture-token", Array.from({ length: 100 }, (_, i) => "folder-" + i).join("/"), driveFetch),
    error => error.code === "DRIVE_FOLDER_DEPTH_LIMIT" && error.depth === 101
  );
  assert.equal(calls, 0);
});
