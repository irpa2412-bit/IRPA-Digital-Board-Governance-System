import test from "node:test";
import assert from "node:assert/strict";
import { verifyHealth } from "../scripts/verify-production-health.mjs";

const good = () => new Response(JSON.stringify({
  ok: true,
  storageProvider: "Google Drive",
  documentIssuanceModuleEnabled: true,
  documentPathwayV2Enabled: false,
  documentPathwayV2Mode: "disabled",
  documentPathwayV2CanaryCount: 0,
  documentGovernanceEnforced: false,
  commit: "new-commit",
}), { status: 200, headers: { "content-type": "application/json" } });
const stale = () => new Response(JSON.stringify({
  ok: true,
  storageProvider: "Google Drive",
  documentIssuanceModuleEnabled: true,
  documentGovernanceEnforced: false,
  documentPathwayV2Enabled: false,
  documentPathwayV2Mode: "disabled",
  documentPathwayV2CanaryCount: 0,
  commit: "old-commit",
}), { status: 200, headers: { "content-type": "application/json" } });

test("retries stale health commit and succeeds when the new Worker propagates", async () => {
  let calls = 0;
  let slept = 0;
  const result = await verifyHealth({
    expectedCommit: "new-commit",
    timeoutMs: 300_000,
    intervalMs: 15_000,
    fetchImpl: async () => (++calls < 3 ? stale() : good()),
    sleepImpl: async (ms) => { slept += ms; },
    now: () => slept,
    onAttempt: () => {},
  });
  assert.equal(calls, 3);
  assert.equal(result.attempts, 3);
  assert.equal(result.commit, "new-commit");
  assert.equal(slept, 30_000);
});

test("fails only after the retry window is exhausted", async () => {
  let calls = 0;
  let clock = 0;
  await assert.rejects(() => verifyHealth({
    expectedCommit: "new-commit",
    timeoutMs: 12_000,
    intervalMs: 5_000,
    fetchImpl: async () => { calls += 1; return stale(); },
    sleepImpl: async (ms) => { clock += ms; },
    now: () => clock,
    onAttempt: () => {},
  }), /failed after 4 attempts over 12000ms/);
  assert.equal(calls, 4);
});

test("rejects production health when document governance enforcement is ON",async()=>{
 const enabled=()=>new Response(JSON.stringify({
  ok:true,storageProvider:"Google Drive",documentIssuanceModuleEnabled:true,documentPathwayV2Enabled:false,documentPathwayV2Mode:"disabled",
  documentPathwayV2CanaryCount:0,documentGovernanceEnforced:true,commit:"new-commit"
 }),{status:200,headers:{"content-type":"application/json"}});
 await assert.rejects(()=>verifyHealth({
  expectedCommit:"new-commit",timeoutMs:0,intervalMs:1,fetchImpl:async()=>enabled(),
  sleepImpl:async()=>{},now:()=>0,onAttempt:()=>{}
 }),/Document governance enforcement must remain OFF/);
});
test("rejects canary mode or non-empty allowlist while the production pathway is disabled", async () => {
  let calls = 0;
  const enabledCanary = () => new Response(JSON.stringify({
    ok: true,
    storageProvider: "Google Drive",
    documentIssuanceModuleEnabled: true,
    documentPathwayV2Enabled: false,
    documentPathwayV2Mode: "canary",
    documentPathwayV2CanaryCount: 1,
    documentGovernanceEnforced: false,
    commit: "new-commit",
  }), { status: 200, headers: { "content-type": "application/json" } });
  await assert.rejects(() => verifyHealth({
    expectedCommit: "new-commit",
    timeoutMs: 0,
    intervalMs: 1,
    fetchImpl: async () => { calls += 1; return enabledCanary(); },
    sleepImpl: async () => {},
    now: () => 0,
    onAttempt: () => {},
  }), /Document V2 mode must be exactly disabled/);
  assert.equal(calls, 1);
});

test("prints observed and expected health values on every successful HTTP response", async () => {
  const details = [];
  const result = await verifyHealth({
    expectedCommit: "new-commit",
    timeoutMs: 30_000,
    intervalMs: 15_000,
    fetchImpl: async () => good(),
    sleepImpl: async () => {},
    now: () => 0,
    onAttempt: (_attempt, detail) => details.push(detail),
  });
  assert.equal(result.commit, "new-commit");
  assert.equal(details.length, 1);
  assert.match(details[0], /observed HTTP=200, commit=new-commit, V2=false, mode=disabled, canaryCount=0, governanceEnforced=false/);
  assert.match(details[0], /expected commit=new-commit, V2=false, mode=disabled, canaryCount=0, governanceEnforced=false/);
});
