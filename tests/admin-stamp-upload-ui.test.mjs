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
  assert.ok(page.includes('/api/admin-profile/"+action'));
  assert.ok(page.includes("Uploading stamp image…"));
  assert.ok(page.includes('stampBusy?(stampFile?"Uploading…":'));
});

test("successful stamp upload never references an undefined upload variable", () => {
  const start = page.indexOf("async function manageStamp(action)");
  const end = page.indexOf("\n useEffect(()=>{if(isExecutive)loadStampImage()", start);
  assert.ok(start >= 0 && end > start, "manageStamp upload handler is present");
  const handler = page.slice(start, end);
  assert.ok(handler.includes("const refreshed=await loadStampImage()"));
  assert.doesNotMatch(handler, /uploadedFile/);
  assert.doesNotMatch(handler, /saveStampInk\(/);
  assert.ok(page.includes('if(response.headers.get("x-irpa-stamp-ink-saved")!=="true")'));
  assert.ok(page.includes('await stampApi("set-stamp-ink",{body:preview,contentType:"image/png"})'));
});

test("successful stamp upload refreshes stored status and preview", () => {
  assert.ok(page.includes("await loadStampImage()"));
  assert.ok(page.includes("Stamp image uploaded, stored and enabled. Preview refreshed."));
  assert.ok(page.includes("setStampExists(true)"));
  assert.ok(page.includes("setStampPreview(old=>"));
});

test("stamp upload exposes authentication failures without returning server payloads", () => {
  assert.ok(page.includes("Authentication is missing. Sign in again"));
  assert.ok(page.includes("authentication token could not be refreshed"));
  assert.ok(page.includes("Request was refused by the server"));
  assert.ok(page.includes("setStampError(error?.message"));
});

test("diagnostic capture is hidden from normal render and stores only sanitised request metadata", () => {
  assert.doesNotMatch(page, /Stamp diagnostics|diagnosticId|authorizationHeaderSent|Temporary Executive Director diagnostics|Diagnostics copied|navigator\.clipboard/);
  assert.ok(page.includes("setStampDiagnostics(items=>[...items,base].slice(-20))"));
  assert.ok(page.includes('outcome:response.ok?"Request completed successfully":"Request was refused by the server"'));
  assert.ok(page.includes('stampError&&<details className="stamp-technical-details"'));
  assert.ok(page.includes("<summary>Show technical details</summary>"));
  assert.ok(page.includes("Troubleshooting"));
  assert.ok(page.includes("stampTroubleshooting&&<section"));
  assert.ok(page.includes("item.endpoint"));
  assert.ok(!page.includes("responseBody"));
  assert.ok(!page.includes("authorizationHeaderSent"));
});

test("stored stamp status uses the same enabled state set after upload and on load", () => {
  assert.ok(page.includes('<strong>{stampExists?(stampEnabled?"Enabled":"Disabled"):"No stored image"}</strong>'));
  assert.ok(page.includes('setStampEnabled(true);\n       setStampMessage("Stamp image uploaded, stored and enabled. Preview refreshed.")'));
  assert.ok(page.includes('setStampEnabled(response.headers.get("x-irpa-stamp-enabled")==="true")'));
});

test("browser can read the enabled field used by both the stamp label and document-stamping gate", async () => {
  const gatewayIndex = await readFile(new URL("../drive-gateway/src/index.js", import.meta.url), "utf8");
  const documentStampRoutes = await readFile(new URL("../drive-gateway/src/documentStampRoutes.mjs", import.meta.url), "utf8");
  const exposedHeaders = (gatewayIndex.match(/"Access-Control-Expose-Headers": "([^"]+)"/)?.[1] || "").toLowerCase().split(",").map(header => header.trim());
  assert.ok(exposedHeaders.includes("x-irpa-stamp-enabled"), "CORS keeps the stamp enabled response header exposed");
  assert.ok(exposedHeaders.includes("x-irpa-stamp-sha256"), "CORS keeps the stamp digest response header exposed");
  assert.ok(page.includes('setStampEnabled(response.headers.get("x-irpa-stamp-enabled")==="true")'));
  assert.ok(page.includes('<strong>{stampExists?(stampEnabled?"Enabled":"Disabled"):"No stored image"}</strong>'));
  assert.match(gatewayRoutes, /x-irpa-stamp-enabled": current\.enabled === true \? "true" : "false"/);
  assert.match(documentStampRoutes, /const asset = await ctx\.meta\.get\("stampAssets", ASSET_ID\);[\s\S]*?asset\.enabled !== true/);
});
