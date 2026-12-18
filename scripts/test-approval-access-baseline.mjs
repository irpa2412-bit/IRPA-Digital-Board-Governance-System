import fs from "node:fs";
import assert from "node:assert/strict";
const p=JSON.parse(fs.readFileSync("security/approval-access-baseline.json","utf8"));
const {roles,portals,actions}=p.dimensions;
assert.equal(p.cells.length,roles.length*portals.length*actions.length);
assert.equal(new Set(p.cells.map(x=>[x.role,x.portal,x.action].join("|"))).size,p.cells.length);
for(const c of p.cells){assert.ok(roles.includes(c.role)&&portals.includes(c.portal)&&actions.includes(c.action));assert.ok(["ALLOW","DENY","UNKNOWN"].includes(c.decision));if(c.decision==="UNKNOWN")assert.equal(c.protected,true);else assert.ok(c.evidence.length>0,"Derived cells require source evidence");}
const unknown=p.cells.filter(x=>x.decision==="UNKNOWN").length;
assert.equal(p.summary.cellCount,p.cells.length);
assert.equal(p.summary.unknownCount,unknown);
console.log(JSON.stringify({roles:roles.length,portals:portals.length,actions:actions.length,cells:p.cells.length,unknown,protectedUnknown:p.cells.filter(x=>x.decision==="UNKNOWN"&&x.protected).length}));
