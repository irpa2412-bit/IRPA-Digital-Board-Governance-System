import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("portal registry loads once per authenticated UID, not authority/admin changes", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /getDocs\(collection\(db,"portalDefinitions"\)\)[\s\S]*?\},\[user\?\.uid\]\)/);
  assert.doesNotMatch(app, /getDocs\(collection\(db,"portalDefinitions"\)\)[\s\S]*?\},\[user,\s*sessionAdministrator\]\)/);
});

test("portal outlet is protected by a recoverable error boundary", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /class PortalErrorBoundary extends React\.Component/);
  assert.match(app, /componentDidCatch\(error,info\)/);
  assert.match(app, /Back to Dashboard/);
  assert.match(app, /<PortalErrorBoundary key=\{active\} portal=\{active\}/);
});
