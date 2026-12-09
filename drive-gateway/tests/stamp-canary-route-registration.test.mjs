import test from "node:test";
import assert from "node:assert/strict";
import { isEsignPath } from "../src/esignPathPolicy.mjs";

// Keep this list aligned with every Gateway path used by
// scripts/stamp-production-canary.cjs. /health and Cloudflare's API are
// handled outside the e-sign router; all /api paths below must reach it.
test("every production stamp canary Gateway route is admitted by the route registry", () => {
  const routes = [
    ["/api/documents", "POST"],
    ["/api/documents/DOC-STAMP-CANARY-PDF/stamp", "POST"],
    ["/api/documents/DOC-STAMP-CANARY-PDF/remove-stamp", "POST"],
    ["/api/documents/DOC-STAMP-CANARY-PDF/cleanup-fixture", "POST"],
    ["/api/admin-profile/upload-stamp-image", "POST"],
    ["/api/admin-profile/disable-stamp-image", "POST"],
    ["/api/admin-profile/stamp-image", "GET"],
    ["/api/admin-profile/remove-stamp-image", "POST"]
  ];
  for (const [path, method] of routes) {
    assert.equal(isEsignPath(path), true, method + " " + path + " must reach the e-sign router");
  }
});
