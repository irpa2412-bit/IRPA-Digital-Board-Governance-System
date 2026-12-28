import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function normalize(value){return String(value||"").replace(/\\s+/g," ").trim()}
function countOccurrences(source,needle){let count=0,index=0;while((index=source.indexOf(needle,index))!==-1){count++;index+=needle.length}return count}
test("dispatcher preserves existing routes and registers Finance/Procurement and employee payment Worker routes", () => {
  const baseline = JSON.parse(readFileSync(new URL("./fixtures/dispatcher-route-table-baseline.json", import.meta.url), "utf8")).map(line=>line.trim());
  const current = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const added = [
    'if(pathname === "/api/finance/approval" || pathname === "/api/procurement/po/approval" || pathname === "/api/procurement/po/initiate" || pathname === "/api/procurement/po/approvers" || pathname === "/api/procurement/po/tasks" || pathname === "/api/finance/approval/tasks") { const response = await financialApprovalRouter(request,env,pathname); if(response) return response; }',
    'if(pathname.startsWith("/api/staff-form-workflow")) { const response = await staffFormWorkflowRouter(request,env,pathname); if(response) return response; }',
    'if (pathname.startsWith("/api/requests-authorisation/")) {'
  ];
  const currentNormalized = normalize(current);
  const addedNormalized = added.map(normalize);
  const baselineNormalized = baseline.map(normalize);
  for (const route of addedNormalized) assert.equal(countOccurrences(currentNormalized, route), 1);
  for (const route of baselineNormalized.filter(line => !addedNormalized.includes(line))) assert.ok(currentNormalized.includes(route), "Existing dispatcher route was removed: "+route);
});
