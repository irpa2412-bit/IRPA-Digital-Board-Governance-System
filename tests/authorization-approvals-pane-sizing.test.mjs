import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/pages/AuthorizationApprovals.jsx", import.meta.url), "utf8");

test("Authorization & Approvals pane exposes bounded shrink, expand and reset controls", () => {
  assert.match(source, /data-testid="authorization-approvals-pane"/);
  assert.match(source, /useState\(100\)/);
  assert.match(source, /Math\.max\(76,width-12\)/);
  assert.match(source, /Math\.min\(100,width\+12\)/);
  assert.match(source, /aria-label="Shrink portal pane"/);
  assert.match(source, /aria-label="Expand portal pane"/);
  assert.match(source, /aria-label="Reset portal pane width"/);
  assert.match(source, /Pane width: \{paneWidth\}%/);
});

test("pane sizing stays isolated to Authorization & Approvals and remains full width on mobile", () => {
  assert.match(source, /\.authorization-approvals-portal \{/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-approvals-sizing-controls/);
  assert.match(source, /@media \(max-width: 700px\)\s*\{\s*\.authorization-approvals-portal\s*\{\s*width: 100% !important;/);
  assert.doesNotMatch(source, /(^|\n)\s*(body|#root|\.app-shell)\s*\{/);
});
