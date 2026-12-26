import test from "node:test";
import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";

test("V2 diagnosis runs in workerd and writes only recovery-attempt logs", async () => {
  const startupOutput = [];
  const originalConsole = {};
  for (const method of ["log", "info", "warn", "error"]) {
    originalConsole[method] = console[method];
    console[method] = (...args) => {
      startupOutput.push(args.map(value => String(value)).join(" "));
      originalConsole[method](...args);
    };
  }
  const originalStderrWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...args) => {
    startupOutput.push(String(chunk));
    return originalStderrWrite(chunk, ...args);
  };
  let worker;
  let startupTimer;
  const startup = unstable_dev("tests/document-recovery-v2.worker.mjs", {
    config: "wrangler.document-recovery-v2.test.toml",
    local: true,
    logLevel: "info",
    experimental: { disableExperimentalWarning: true }
  });
  try {
    worker = await Promise.race([
      startup,
      new Promise((_, reject) => {
        startupTimer = setTimeout(() => reject(new Error("WORKER_START_TIMEOUT after 30000ms")), 30000);
      })
    ]);
  } catch (error) {
    startup.then(lateWorker => lateWorker.stop()).catch(() => {});
    throw new Error(error.message + "\nWrangler startup output:\n" + startupOutput.join(""));
  } finally {
    clearTimeout(startupTimer);
    process.stderr.write = originalStderrWrite;
    for (const method of Object.keys(originalConsole)) console[method] = originalConsole[method];
  }
  try {
    const health = await worker.fetch("https://worker.test/health");
    assert.equal(health.status, 200);
    const response = await worker.fetch("https://worker.test/api/envelopes/ENV-WORKER-V2/diagnose-finalisation", { method: "POST" });
    assert.equal(response.status, 409, await response.clone().text());
    const body = await response.json();
    assert.equal(body.code, "FINALISATION_STAGE_NOT_RECORDED");
    assert.ok(body.stages.every(stage => ["PASS", "FAIL", "NOT_CHECKED"].includes(stage.status)));
    const observed = await (await worker.fetch("https://worker.test/__test/state")).json();
    assert.ok(observed.metaCalls.length > 0);
    assert.ok(observed.writes.length > 0);
    assert.ok(observed.writes.every(write => write.adapter === "meta" && write.collection === "documentRecoveryAttempts"), JSON.stringify(observed.writes));
    assert.deepEqual(observed.firestoreWrites, []);
    assert.equal(observed.storageCalls.some(call => ["put", "delete"].includes(call.method)), false);
    const current = await (await import("./document-recovery-v2.worker.mjs")).default.fetch(new Request("https://worker.test/health"), {});
    assert.equal(current.status, 200);
  } finally {
    await worker.stop();
  }
});
