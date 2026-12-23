import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("archive root lookup selects direct children of My Drive only", async () => {
  const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = source.indexOf("async function findOrCreateFolder");
  const end = source.indexOf("\nasync function driveFetch", start);
  assert.ok(start >= 0 && end > start, "findOrCreateFolder implementation must exist");
  const implementation = source.slice(start, end);
  assert.ok(
    implementation.includes("parentId ? `'${parentId}' in parents` : \"'root' in parents\""),
    "a root lookup without parentId must query only direct children of My Drive"
  );
});
