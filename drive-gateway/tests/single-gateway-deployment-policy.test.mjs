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
  const jobsStart=source.search(/^jobs:\s*$/m);
  assert.notEqual(jobsStart,-1,path+" must retain an auditable jobs section");
  const afterJobs=source.slice(jobsStart).replace(/^jobs:\s*\n/,"");
  const nextRootSection=afterJobs.search(/^[A-Za-z][A-Za-z0-9_-]*:\s*$/m);
  const jobsBlock=nextRootSection<0?afterJobs:afterJobs.slice(0,nextRootSection);
  const starts=[...jobsBlock.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)];
  assert.ok(starts.length>0,path+" must retain its validation/job structure");
  for(let index=0;index<starts.length;index++){
   const start=starts[index].index;
   const end=starts[index+1]?.index??jobsBlock.length;
   const job=jobsBlock.slice(start,end);
   assert.match(job,/^    if: false # retired: canonical Gateway workflow owns production deployment(?:;.*)?$/m,
    path+" job "+starts[index][1]+" must be hard-disabled");
  }
 }
});

test("Gateway rollback is a separate owner-dispatched break-glass action only",()=>{
 assert.match(rollback,/workflow_dispatch:/);
 assert.doesNotMatch(rollback,/^  push:/m);
 assert.doesNotMatch(rollback,/^  schedule:/m);
 assert.doesNotMatch(rollback,/^  workflow_run:/m);
 assert.match(rollback,/percentage:100/);
});

test("canonical automatic rollback preserves the complete previous-version and health contract",()=>{
 const start=canonical.indexOf("      - name: Roll back by promoting the captured Worker version");
 const end=canonical.indexOf("      - name: Failure summary",start);
 const block=canonical.slice(start,end);
 assert.ok(start>=0&&end>start,"canonical workflow must retain an auditable automatic rollback step");
 for(const required of [
  "PREVIOUS_VERSION:",
  "PREVIOUS_COMMIT:",
  "active.length===1&&Number(active[0]?.percentage)===100&&active[0].version_id===process.env.PREVIOUS_VERSION",
  "h.ok!==true",
  'h.environment!=="production"',
  "h.commit!==process.env.PREVIOUS_COMMIT",
  "h.documentPathwayV2Enabled!==false",
  'h.documentPathwayV2Mode!=="disabled"',
  "h.documentPathwayV2CanaryCount!==0",
  "h.documentIssuanceModuleEnabled!==true",
  "h.documentGovernanceEnforced!==false",
  'rollback:"VERIFIED"'
 ]) assert.ok(block.includes(required),"automatic rollback must preserve assertion: "+required);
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
