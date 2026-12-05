import test from "node:test";
import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";

test("document recovery V2 executes and reconciles archive writes inside workerd", async () => {
  const worker = await unstable_dev("tests/document-recovery-v2.worker.mjs", {
    config: "wrangler.document-recovery-v2.test.toml", local: true, logLevel: "error",
    experimental: { disableExperimentalWarning: true }
  });
  try {
    const health = await worker.fetch("https://worker.test/health");
    assert.equal(health.status, 200);
    const headers = { "x-irpa-recovery-idempotency-key": "workerd-double-click" };
    const first = await worker.fetch("https://worker.test/api/recovery/envelopes/ENV-WORKER-V2/archive-again", { method: "POST", headers });
    assert.equal(first.status, 200, await first.clone().text());
    const second = await worker.fetch("https://worker.test/api/recovery/envelopes/ENV-WORKER-V2/archive-again", { method: "POST", headers });
    assert.equal(second.status, 200, await second.clone().text());
    const body = await second.json();
    assert.ok(body.stages.every(stage => ["PASS", "FAIL", "NOT_CHECKED"].includes(stage.status)));
    assert.equal(body.archive.created, false);
    assert.match(body.archive.sha256, /^[a-f0-9]{64}$/);
    assert.equal(body.archive.destination, "TRIAL:ENV-WORKER-V2:COMPLETED_PDF:" + body.archive.sha256);
  } finally {
    await worker.stop();
  }
});
