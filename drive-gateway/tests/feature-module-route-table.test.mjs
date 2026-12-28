import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function normalize(value){return String(value||"").replace(/\\s+/g," ").trim()}
function routeLines(source){
  const blocks=source.match(/if\\s*\\(\\s*pathname[\\s\\S]*?\\)\\s*\\{[\\s\\S]*?\\}/g)||[];
  return blocks.map(normalize).filter(line=>
    !line.includes("/api/word-signing")&&
    !line.includes("/api/electronic-stamp")&&
    !line.includes("/api/auth/access-authority-session")
  );
}
test("dispatcher preserves existing routes and registers Finance/Procurement and employee payment Worker routes", () => {
  const baseline = JSON.parse(readFileSync(new URL("./fixtures/dispatcher-route-table-baseline.json", import.meta.url), "utf8")).map(line=>line.trim());
  const current = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const added = [
    'if(pathname === "/api/finance/approval" || pathname === "/api/procurement/po/approval" || pathname === "/api/procurement/po/initiate" || pathname === "/api/procurement/po/approvers" || pathname === "/api/procurement/po/tasks" || pathname === "/api/finance/approval/tasks") { const response = await financialApprovalRouter(request,env,pathname); if(response) return response; }',
    'if(pathname.startsWith("/api/staff-form-workflow")) { const response = await staffFormWorkflowRouter(request,env,pathname); if(response) return response; }',
    'if (pathname.startsWith("/api/requests-authorisation/")) {'
  ];
  const currentRoutes = routeLines(current);
  const addedNormalized = added.map(normalize);
  const baselineNormalized = baseline.map(normalize);
  for (const route of addedNormalized) assert.equal(currentRoutes.filter(line => line === route).length, 1);
  assert.deepEqual(currentRoutes.filter(line => !addedNormalized.includes(line)), baselineNormalized.filter(line => !addedNormalized.includes(line)));
});
