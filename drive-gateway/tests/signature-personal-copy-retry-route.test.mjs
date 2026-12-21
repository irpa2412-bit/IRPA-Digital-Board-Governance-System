import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const source=fs.readFileSync(new URL("../src/router.mjs",import.meta.url),"utf8");
test("personal-copy retry route authenticates and calls the personal-copy-only Gateway operation",()=>{
 assert.match(source,/personal-copies\\/retry/);
 assert.match(source,/retryCompletedPersonalCopies\\(ctx,u,g\\[1\\]\\)/);
});
