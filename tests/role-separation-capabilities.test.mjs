import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {execFileSync} from "node:child_process";
const manifest=JSON.parse(fs.readFileSync("config/role-separation-capabilities.json","utf8"));
const app=fs.readFileSync("src/App.jsx","utf8");
const stamp=fs.readFileSync("drive-gateway/src/stampAudit.mjs","utf8");
const registry=fs.readFileSync("drive-gateway/src/authorityRegistry.mjs","utf8");
const gateway=fs.readFileSync("drive-gateway/src/index.js","utf8");
const adminProfiles=fs.readFileSync("src/pages/AdministrativeProfiles.jsx","utf8");
test("every declared ED/BS capability has a unique id, source and classification",()=>{
 const allowed=new Set(["ED-only","BS-only","both","unclear"]),ids=new Set();
 assert.ok(manifest.capabilities.length>0);
 for(const item of manifest.capabilities){assert.ok(item.id&&!ids.has(item.id));ids.add(item.id);assert.ok(allowed.has(item.authority),item.id);assert.ok(item.source,item.id);}
});
test("authority matrix generator produces a complete code-linked matrix",()=>{
 execFileSync(process.execPath,["scripts/generate-role-separation-matrix.mjs"],{stdio:"pipe"});
 const matrix=fs.readFileSync("docs/ROLE-SEPARATION-CODE-MATRIX.md","utf8");
 for(const item of manifest.capabilities)assert.ok(matrix.includes(`| ${item.id} | ${item.authority} | ${item.source} |`),item.id);
});
test("gate displays the exact distinct office descriptions",()=>{
 assert.ok(registry.includes("Day-to-day supervisor and accounting officer of IRPA"));
 assert.ok(registry.includes("Operational officer reporting to and receiving instructions from the Board"));
 assert.ok(app.includes("authority.description"));
 assert.ok(app.includes("aria-describedby={descriptionId}"));
});
test("stamp authorization classification is explicit and existing account resolver remains wired",()=>{
 assert.ok(stamp.includes("authorizeStampUser"));
 assert.ok(stamp.includes("ACCESS_AUTHORITY_CAPABILITY_REQUIRED"));
 assert.ok(gateway.includes("requireSessionCapability"));
 assert.ok(gateway.includes("accessAuthoritySessionId"));
 assert.ok(adminProfiles.includes("authorityHasCapability(selectedAuthority,\"institutional-stamp\")"));
 assert.ok(adminProfiles.includes('"x-irpa-access-session":accessSession'));
 assert.ok(manifest.capabilities.some(item=>item.id==="institutional-stamp-profile"&&item.authority==="ED-only"));
 assert.ok(manifest.capabilities.some(item=>item.id==="institutional-document-stamp"&&item.authority==="ED-only"));
});
test("matrix flags cross-office surfaces for owner decisions instead of silently narrowing access",()=>{
 const doc=fs.readFileSync("docs/ROLE-SEPARATION.md","utf8");
 assert.match(doc,/needs decision/);
 assert.match(doc,/No access has been removed or silently changed/);
 assert.match(doc,/No dedicated Gateway Board-instruction or Board-reporting action route was found/);
});
