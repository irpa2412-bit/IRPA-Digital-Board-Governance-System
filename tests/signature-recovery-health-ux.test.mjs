import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("recovery health request does not send a non-safelisted Cache-Control request header", async () => {
  const source = await readFile(new URL("../src/pages/SignatureRecoveryOwnerEnvelopes.jsx", import.meta.url), "utf8");
  const health = source.slice(source.indexOf("async function loadWorkerHealth"), source.indexOf("export default function SignatureRecoveryOwnerEnvelopes"));
  assert.match(health, /fetch\(gateway\+"\\/health",\{method:"GET",headers:\{Accept:"application\\/json"\},cache:"no-store"\}\)/);
  assert.doesNotMatch(health, /headers:\{[^}]*Cache-Control/i);
});

test("recovery queue failures are shown inline without discarding the existing queue", async () => {
  const source = await readFile(new URL("../src/pages/SignatureRecoveryOwnerEnvelopes.jsx", import.meta.url), "utf8");
  assert.match(source, /The Document Recovery service could not load the queue/);
  assert.match(source, /Your documents and signing records have not been changed/);
  assert.match(source, /catch\(err\)\{setError\(/);
  assert.doesNotMatch(source, /window\.location|location\.reload\(|window\.reload/);
});
