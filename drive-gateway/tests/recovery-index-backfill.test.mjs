import test from "node:test";
import assert from "node:assert/strict";
import { EsignRecordDurableObject } from "../src/esignContext.mjs";

function makeDurableObject() {
  const values = new Map();
  const state = {
    storage: {
      async get(key) { return structuredClone(values.get(key)); },
      async put(key, value) { values.set(key, structuredClone(value)); },
      async delete(key) { return values.delete(key); },
      async list({ prefix = "", limit = 1000, startAfter = "" } = {}) {
        const entries = [...values.entries()]
          .filter(([key]) => key.startsWith(prefix) && (!startAfter || key > startAfter))
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(0, limit);
        return new Map(entries.map(([key, value]) => [key, structuredClone(value)]));
      }
    },
    blockConcurrencyWhile(callback) { return callback(); }
  };
  const object = new EsignRecordDurableObject(state, {});
  async function call(body) {
    const response = await object.fetch(new Request("https://do.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "__index__", ...body })
    }));
    return { status: response.status, body: await response.json() };
  }
  return { values, call };
}

async function seed(count) {
  const fixture = makeDurableObject();
  const legacy = {};
  for (let i = 0; i < count; i += 1) {
    const key = "envelopes/ENV-" + String(i).padStart(6, "0");
    legacy[key] = true;
  }
  fixture.values.set("keys", legacy);
  return fixture;
}

async function runBackfill(fixture, batchSize = 73, interruptAfter = Infinity) {
  let calls = 0;
  while (true) {
    const result = await fixture.call({ op: "backfill-batch", limit: batchSize });
    assert.equal(result.status, 200);
    calls += 1;
    if (result.body.complete) return calls;
    if (calls === interruptAfter) return calls;
  }
}

test("resumable backfill indexes exactly 10, 500 and 5,000 legacy records", async () => {
  for (const count of [10, 500, 5000]) {
    const fixture = await seed(count);
    const before = JSON.stringify(fixture.values.get("keys"));
    await runBackfill(fixture, 61);
    const status = await fixture.call({ op: "status" });
    assert.equal(status.body.backfill.complete, true);
    assert.equal(status.body.backfill.processedTotal, count);
    const indexed = [...fixture.values.keys()].filter(key => key.startsWith("recovery-index:"));
    assert.equal(indexed.length, count);
    assert.equal(JSON.stringify(fixture.values.get("keys")), before);
  }
});

test("interrupted backfill resumes idempotently with no gaps or duplicates", async () => {
  const fixture = await seed(500);
  await runBackfill(fixture, 37, 4);
  await runBackfill(fixture, 37);
  const keys = [...fixture.values.keys()].filter(key => key.startsWith("recovery-index:"));
  assert.equal(keys.length, 500);
  assert.equal(new Set(keys).size, 500);
  const status = await fixture.call({ op: "status" });
  assert.equal(status.body.backfill.processedTotal, 500);
});

test("dual writes during backfill are indexed exactly once", async () => {
  const fixture = await seed(500);
  await runBackfill(fixture, 25, 2);
  await fixture.call({ op: "add", recordKey: "envelopes/ENV-WRITTEN-DURING-BACKFILL" });
  await runBackfill(fixture, 25);
  const matching = [...fixture.values.keys()].filter(key => key === "recovery-index:envelopes/ENV-WRITTEN-DURING-BACKFILL");
  assert.equal(matching.length, 1);
  const verify = await fixture.call({ op: "verify-batch", limit: 100 });
  assert.equal(verify.body.missingCount, 0);
});

test("cutover requires completed verification and clearing marker restores legacy mode", async () => {
  const fixture = await seed(10);
  const refused = await fixture.call({ op: "cutover" });
  assert.equal(refused.status, 409);
  await runBackfill(fixture, 10);
  await fixture.call({ op: "verify-batch", limit: 10 });
  const cutover = await fixture.call({ op: "cutover" });
  assert.equal(cutover.body.cutover.enabled, true);
  const page = await fixture.call({ op: "page", collection: "envelopes", limit: 4 });
  assert.equal(page.body.recordKeys.length, 4);
  assert.ok(page.body.nextCursor);
  await fixture.call({ op: "clear-cutover" });
  const afterClear = await fixture.call({ op: "page", collection: "envelopes", limit: 4 });
  assert.equal(afterClear.status, 409);
});

test("verification refuses cutover when a legacy key is missing from the new index", async () => {
  const fixture = await seed(3);
  await runBackfill(fixture, 10);
  fixture.values.delete("recovery-index:envelopes/ENV-000001");
  await fixture.call({ op: "verify-batch", limit: 10 });
  const result = await fixture.call({ op: "cutover" });
  assert.equal(result.status, 409);
  assert.equal(result.body.ok, false);
});

test("legacy stats report serialized UTF-8 byte size without modifying the legacy object", async () => {
  const fixture = await seed(10);
  const before = JSON.stringify(fixture.values.get("keys"));
  const stats = await fixture.call({ op: "stats" });
  assert.equal(stats.body.legacyKeyCount, 10);
  assert.equal(stats.body.legacyValueBytes, new TextEncoder().encode(before).byteLength);
  assert.equal(JSON.stringify(fixture.values.get("keys")), before);
});
