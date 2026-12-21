import test from "node:test";
import assert from "node:assert/strict";
import {
  createExternalFormsRouter,
  externalFormTier,
  externalFormSha256,
  externalFormRandomToken,
  externalFormRateLimit
} from "../src/externalForms/index.mjs";
import { renderExternalSignerPage } from "../src/externalForms/signerPage.mjs";

test("external form delivery maps the existing document governance tiers without changing registry keys", () => {
  assert.equal(externalFormTier("PURCHASE_ORDER"), 1);
  assert.equal(externalFormTier("REQUEST_FOR_QUOTATION"), 2);
  assert.equal(externalFormTier("GOODS_SERVICES_RECEIVED_NOTE"), 3);
  assert.equal(externalFormTier("DELIVERY_NOTE"), 3);
  assert.equal(externalFormTier("DOCUMENT_REGISTER"), null);
  assert.equal(externalFormTier("INVOICE"), 2);
  assert.equal(externalFormTier("DONOR_INVOICE_FUND_REQUEST"), 2);
});

test("external form token primitives produce high-entropy URL-safe secrets and SHA-256 digests", async () => {
  const token = externalFormRandomToken(32);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(await externalFormSha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("external form rate limiter enforces the configured request ceiling", () => {
  const key = "external-form-test-" + externalFormRandomToken(8);
  assert.equal(externalFormRateLimit(key, 2, 60000), true);
  assert.equal(externalFormRateLimit(key, 2, 60000), true);
  assert.equal(externalFormRateLimit(key, 2, 60000), false);
});

test("signer page embeds the delivery token and provides mobile signature controls", () => {
  const html = renderExternalSignerPage("a".repeat(32), "b".repeat(64));
  assert.match(html, /const id="a{32}"/);
  assert.match(html, /const secret="b{64}"/);
  assert.match(html, /pointerdown/);
  assert.match(html, /Undo/);
  assert.match(html, /Clear/);
  assert.match(html, /Submit signature/);
});

test("external form router is independently disabled by default", async () => {
  const router = createExternalFormsRouter({});
  const response = await router(new Request("https://gateway.example/external-forms/deliveries"), {});
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { ok: false, error: "External form delivery is disabled." });
});
