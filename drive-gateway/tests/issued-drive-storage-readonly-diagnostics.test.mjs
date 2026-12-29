import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const workflow=readFileSync(new URL("../../.github/workflows/issued-drive-storage-readonly-diagnostics.yml",import.meta.url),"utf8");
const script=readFileSync(new URL("../../scripts/diagnose-issued-drive-storage-readonly.cjs",import.meta.url),"utf8");

test("issued Drive diagnostics are manual-only and do not auto-run on merge or deployment",()=>{
 assert.match(workflow,/^  workflow_dispatch:\s*$/m);
 assert.doesNotMatch(workflow,/^  (?:push|pull_request|workflow_run|schedule):/m);
 assert.match(workflow,/permissions:\s*\n\s+contents: read/);
 assert.match(workflow,/environment: production/);
});

test("issued Drive diagnostics use only Firestore reads and Google Drive metadata GET",()=>{
 assert.match(script,/db\.collection\("documents"\)\.get\(\)/);
 assert.match(script,/drive\.metadata\.readonly/);
 assert.match(script,/method:\s*"GET"/);
 assert.match(script,/READ_ONLY_DIAGNOSTICS/);
 assert.doesNotMatch(script,/FieldValue|\.set\(|\.update\(|\.delete\(|\.create\(|method:\s*"(?:POST|PATCH|PUT|DELETE)"/);
 assert.match(script,/Firestore writes: 0/);
 assert.match(script,/Drive uploads, moves, updates and deletions: 0/);
});
