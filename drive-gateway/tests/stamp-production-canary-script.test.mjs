import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("production stamp canary runner has valid Node.js syntax",()=>{
  const script=fileURLToPath(new URL("../scripts/stamp-production-canary.cjs",import.meta.url));
  const result=spawnSync(process.execPath,["--check",script],{encoding:"utf8"});
  assert.equal(result.status,0,result.stderr||result.stdout||"Canary runner syntax check failed.");
});
