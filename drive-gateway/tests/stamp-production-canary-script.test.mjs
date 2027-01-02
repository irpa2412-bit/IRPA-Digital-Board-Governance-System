import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("production stamp canary runner has valid Node.js syntax",()=>{
  const script=fileURLToPath(new URL("../scripts/stamp-production-canary.cjs",import.meta.url));
  const result=spawnSync(process.execPath,["--check",script],{encoding:"utf8"});
  assert.equal(result.status,0,result.stderr||result.stdout||"Canary runner syntax check failed.");
});

test("production stamp canary requires versioned stamp module disabled and Administrative Profiles stamp ED-only",async()=>{
  const script=fileURLToPath(new URL("../scripts/stamp-production-canary.cjs",import.meta.url));
  const {readFile}=await import("node:fs/promises");
  const source=await readFile(script,"utf8");
  assert.match(source,/versionedStamp\.status!==404&&versionedStamp\.status!==410/);
  assert.match(source,/ADMIN_PROFILE_STAMP_IMAGE_NON_ED_NOT_REFUSED_HTTP_/);
  assert.match(source,/prior\.status!==200/);
  assert.match(source,/cleanup-fixture/);
  assert.match(source,/DOC-STAMP-CANARY-/);
  assert.doesNotMatch(source,/ELECTRONIC_STAMP_MODULE_LIVE_ROUTE_FAILED/);
});

test("production stamp canary uses issued-document PDF and marked lifecycle DOCX fixtures",async()=>{
 const {readFile}=await import("node:fs/promises");
 const script=fileURLToPath(new URL("../scripts/stamp-production-canary.cjs",import.meta.url));
 const source=await readFile(script,"utf8");
 assert.match(source,/api\/document-lifecycle\/issue/);
 assert.match(source,/api\/document-lifecycle\/attach-issued-pdf/);
 assert.match(source,/async function financeWorkbook/);
 assert.match(source,/workbookBase64:workbookBytes\.toString\("base64"\)/);
 assert.match(source,/attached\.json\.workbookFileId/);
 assert.match(source,/attached\.json\.workbookSha256!==workbookHash/);
 assert.match(source,/api\/document-lifecycle\/upload/);
 assert.match(source,/cleanup-stamp-canary-fixtures/);
 assert.match(source,/x-irpa-access-session/);
});
