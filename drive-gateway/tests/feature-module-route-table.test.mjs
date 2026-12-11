import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

function routeLines(source) {
  return source.split("\n").filter(line =>
    /pathname\s*(?:===|\.startsWith\()/.test(line) &&
    !line.includes("/api/word-signing") &&
    !line.includes("/api/electronic-stamp")
  );
}

test("dispatcher adds no changes to existing route-table declarations", () => {
  const before = execFileSync("git", ["show", "HEAD^:drive-gateway/src/index.js"], { encoding: "utf8" });
  const after = execFileSync("git", ["show", "HEAD:drive-gateway/src/index.js"], { encoding: "utf8" });
  assert.deepEqual(routeLines(after), routeLines(before));
});
