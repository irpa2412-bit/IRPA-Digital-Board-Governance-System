import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("all IRPA Drive root lookups are constrained to My Drive root", async () => {
  const gateway = await read("../src/index.js");
  const start = gateway.indexOf("async function findOrCreateFolder");
  const end = gateway.indexOf("\nasync function driveFetch", start);
  assert.ok(start >= 0 && end > start, "shared Drive folder helper must exist");
  const helper = gateway.slice(start, end);

  assert.ok(
    helper.includes("parentId ? `'${parentId}' in parents` : \"'root' in parents\""),
    "root folders must be searched only among direct children of My Drive"
  );
  assert.ok(
    helper.includes("parentId ? { parents: [parentId] } : {}"),
    "child folders must retain their explicit parent"
  );
});

test("controlled-document, signed-document, personnel, profile and institutional archives share the bounded root", async () => {
  const gateway = await read("../src/index.js");
  const requiredArchiveEntrypoints = [
    "async function uploadControlledDocument",
    "async function ensureDocumentArchiveFolder",
    "async function ensureSignedDocumentArchive",
    "async function provisionAdministrativePersonnelArchive",
    "async function provisionCommunicationMediaArchive",
    "async function provisionResearchKnowledgeArchive",
    "async function ensureSignatureProfileFolder",
    "async function provisionMeetingCategoryArchive"
  ];

  for (const entrypoint of requiredArchiveEntrypoints) {
    assert.ok(gateway.includes(entrypoint), `expected archive entrypoint: ${entrypoint}`);
  }

  assert.ok(gateway.includes('"Document Archives"'));
  assert.ok(gateway.includes('"Signed Documents Archive"'));
  assert.ok(gateway.includes('"HR Google Drive Archive"'));
  assert.ok(gateway.includes('"Signature Profiles"'));
  assert.ok(gateway.includes('"Communication and Media Archive"'));
  assert.ok(gateway.includes('"Research and Knowledge Archive"'));
  assert.ok(gateway.includes('"Meeting Archives"'));
  assert.ok(
    gateway.includes("const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env))"),
    "institutional archive entrypoints must resolve the IRPA root through the shared bounded helper"
  );
});

test("document lifecycle and shared-document archives use the same bounded folder helper", async () => {
  const lifecycle = await read("../src/documentLifecycle.mjs");
  const shared = await read("../src/sharedDocumentPathway.mjs");
  const accountBackup = await read("../src/accountBackup.mjs");
  const gisUnit = await read("../src/gisUnit.mjs");

  assert.ok(lifecycle.includes('deps.findOrCreateFolder(env,accessToken,"Document Lifecycle",null'));
  assert.ok(shared.includes('deps.findOrCreateFolder(env,driveToken,"IRPA Governance System",null'));
  assert.ok(accountBackup.includes("and 'root' in parents"), "account backup archive discovery must be root-scoped");
  assert.ok(gisUnit.includes('" and \'root\' in parents"'), "GIS archive root discovery must be root-scoped");
});
