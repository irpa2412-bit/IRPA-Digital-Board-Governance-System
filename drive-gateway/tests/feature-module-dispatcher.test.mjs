import test from "node:test";
import assert from "node:assert/strict";
import { dispatchFeatureModule } from "../src/featureModuleDispatcher.mjs";

const request = path => new Request("https://gw.test" + path);

test("both isolated feature prefixes return 404 when their flags are absent or off", async () => {
  for (const path of ["/api/word-signing", "/api/word-signing/envelopes", "/api/electronic-stamp", "/api/electronic-stamp/upload"]) {
    for (const env of [{}, { WORD_SIGNING_MODULE_ENABLED: "false", ELECTRONIC_STAMP_MODULE_ENABLED: "false" }]) {
      const response = await dispatchFeatureModule(request(path), env);
      assert.equal(response.status, 404, path);
    }
  }
});

test("flag-on stubs are module-scoped and do not claim implementation readiness", async () => {
  const word = await dispatchFeatureModule(request("/api/word-signing"), { WORD_SIGNING_MODULE_ENABLED: "true" });
  const stamp = await dispatchFeatureModule(request("/api/electronic-stamp"), { ELECTRONIC_STAMP_MODULE_ENABLED: "true" });
  assert.equal(word.status, 501);
  assert.equal(stamp.status, 501);
});

test("unrelated routes fall through without interception", async () => {
  assert.equal(await dispatchFeatureModule(request("/health"), {}), null);
  assert.equal(await dispatchFeatureModule(request("/api/signature-workflow/draft"), {}), null);
});
