import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPaymentSheetPollingPolicy } from "../src/pages/paymentSheetPollingPolicy.mjs";

const source = readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx", import.meta.url), "utf8");

test("polling reduction is opt-in and preserves the legacy 10-second policy while disabled", () => {
  assert.deepEqual(getPaymentSheetPollingPolicy(undefined), {
    reducedPollingEnabled: false, intervalMs: 10_000, pauseWhenHidden: false
  });
  assert.deepEqual(getPaymentSheetPollingPolicy("false"), {
    reducedPollingEnabled: false, intervalMs: 10_000, pauseWhenHidden: false
  });
  assert.match(source, /VITE_PAYMENT_SHEET_REDUCED_POLLING_ENABLED/);
  assert.match(source, /setInterval\(poll,paymentSheetPollingPolicy\.intervalMs\)/);
  assert.equal((source.match(/setInterval\(poll,paymentSheetPollingPolicy\.intervalMs\)/g) || []).length, 2);
});

test("polling reduction flag enables 30-second visible-only refresh and visibility catch-up", () => {
  assert.deepEqual(getPaymentSheetPollingPolicy("true"), {
    reducedPollingEnabled: true, intervalMs: 30_000, pauseWhenHidden: true
  });
  assert.equal((source.match(/if\(paymentSheetPollingPolicy\.pauseWhenHidden\)document\.addEventListener\("visibilitychange",refreshIfVisible\)/g) || []).length, 2);
  assert.equal((source.match(/if\(paymentSheetPollingPolicy\.pauseWhenHidden\)document\.removeEventListener\("visibilitychange",refreshIfVisible\)/g) || []).length, 2);
  assert.equal((source.match(/!paymentSheetPollingPolicy\.pauseWhenHidden\|\|document\.visibilityState==="visible"/g) || []).length, 2);
});
