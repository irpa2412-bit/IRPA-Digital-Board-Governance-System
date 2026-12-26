import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const workflow = fs.readFileSync(new URL("../.github/workflows/payment-particulars-secret-bootstrap.yml", import.meta.url), "utf8");
const recovery = fs.readFileSync(new URL("../docs/security/payment-particulars-encryption-key-backup-recovery.md", import.meta.url), "utf8");

test("payment secret bootstrap is manual-dispatch-only, serialized and read-only to repository contents", () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /group: irpa-payment-particulars-encryption-secret-bootstrap/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /contents: write/);
});

test("existing secret presence exits without a write", () => {
  assert.match(workflow, /matches\.length === 1 && matches\[0\]\?\.type !== "secret_text"/);
  assert.match(workflow, /present\s*=\s*matches\.length === 1/);
  assert.match(workflow, /if: steps\.inspect\.outputs\.present == 'false'/);
});

test("absent secret is generated ephemerally and set only after a second absence check", () => {
  assert.match(workflow, /randomBytes\(32\)/);
  assert.match(workflow, /Payment encryption secret appeared after initial check; refusing to overwrite/);
  assert.match(workflow, /wrangler secret put IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY/);
  assert.match(workflow, /echo "::add-mask::\$key"/);
  assert.match(workflow, /rm -f "\$RUNNER_TEMP\/payment-key\.txt"/);
});

test("workflow creates no repository or Actions-artifact backup and never deploys", () => {
  assert.doesNotMatch(workflow, /age --encrypt|age --decrypt|payment-particulars-encryption-key\.age|actions\/upload-artifact|contents: write|wrangler deploy/);
  assert.match(recovery, /No plaintext key, encrypted key, escrow file, or backup is committed/);
  assert.match(recovery, /permanently unreadable/);
});

test("workflow never reads or prints an existing secret value", () => {
  assert.match(workflow, /settings"/);
  assert.doesNotMatch(workflow, /console\.log\([^\n]*key/);
});
