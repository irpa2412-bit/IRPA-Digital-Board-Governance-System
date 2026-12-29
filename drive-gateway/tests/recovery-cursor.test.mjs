import test from "node:test";
import assert from "node:assert/strict";
import { createRecoveryCursor, readRecoveryCursor } from "../src/recoveryCursor.mjs";

const env = { GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=" };
const NOW = 1_800_000_000_000;
const context = {
  uid: "uid-owner",
  query: { status: "incomplete", limit: 25, order: "updatedAt-desc" },
  sourceCursors: {
    durableObject: "envelopes/ENV-0025",
    firestoreEnvelopes: { createdBy: "doc-10", createdByUid: null, ownerUid: "doc-8", senderUid: null },
    firestoreSignatureEnvelopes: { createdBy: null, createdByUid: "doc-4", ownerUid: null, senderUid: null }
  },
  globalBoundary: { updatedAt: "2026-12-01T12:00:00.000Z", collection: "envelopes", id: "ENV-0025" },
  now: NOW
};

test("signs and verifies an owner/query-bound cursor using a purpose-derived HMAC key", async () => {
  const token = await createRecoveryCursor(env, context);
  const decoded = await readRecoveryCursor(env, token, context);
  assert.deepEqual(decoded.sourceCursors, context.sourceCursors);
  assert.deepEqual(decoded.globalBoundary, context.globalBoundary);
  assert.equal(decoded.expiresAt, Math.floor(NOW / 1000) + 900);
  assert.equal(token.split(".").length, 2);
});

test("rejects a tampered cursor", async () => {
  const token = await createRecoveryCursor(env, context);
  const replacement = token.endsWith("A") ? "B" : "A";
  await assert.rejects(
    readRecoveryCursor(env, token.slice(0, -1) + replacement, context),
    { message: "Cursor expired; reload." }
  );
});

test("rejects a cursor belonging to another user", async () => {
  const token = await createRecoveryCursor(env, context);
  await assert.rejects(
    readRecoveryCursor(env, token, { ...context, uid: "uid-other" }),
    { message: "Cursor expired; reload." }
  );
});

test("rejects an expired cursor", async () => {
  const token = await createRecoveryCursor(env, context);
  await assert.rejects(
    readRecoveryCursor(env, token, { ...context, now: NOW + 901_000 }),
    { message: "Cursor expired; reload." }
  );
});

test("rejects a cursor for a different query without restarting pagination", async () => {
  const token = await createRecoveryCursor(env, context);
  await assert.rejects(
    readRecoveryCursor(env, token, { ...context, query: { ...context.query, status: "all" } }),
    { message: "Cursor does not match this recovery query; reload." }
  );
});

test("secret rotation invalidates old cursors with a reload error", async () => {
  const token = await createRecoveryCursor(env, context);
  const rotatedEnv = { GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY: "ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA=" };
  await assert.rejects(
    readRecoveryCursor(rotatedEnv, token, context),
    { message: "Cursor expired; reload." }
  );
});

test("refuses missing or malformed encryption key material", async () => {
  await assert.rejects(createRecoveryCursor({}, context));
  await assert.rejects(
    createRecoveryCursor({ GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY: "bm90LWtleQ==" }, context)
  );
});
