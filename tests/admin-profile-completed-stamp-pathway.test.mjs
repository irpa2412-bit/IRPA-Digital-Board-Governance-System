import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const admin=fs.readFileSync(new URL("../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
const selector=fs.readFileSync(new URL("../src/pages/adminProfile/CompletedDocumentStampingPanel.jsx",import.meta.url),"utf8");
const workspace=fs.readFileSync(new URL("../src/pages/adminProfile/ElectronicStampWorkspace.jsx",import.meta.url),"utf8");

test("Administrative Profile exposes completed-document stamp pathway only in the selected Executive Director session",()=>{
  assert.match(admin,/CompletedDocumentStampingPanel/);
  assert.match(admin,/isExecutive&&stampSessionVerified&&<CompletedDocumentStampingPanel/);
  assert.match(admin,/stampImageUrl=\{stampPreview\}/);
  assert.match(admin,/stampEnabled=\{stampExists&&stampEnabled\}/);
  assert.match(admin,/selectedAuthority/);
});

test("completed-document selector rechecks ED authority and calls the protected Gateway list route",()=>{
  assert.match(selector,/getAccessAuthoritySession/);
  assert.match(selector,/session\?\.authorityRole!=="Executive Director"/);
  assert.match(selector,/x-irpa-access-session/);
  assert.match(selector,/\/api\/electronic-stamp\/completed\?limit=/);
  assert.match(selector,/completed signed documents/i);
  assert.match(selector,/ElectronicStampWorkspace/);
});

test("stamp workspace opens the verified original and permits visual placement before persistence",()=>{
  assert.match(workspace,/request\("original",\s*\{\s*pdf:\s*true\s*\}\)/);
  assert.match(workspace,/pdfjsLib\.getDocument/);
  assert.match(workspace,/onPointerDown/);
  assert.match(workspace,/onPointerMove=\{dragStamp\}/);
  assert.match(workspace,/Preview placement/);
  assert.match(workspace,/Apply electronic stamp/);
  assert.match(workspace,/The signed original will remain preserved/);
});

test("stamp placement preview is non-persistent and stamped versions retain restore-original workflow",()=>{
  assert.match(workspace,/Preview generated\. No document version, My Documents record or audit event has been written/);
  assert.match(workspace,/request\("apply"/);
  assert.match(workspace,/request\("remove"/);
  assert.match(workspace,/Restore original \/ remove stamp/);
  assert.match(workspace,/stampImageUrl/);
});
