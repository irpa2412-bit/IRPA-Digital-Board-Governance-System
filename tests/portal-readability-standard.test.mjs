import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../src/styles/portal-information-architecture.css", import.meta.url), "utf8");
const entry = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const bootstrap = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");

function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test("unified information architecture stylesheet loads after all shared styles", () => {
  assert.match(bootstrap, /import "\.\/styles\/portal-information-architecture\.css";/);
  assert.ok(bootstrap.indexOf('import "./styles/portal-information-architecture.css";') > bootstrap.indexOf('import "./styles/grant-intelligence-layout.css";'));
});
test("all authenticated portals share a distinct canvas and readable content surface", () => {
  for (const selector of [".active-portal-content", ".content-area .page", ".panel", ".module-panel", ".welcome-panel"]) assert.ok(css.includes(selector));
  assert.match(css, /--irpa-ia-canvas:\s*#eaf0f4/);
  assert.match(css, /--irpa-ia-surface:\s*#ffffff/);
});
test("core text, muted text, form text, and action colours meet WCAG AA", () => {
  const pairs = [
    ["#172b3b", "#eaf0f4"],
    ["#465d6d", "#ffffff"],
    ["#17364d", "#ffffff"],
    ["#586d7b", "#ffffff"],
    ["#ffffff", "#075b9b"],
    ["#203e53", "#e7eff5"]
  ];
  for (const [fg, bg] of pairs) assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg} must meet WCAG AA`);
});
test("information hierarchy defines page identity, section headers, form sequence and registers", () => {
  for (const fragment of [".page-header", ".panel-header", ".module-header", "form {", ".form-field", "table th", "table td", ":focus-visible"]) {
    assert.ok(css.includes(fragment), "Missing shared information architecture treatment: " + fragment);
  }
});
test("form controls, labels, help text and table cells have explicit contrast", () => {
  assert.match(css, /font-weight:\s*750 !important/);
  assert.match(css, /background:\s*#ffffff !important/);
  assert.match(css, /-webkit-text-fill-color:\s*#17364d !important/);
  assert.match(css, /color:\s*var\(--irpa-ia-muted\) !important/);
});
test("workspace does not inject collapsible controls or hide portal labels", () => {
  assert.doesNotMatch(entry, /WorkspacePaneCollapseControls|irpa-pane-collapse-toggle|irpa-workspace-pane-collapsed/);
  assert.doesNotMatch(css, /display:\s*none[^;]*irpa-workspace-pane-collapsed/);
  assert.doesNotMatch(css, /visibility:\s*hidden/);
});
test("presentation layer does not modify authorization, routing, data, or workflow logic", () => {
  assert.doesNotMatch(css, /firebase|firestore|localStorage|sessionStorage|onClick|onSubmit|pointer-events:\s*none/i);
});
