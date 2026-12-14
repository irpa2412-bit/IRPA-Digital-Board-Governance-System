import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const manifestPath="config/role-separation-capabilities.json";
const manifest=JSON.parse(fs.readFileSync(manifestPath,"utf8"));
const allowed=new Set(["ED-only","BS-only","both","unclear"]);
assert.ok(Array.isArray(manifest.capabilities)&&manifest.capabilities.length>0,"Capability manifest must not be empty.");
const ids=new Set();
for(const item of manifest.capabilities){
  assert.ok(item.id&&!ids.has(item.id),"Every capability must have a unique id.");
  ids.add(item.id);
  assert.ok(allowed.has(item.authority),"Unclassified capability: "+item.id);
  assert.ok(item.source,"Capability source is required: "+item.id);
}
const files=["src/App.jsx","drive-gateway/src/index.js","drive-gateway/src/router.mjs","drive-gateway/src/stampRoutes.mjs","drive-gateway/src/stampProfileRoutes.mjs","drive-gateway/src/signing.mjs","drive-gateway/src/meetingServices.mjs","src/pages/MeetingRoom.jsx","src/pages/FinancePortfolio.jsx","firestore.rules"];
const source=files.map(file=>fs.readFileSync(file,"utf8")).join("\n");
const inventoryTokens=[
  ["institutional-stamp-profile","stamp-profile"],
  ["institutional-document-stamp","stamp"],
  ["meeting-chair-secretary-administrator","meetingSecretaryUid"],
  ["finance-executive-approval","FINANCE_APPROVAL_ROLES"],
  ["generic-signing-and-email-link","signing"]
];
for(const [id,token] of inventoryTokens){
  assert.ok(ids.has(id),"Capability missing classification: "+id);
  assert.ok(source.includes(token),"Capability source token disappeared; review and reclassify: "+id);
}
const knownCapabilityFiles=["src/App.jsx","drive-gateway/src/index.js","drive-gateway/src/router.mjs","drive-gateway/src/stampRoutes.mjs","drive-gateway/src/stampProfileRoutes.mjs","drive-gateway/src/signing.mjs","drive-gateway/src/meetingServices.mjs","src/pages/MeetingRoom.jsx","src/pages/FinancePortfolio.jsx","firestore.rules"];
for(const file of knownCapabilityFiles)assert.ok(fs.existsSync(file),"Capability source file missing: "+file);
const markdown=[
"# Generated ED / BS capability classification",
"",
"> Generated from `config/role-separation-capabilities.json` by `scripts/generate-role-separation-matrix.mjs`. Update the manifest and this generated table together when adding or changing a capability.",
"",
"| Capability | Classification | Source |",
"|---|---|---|",
...manifest.capabilities.map(item=>`| ${item.id} | ${item.authority} | ${item.source} |`),
""
].join("\n");
const target="docs/ROLE-SEPARATION-CODE-MATRIX.md";
fs.writeFileSync(target,markdown);
console.log("Generated "+target+" ("+manifest.capabilities.length+" classified capabilities).");
