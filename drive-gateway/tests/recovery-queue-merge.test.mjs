import test from "node:test";
import assert from "node:assert/strict";
import { mergeRecoveryPages } from "../src/recoveryQueueMerge.mjs";

const item = (collection, id, source = "source") => ({
  id,
  collection,
  __recoverySortKey: collection + "/" + id,
  __sourceCursor: collection + "/" + id,
  source
});

test("merges independently ordered sources into one deterministic composite order", () => {
  const result = mergeRecoveryPages({
    limit: 4,
    sourcePages: [
      { name: "firestore-ownerUid", hasMore: true, items: [item("envelopes", "02"), item("envelopes", "04")] },
      { name: "durable-signature", hasMore: false, items: [item("signatureEnvelopes", "01"), item("signatureEnvelopes", "03")] },
      { name: "durable-envelope", hasMore: true, items: [item("envelopes", "01"), item("envelopes", "03")] }
    ]
  });
  assert.deepEqual(result.items.map(row => row.__recoverySortKey), [
    "envelopes/01", "envelopes/02", "envelopes/03", "envelopes/04"
  ]);
  assert.equal(result.globalBoundary, "envelopes/04");
});

test("deduplicates records returned by multiple Firestore owner-field queries", () => {
  const result = mergeRecoveryPages({
    limit: 10,
    sourcePages: [
      { name: "owner-createdBy", hasMore: false, items: [item("envelopes", "A", "createdBy"), item("envelopes", "C", "createdBy")] },
      { name: "owner-ownerUid", hasMore: false, items: [item("envelopes", "A", "ownerUid"), item("envelopes", "B", "ownerUid")] }
    ]
  });
  assert.deepEqual(result.items.map(row => row.id), ["A", "B", "C"]);
  assert.equal(result.items.length, 3);
});

test("does not advance a source cursor beyond the last globally emitted row", () => {
  const result = mergeRecoveryPages({
    limit: 2,
    sourcePages: [
      { name: "a", hasMore: true, items: [item("envelopes", "01"), item("envelopes", "04")] },
      { name: "b", hasMore: true, items: [item("envelopes", "02"), item("envelopes", "03")] }
    ]
  });
  assert.deepEqual(result.items.map(row => row.id), ["01", "02"]);
  assert.equal(result.sourceCursors.a.after, "envelopes/01");
  assert.equal(result.sourceCursors.b.after, "envelopes/02");
  assert.equal(result.hasMore, true);
});

test("retains un-emitted rows for the next page and exhausts empty completed sources", () => {
  const first = mergeRecoveryPages({
    limit: 1,
    sourcePages: [
      { name: "a", hasMore: false, items: [item("envelopes", "01"), item("envelopes", "03")] },
      { name: "b", hasMore: false, items: [] }
    ]
  });
  assert.equal(first.sourceCursors.a.after, "envelopes/01");
  assert.equal(first.sourceCursors.a.exhausted, false);
  assert.equal(first.sourceCursors.b.exhausted, true);
  const second = mergeRecoveryPages({
    limit: 1,
    globalBoundary: first.globalBoundary,
    previousCursors: first.sourceCursors,
    sourcePages: [
      { name: "a", hasMore: false, items: [item("envelopes", "03")] },
      { name: "b", hasMore: false, items: [] }
    ]
  });
  assert.deepEqual(second.items.map(row => row.id), ["03"]);
  assert.equal(second.sourceCursors.a.exhausted, true);
  assert.equal(second.hasMore, false);
});

test("rejects a source row without a stable composite key", () => {
  assert.throws(() => mergeRecoveryPages({
    sourcePages: [{ name: "broken", hasMore: false, items: [{ id: "x" }] }]
  }), { status: 500 });
});
