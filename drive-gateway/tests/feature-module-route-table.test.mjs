import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function routeLines(source) {
  return source.split("\n").filter(line =>
    /pathname\s*(?:===|\.startsWith\()/.test(line) &&
    !line.includes("/api/word-signing") &&
    !line.includes("/api/electronic-stamp") &&
    !line.includes("/api/session/access-authority")
  );
}

test("dispatcher adds no changes to existing route-table declarations", () => {
  const baseline = JSON.parse(readFileSync(new URL("./fixtures/dispatcher-route-table-baseline.json", import.meta.url), "utf8"));
  const current = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.ok(current.split("\\n").includes('    if (url.pathname === "/api/session/access-authority") return await registerAccessAuthoritySession(request, env);'));
  assert.deepEqual(routeLines(current), baseline);
});
