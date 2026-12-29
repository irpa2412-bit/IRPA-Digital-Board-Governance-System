import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

test("production bundle retains the imported access-authority session symbol", async () => {
  const assetDirectory = new URL("../dist/assets/", import.meta.url);
  const names = await readdir(assetDirectory);
  const scripts = names.filter(name => name.endsWith(".js"));
  assert.ok(scripts.length > 0, "production build must emit JavaScript assets");
  const bundles = await Promise.all(
    scripts.map(name => readFile(new URL(name, assetDirectory), "utf8"))
  );
  assert.ok(
    bundles.some(source => source.includes("selectAccessAuthoritySession")),
    "built bundle must retain the selectAccessAuthoritySession import/call symbol"
  );
});
