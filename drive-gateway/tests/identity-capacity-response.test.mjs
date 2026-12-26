import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Firestore identity quota exhaustion returns a distinct temporary-capacity response",async()=>{
 const source=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
 assert.match(source,/error\?\.code === "PROFILE_LOOKUP_CAPACITY"/);
 assert.match(source,/Service temporarily at capacity, retry after the daily reset/);
 assert.match(source,/PROFILE_LOOKUP_CAPACITY[^\n]+},503,corsHeaders\(request\)/);
});
