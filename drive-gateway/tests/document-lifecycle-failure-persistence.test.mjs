import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("post-upload failure persistence is append-only and never deletes Drive objects",async()=>{
  const lifecycle=await readFile(new URL("../src/documentLifecycle.mjs",import.meta.url),"utf8");
  const worker=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
  const failureStart=worker.indexOf("async function recordDocumentLifecycleFailure(");
  const failureEnd=worker.indexOf("\nasync function updateFirestoreDocument",failureStart);
  assert.ok(failureStart>=0 && failureEnd>failureStart);
  const persistence=worker.slice(failureStart,failureEnd);
  assert.doesNotMatch(lifecycle,/deleteDriveFile|method:\s*["']DELETE["']/);
  assert.match(lifecycle,/driveObjectPreserved:true/);
  assert.match(lifecycle,/uploadFailed:true/);
  assert.match(lifecycle,/uploadErrorCode/);
  assert.match(lifecycle,/uploadRequestId/);
  assert.match(lifecycle,/driveObjectsPreserved:true/);
  assert.match(persistence,/method:\s*["']POST["']/);
  assert.match(persistence,/documents\?documentId=/);
  assert.match(persistence,/recordResponse\.status === 409/);
  assert.match(persistence,/documentUploadFailures\?documentId=/);
  assert.doesNotMatch(persistence,/method:\s*["'](?:PATCH|PUT|DELETE)["']/);
});
