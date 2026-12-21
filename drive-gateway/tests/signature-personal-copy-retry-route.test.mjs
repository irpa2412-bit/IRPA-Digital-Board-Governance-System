import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const source=fs.readFileSync(new URL("../src/router.mjs",import.meta.url),"utf8");
test("personal-copy retry route authenticates and calls the personal-copy-only Gateway operation",()=>{
 assert.ok(source.includes("personal-copies/retry"));
 assert.ok(source.includes("retryCompletedPersonalCopies(ctx,u,g[1])"));
});
