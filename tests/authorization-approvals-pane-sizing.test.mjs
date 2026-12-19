import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/pages/AuthorizationApprovals.jsx", import.meta.url), "utf8");

test("Authorization & Approvals pane exposes collapse, expand and reset controls", () => {
  assert.match(source, /data-testid="authorization-approvals-pane"/);
  assert.match(source, /useState\(100\)/);
  assert.match(source, /const collapsePane=\(\)=>setPaneWidth\(60\)/);
  assert.match(source, /const expandPane=\(\)=>setPaneWidth\(100\)/);
  assert.match(source, /aria-label="Collapse portal pane"/);
  assert.match(source, /aria-label="Expand portal pane"/);
  assert.match(source, /aria-label="Reset portal pane width"/);
  assert.match(source, /Pane width: \{paneWidth\}%/);
});

test("pane sizing stays isolated and collapse controls remain usable on mobile", () => {
  assert.match(source, /\.authorization-approvals-portal \{/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-approvals-sizing-controls/);
  assert.match(source, /@media \(max-width: 700px\)[\s\S]*\.authorization-approvals-sizing-controls[\s\S]*min-height: 44px/);
  assert.doesNotMatch(source, /\.authorization-approvals-sizing-controls\s*\{\s*display:\s*none/);
  assert.doesNotMatch(source, /width:\s*100%\s*!important/);
  assert.doesNotMatch(source, /(^|\n)\s*(body|#root|\.app-shell)\s*\{/);
});
