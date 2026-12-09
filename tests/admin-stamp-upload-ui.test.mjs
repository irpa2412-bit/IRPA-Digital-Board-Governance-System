import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../src/pages/AdministrativeProfiles.jsx", import.meta.url), "utf8");
const gatewayRoutes = await readFile(new URL("../drive-gateway/src/stampProfileRoutes.mjs", import.meta.url), "utf8");
const dispatchPolicy = await readFile(new URL("../drive-gateway/src/esignPathPolicy.mjs", import.meta.url), "utf8");

test("Executive Director stamp upload uses the registered Gateway route and reports progress", () => {
  assert.match(page, /stampApi\("upload-stamp-image"/);
  assert.match(gatewayRoutes, /\["\\/api\\/admin-profile\\/upload-stamp-image", "upload"\]/);
  assert.ok(dispatchPolicy.includes("upload-stamp-image") && dispatchPolicy.includes("disable-stamp-image") && dispatchPolicy.includes("stamp-image") && dispatchPolicy.includes("remove-stamp-image"));
  assert.match(page, /\/api\/admin-profile\/"\+action/);
  assert.match(page, /Uploading stamp image…/);
  assert.match(page, /stampBusy\?\(stampFile\?"Uploading…"/);
});

test("successful stamp upload refreshes stored status and preview", () => {
  assert.match(page, /await loadStampImage\(\)/);
  assert.match(page, /Stamp image uploaded, stored and enabled\. Preview refreshed\./);
  assert.match(page, /setStampExists\(true\)/);
  assert.match(page, /setStampPreview\(old=>/);
});

test("stamp upload exposes missing, expired, and server-refused authentication errors", () => {
  assert.match(page, /Authentication is missing\. Sign in again/);
  assert.match(page, /authentication token could not be refreshed/);
  assert.match(page, /failure\.error\|\|failure\.message/);
  assert.match(page, /setStampError\(error\?\.message/);
});
