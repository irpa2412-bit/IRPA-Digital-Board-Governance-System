import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");

test("grant opportunity register uses cursor-paged one-time reads and manual refresh",async()=>{
 const source=await read("src/pages/GrantIntelligencePortal.jsx");
 assert.match(source,/orderBy\("createdAt","desc"\),limit\(50\)/);
 assert.match(source,/startAfter\(recordsCursor\)/);
 assert.match(source,/Refresh records/);
 assert.doesNotMatch(source,/onSnapshot\(collection\(db,"grantOpportunities"\)/);
});

test("grant opportunity notification feed uses a bounded one-time read",async()=>{
 const source=await read("src/components/GrantOpportunityNotifications.jsx");
 assert.match(source,/orderBy\("createdAt","desc"\),limit\(50\)/);
 assert.match(source,/Refresh funding updates/);
 assert.doesNotMatch(source,/onSnapshot/);
});
