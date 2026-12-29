import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script=fileURLToPath(new URL("../scripts/migrate-issued-document-storage.cjs",import.meta.url));
const workflow=fileURLToPath(new URL("../../.github/workflows/issued-document-storage-migration.yml",import.meta.url));

test("issued-document migration script has valid Node syntax",()=>{
 const result=spawnSync(process.execPath,["--check",script],{encoding:"utf8"});
 assert.equal(result.status,0,result.stderr||result.stdout);
});

test("migration skips records already carrying a canonical Drive or R2 reference before reading legacy Drive IDs",async()=>{
 const source=await readFile(script,"utf8");
 assert.match(source,/const existing=d\.storageReference/);
 assert.match(source,/existing\?\.provider===\"drive\"&&String\(existing\.fileId\|\|\"\"\)\.trim\(\)/);
 assert.match(source,/existing\?\.provider===\"r2\"&&String\(existing\.primaryStorageId\|\|\"\"\)\.trim\(\)/);
 assert.ok(source.indexOf("if(hasCanonicalDrive||hasCanonicalR2)")<source.indexOf("const fileId=String(d.fileId"));
});

test("migration requires explicit approval and never deletes or moves original Drive files",async()=>{
 const source=await readFile(script,"utf8");
 assert.match(source,/LETTERHEAD_APPROVAL_REQUIRED/);
 assert.match(source,/SOURCE_SHA256_MISMATCH/);
 assert.match(source,/READ_BACK_SHA256_MISMATCH/);
 assert.match(source,/DOCUMENT_STORAGE_REFERENCE_MIGRATED/);
 assert.match(source,/originalPreserved:true/);
 assert.match(source,/driveBytes\(fileId\)/);
 assert.doesNotMatch(source,/drive\.googleapis\.com\/drive\/v3\/files\/[^\n]*DELETE/i);
 assert.doesNotMatch(source,/\.delete\(/);
});

test("workflow gates real migration on a successful zero-failure dry-run",async()=>{
 const source=await readFile(workflow,"utf8");
 assert.match(source,/dry_run:/);
 assert.match(source,/letterhead_approved:/);
 assert.match(source,/DRY_RUN: "true"/);
 assert.match(source,/DRY_RUN: "false"/);
 assert.match(source,/needs\.dry-run\.outputs\.failed == '0'/);
 assert.match(source,/apply_migration:/);
 assert.match(source,/default: false/);
 assert.match(source,/github\.event_name == 'workflow_dispatch'/);
 assert.match(source,/inputs\.apply_migration == true/);
 assert.match(source,/inputs\.dry_run == false/);
 assert.doesNotMatch(source,/github\.event_name == 'push' \|\| inputs\.dry_run/);
});
