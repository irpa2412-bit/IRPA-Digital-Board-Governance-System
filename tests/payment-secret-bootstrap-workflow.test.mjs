import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const workflow = fs.readFileSync(new URL("../.github/workflows/payment-particulars-secret-bootstrap.yml", import.meta.url), "utf8");

test("payment secret bootstrap is manual-dispatch-only and serialized", () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /group: irpa-payment-particulars-encryption-secret-bootstrap/);
  assert.match(workflow, /cancel-in-progress: false/);
});

test("existing secret presence exits without a write", () => {
  assert.match(workflow, /matches\.length === 1 && matches\[0\]\?\.type !== "secret_text"/);
  assert.match(workflow, /present\s*=\s*matches\.length === 1/);
  assert.match(workflow, /if: steps\.inspect\.outputs\.present == 'false'/);
});

test("new key is encrypted and backed up before Cloudflare write", () => {
  assert.ok(workflow.indexOf("Generate a new key and commit encrypted recovery copy") < workflow.indexOf("Validate key and set Cloudflare secret only when absent"));
  assert.match(workflow, /age --encrypt --recipient/);
  assert.match(workflow, /payment-particulars-encryption-key\.age/);
  assert.match(workflow, /wrangler secret put IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY/);
  assert.match(workflow, /echo "::add-mask::\$key"/);
});

test("workflow never reads or prints an existing secret value and never deploys", () => {
  assert.match(workflow, /settings"/);
  assert.doesNotMatch(workflow, /wrangler deploy/);
  assert.doesNotMatch(workflow, /console\.log\([^\n]*key/);
  assert.match(workflow, /matches\.length !== 0\) throw new Error\("Payment encryption secret appeared after initial check; refusing to overwrite\."/);
});
