import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../src/pages/AdministrativeProfiles.jsx", import.meta.url), "utf8");
const gatewayRoutes = await readFile(new URL("../drive-gateway/src/stampProfileRoutes.mjs", import.meta.url), "utf8");
const dispatchPolicy = await readFile(new URL("../drive-gateway/src/esignPathPolicy.mjs", import.meta.url), "utf8");

test("Executive Director stamp upload uses the registered Gateway route and reports progress", () => {
  assert.match(page, /stampApi\("upload-stamp-image"/);
  assert.ok(gatewayRoutes.includes('["/api/admin-profile/upload-stamp-image", "upload"]'));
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

test("stamp diagnostics are hidden on load and after successful upload", () => {
  assert.doesNotMatch(page, /Stamp diagnostics|diagnosticId|authorizationHeaderSent|Temporary Executive Director diagnostics|Diagnostics copied|>Copy</);
  assert.doesNotMatch(page, /navigator\\.clipboard|JSON\\.stringify\\(stampDiagnostics/);
  assert.match(page, /stampError&&<details className="stamp-technical-details"/);
  assert.match(page, /<summary>Show technical details<\\/summary>/);
  assert.match(page, /stampError&&<div style=\\{\\{marginTop:8\\}\\}>/);
  assert.match(page, /onClick=\\{\\(\\)=>setStampTroubleshooting\\(value=>!value\\)\\}/);
  assert.match(page, /setStampDiagnostics\\(items=>\\[...items,base\\]\\.slice\\(-20\\)\\)/);
  assert.match(page, /outcome:response\\.ok\\?"Request completed successfully":"Request was refused by the server"/);
});

test("stored status and successful upload share the enabled state", () => {
  assert.match(page, /<strong>\\{stampExists\\?\\(stampEnabled\\?"Enabled":"Disabled"\\):"No stored image"\\}\\<\\/strong>/);
  assert.match(page, /setStampEnabled\\(true\\);\\s*setStampMessage\\("Stamp image uploaded, stored and enabled\\. Preview refreshed\\."\\)/);
  assert.match(page, /setStampEnabled\\(response\\.headers\\.get\\("x-irpa-stamp-enabled"\\)==="true"\\)/);
});
