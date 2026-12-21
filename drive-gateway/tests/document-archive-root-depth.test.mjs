import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Drive root folder lookup is constrained to direct children of My Drive", async () => {
  const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = source.indexOf("async function findOrCreateFolder");
  const end = source.indexOf("\nasync function driveFetch", start);
  assert.ok(start >= 0 && end > start, "findOrCreateFolder implementation must exist");
  const implementation = source.slice(start, end);
  assert.match(
    implementation,
    /parentId\s*\?\s*`'4{parentId}' in parents`\s*:\s*"'root' in parents"/,
    "root lookup must not search arbitrary nested folders"
  );
});

test("nested archive folder lookup remains scoped to its explicit parent", async () => {
  const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const start = source.indexOf("async function findOrCreateFolder");
  const end = source.indexOf("\nasync function driveFetch", start);
  const implementation = source.slice(start, end);
  assert.match(implementation, /parentId\s*\?\s*`'4{parentId}' in parents`/);
});
