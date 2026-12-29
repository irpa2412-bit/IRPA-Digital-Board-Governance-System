import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gate = await readFile(new URL("../src/FieldEntryDataGate.jsx", import.meta.url), "utf8");
const client = await readFile(new URL("../src/firebase/documentLifecycle.js", import.meta.url), "utf8");
const issueWorkspace = await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url), "utf8");
const documentWorkspace = await readFile(new URL("../src/pages/DocumentLifecycleModule.jsx", import.meta.url), "utf8");

test("Documents portal navigation does not open the environment gate before data entry", () => {
  assert.doesNotMatch(gate, /OPEN_ON_SELECTION/);
  assert.match(gate, /Selecting Documents only opens the issuance workspace/);
  assert.match(gate, /The gate opens only when the user attempts to enter data/);
  assert.match(gate, /if\(isVerified\(name\)\)return false/);
});

test("document issuance availability is discoverable before environment declaration", () => {
  assert.match(client, /getDocumentIssuanceModuleStatus\(\)[\s\S]*?fetch\(getGoogleDriveGatewayUrl\(\)\+"\/health"/);
  assert.match(client, /function getGatewayUrl\(\)[\s\S]*?throw new Error\("Choose Trial\/Test or Actual Institutional Records/);
  assert.match(issueWorkspace, /const \[environmentDeclared,setEnvironmentDeclared\]/);
  assert.match(issueWorkspace, /const canIssueDocuments=moduleEnabled&&availableEntries\.length>0/);
});

test("document records and inboxes load only after the environment declaration", () => {
  assert.match(documentWorkspace, /const refresh=\(\)=>\{if\(hasEnvironment\(\)\)load\(\)\}/);
  assert.match(documentWorkspace, /irpa:data-environment-changed/);
  assert.match(issueWorkspace, /if\(!moduleEnabled\|\|!environmentDeclared\|\|!requiresAuthorisation\)return/);
  assert.match(issueWorkspace, /if\(!moduleEnabled\|\|!environmentDeclared\)return/);
});
