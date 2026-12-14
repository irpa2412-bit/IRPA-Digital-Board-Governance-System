import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const profileRoutes = await readFile(new URL("../drive-gateway/src/stampProfileRoutes.mjs", import.meta.url), "utf8");
const documentRoutes = await readFile(new URL("../drive-gateway/src/documentStampRoutes.mjs", import.meta.url), "utf8");
const page = await readFile(new URL("../src/pages/AdministrativeProfiles.jsx", import.meta.url), "utf8");

test("derived ink is stored separately and source stamp image is not overwritten", () => {
  assert.match(profileRoutes, /path: "executive-director-stamp\/ink\//);
  assert.match(profileRoutes, /inkStorageId: stored\.id/);
  assert.match(profileRoutes, /storageId: stored\.id, contentType: image\.contentType/);
  assert.match(documentRoutes, /const selectedStampStorageId = asset\.inkStorageId \|\| asset\.storageId/);
  assert.match(documentRoutes, /await sha256\(stampImage\).*asset\.inkSha256/);
});

test("Executive Director controls expose light-blue default, original and custom ink", () => {
  assert.match(page, /DEFAULT_STAMP_INK/);
  assert.match(page, /value="light-blue">Light blue \(default\)/);
  assert.match(page, /value="original">Original colours/);
  assert.match(page, /value="custom">Custom/);
  assert.match(page, /Save ink setting/);
  assert.match(page, /recolorStampPixels/);
});
