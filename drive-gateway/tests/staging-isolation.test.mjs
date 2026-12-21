import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getDriveRootFolderName } from "../src/esignContext.mjs";

test("staging Drive storage requires a dedicated root folder", () => {
  assert.equal(
    getDriveRootFolderName({ IRPA_ENVIRONMENT: "staging", DRIVE_ROOT_FOLDER_NAME: "IRPA Governance System - STAGING" }),
    "IRPA Governance System - STAGING"
  );
  assert.throws(
    () => getDriveRootFolderName({ IRPA_ENVIRONMENT: "staging", DRIVE_ROOT_FOLDER_NAME: "IRPA Governance System" }),
    /dedicated staging root folder/
  );
  assert.equal(getDriveRootFolderName({ IRPA_ENVIRONMENT: "production" }), "IRPA Governance System");
});

test("Wrangler staging project and application URLs are isolated from production", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const production = toml.split("[vars]")[1]?.split("[[kv_namespaces]]")[0] || "";
  const staging = toml.split("[env.staging.vars]")[1]?.split("[[env.staging.kv_namespaces]]")[0] || "";

  assert.match(production, /FIREBASE_PROJECT_ID = "irpa-digital-board-governance"/);
  assert.match(production, /IRPA_APP_URL = "https:\/\/irpa-digital-board-governance\.web\.app"/);
  assert.match(staging, /IRPA_ENVIRONMENT = "staging"/);
  assert.match(staging, /FIREBASE_PROJECT_ID = "irpa-dbg-staging-a73ec"/);
  assert.doesNotMatch(staging, /FIREBASE_PROJECT_ID = "irpa-digital-board-governance"/);
  assert.match(staging, /IRPA_APP_URL = "https:\/\/irpa-dbg-staging-a73ec\.web\.app"/);
  assert.match(staging, /DRIVE_ROOT_FOLDER_NAME = "IRPA Governance System - STAGING"/);
  assert.match(staging, /META_REDIRECT_URI = "https:\/\/irpa-google-drive-gateway-staging\.irpa-governance\.workers\.dev\/api\/communications\/meta\/callback"/);
  assert.match(staging, /IRPA_PRODUCTION_CUTOVER = "false"/);
});

test("retired staging Gateway workflow is inert and cannot run deployment or data mutations", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/staging-gateway-e2e.yml", import.meta.url), "utf8");
  const jobs = workflow.split(/^jobs:\s*$/m)[1] || "";
  const jobNames = [...jobs.matchAll(/^  ([a-z0-9-]+):\s*$/gm)].map(match => match[1]);
  const disabledJobs = [...jobs.matchAll(/^  [a-z0-9-]+:\n    if: false\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo "Retired staging workflow; no staging action is executed\."\n/gm)];
  assert.equal(jobNames.length, 9, "all retired staging jobs remain explicitly represented");
  assert.equal(disabledJobs.length, jobNames.length, "every staging job must remain disabled");
  assert.match(workflow, /^  workflow_dispatch:/m, "the retired workflow remains discoverable for audit");
  assert.doesNotMatch(workflow, /secrets\.|wrangler deploy|firebase deploy|rules_api_request|\bcurl\b|uses:/i);
  assert.match(workflow, /Retired staging workflow; no staging action is executed\./);
});
