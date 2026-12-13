import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(new URL("../../.github/workflows/cloudflare-production-gateway.yml", import.meta.url), "utf8");
const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

test("production deploy does not read or synchronize Firebase service account secrets", () => {
  assert.doesNotMatch(workflow, /Sync Firebase service account secret to production Worker/);
  assert.doesNotMatch(workflow, /FIREBASE_SERVICE_ACCOUNT_JSON:\s*\$\{\{\s*secrets\.FIREBASE_SERVICE_ACCOUNT_JSON\s*\}\}/);
  assert.doesNotMatch(workflow, /wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON/);
  assert.doesNotMatch(workflow, /irpa-secret-sync\.log/);
  assert.match(workflow, /Deploy IRPA Gateway to Cloudflare Production/);
  assert.match(workflow, /GIT_SHA:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(workflow, /deadline=\$\(\(SECONDS \+ 180\)\)/);
  assert.match(workflow, /sleep 5/);
  assert.match(workflow, /Report failure details for phone-friendly logs/);
});

test("diagnostics classify Firebase service account failures without exposing values", () => {
  for (const status of [
    "binding absent",
    "not valid JSON",
    "JSON missing client_email, private_key or project_id",
    "project_id differs from FIREBASE_PROJECT_ID",
    "private key import failed"
  ]) assert.ok(source.includes(status), status);
  assert.match(source, /serviceAccountDiagnostic/);
  assert.match(source, /workerName:String\(env\.IRPA_WORKER_NAME/);
  assert.match(source, /workerEnvironment:String\(env\.IRPA_WORKER_ENVIRONMENT/);
  assert.match(source, /bindingNames:Object\.keys\(env \|\| \{\}\)\.sort\(\)/);
  assert.match(source, /crypto\.subtle\.importKey\("pkcs8", pemPrivateKeyBytes\(account\.private_key\)/);
});
