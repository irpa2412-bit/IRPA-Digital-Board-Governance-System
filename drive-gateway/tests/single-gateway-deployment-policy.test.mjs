import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=path=>readFile(new URL("../../"+path,import.meta.url),"utf8");
const canonical=await read(".github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
const rollback=await read(".github/workflows/authorized-gateway-stamp-rollback.yml");
const frontend=await read(".github/workflows/cloudflare-pages-deploy.yml");
const retired=[
 ".github/workflows/cloudflare-production-gateway.yml",
 ".github/workflows/cloudflare-gateway-deploy.yml",
 ".github/workflows/narrow-gateway-authority-cors-deploy.yml",
 ".github/workflows/cloudflare-document-pathway-canary.yml",
 ".github/workflows/document-issuance-production-deploy.yml"
];

test("only the no-secret-sync workflow retains normal production Gateway deployment authority",async()=>{
 assert.match(canonical,/name: Deploy IRPA Gateway to Cloudflare Production \(No Secret Sync\)/);
 assert.match(canonical,/group: cloudflare-production-gateway/);
 assert.match(canonical,/npx wrangler deploy/);
 assert.match(canonical,/workflow_dispatch:/);
 for(const path of retired){
  const source=await read(path);
  const declaredJobs=source.split("\n").filter(line=>/^  [A-Za-z0-9_-]+:\\s*$/.test(line)).length;
  const disabledJobs=(source.match(/^    if: false # retired: canonical Gateway workflow owns production deployment(?:;.*)?$/gm)||[]).length;
  assert.ok(declaredJobs>0,path+" must retain its validation/job structure");
  assert.equal(disabledJobs,declaredJobs,path+" must hard-disable every duplicate production job");
 }
});

test("Gateway rollback is a separate owner-dispatched break-glass action only",()=>{
 assert.match(rollback,/workflow_dispatch:/);
 assert.doesNotMatch(rollback,/^  push:/m);
 assert.match(rollback,/percentage:100/);
});

test("frontend workflow deploys only the frontend Worker and cannot deploy or roll back Gateway",()=>{
 assert.match(frontend,/irpa-digital-board-governance-frontend/);
 assert.doesNotMatch(frontend,/wrangler deploy --keep-vars --config wrangler\.toml --name irpa-google-drive-gateway/);
 assert.doesNotMatch(frontend,/Disable Gateway V2 if any frontend release gate fails/);
 assert.doesNotMatch(frontend,/cloudflare-pages-deploy\.yml/);
});

test("normal Gateway deployment does not trigger on frontend-workflow-only changes",()=>{
 assert.doesNotMatch(canonical,/cloudflare-pages-deploy\.yml/);
});
