import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/firebase-deploy.yml", import.meta.url), "utf8");
const cloudflare = readFileSync(new URL("../.github/workflows/cloudflare-pages-deploy.yml", import.meta.url), "utf8");

test("Firebase Hosting local artifact and live HTML must carry the exact build footer commit", () => {
  assert.match(workflow, /Verify Firebase build footer metadata before publishing/);
  assert.match(workflow, /local_stamp=.*irpa-build-version/);
  assert.match(workflow, /live_stamp=.*irpa-build-version/);
  assert.match(workflow, /test "\$live_stamp" = "\$EXPECTED_BUILD_COMMIT"/);
  assert.match(workflow, /__irpa_verify=\$EXPECTED_BUILD_COMMIT/);
  assert.match(workflow, /Cache-Control: no-cache/);
});

test("Cloudflare frontend live verification also checks the exact footer stamp", () => {
  assert.match(cloudflare, /live build stamp is/);
  assert.match(cloudflare, /last_stamp.*GITHUB_SHA/);
  assert.match(cloudflare, /__irpa_verify=\$GITHUB_SHA/);
});
