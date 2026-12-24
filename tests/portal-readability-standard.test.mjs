import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../src/styles/portal-readability-standard.css", import.meta.url), "utf8");
const tokens = fs.readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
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

test("shared portal readability and information architecture styles load through existing application stylesheets", () => {
  assert.match(entry, /\.\/styles\/portal-readability-standard\.css/);
  assert.match(bootstrap, /import "\.\/styles\/tokens\.css";/);
  assert.match(tokens, /IRPA-DBGS shared portal presentation architecture/);
});
test("portal information identity panels remain visible while operational workspace panels remain collapsible", () => {
  for (const selector of [".welcome-panel", ".portal-information", ".portal-summary", ".portal-label", "[data-irpa-portal-info]"]) {
    assert.ok(entry.includes(selector), "Portal information selector missing: " + selector);
  }
  assert.match(entry, /const PANE_SELECTOR = "\.panel, \.module-panel, \.welcome-panel, section\[aria-labelledby\], section\[aria-label\]"/);
  assert.match(entry, /pane\.closest\(NEVER_COLLAPSE_PANE_SELECTOR\)/);
  assert.match(entry, /child\.matches\(KEEP_VISIBLE_CONTENT_SELECTOR\)/);
  assert.match(entry, /collapsed \? "EXPAND" : "COLLAPSE"/);
});
test("shared presentation defines distinct portal surfaces, readable copy, form controls and tables", () => {
  assert.ok(tokens.includes(".active-portal-content :is("), "Styles must cover portals without a nested .page wrapper.");
  for (const fragment of ["--irpa-ia-canvas", "--irpa-ia-surface", ".welcome-panel", ".panel", "table th", "table td", ":focus-visible"]) {
    assert.ok(tokens.includes(fragment), "Missing presentation contract: " + fragment);
  }
});
test("primary, muted, form, placeholder and action colour pairs meet WCAG AA", () => {
  const pairs = [
    ["#172b3b", "#edf2f6"],
    ["#465d6d", "#ffffff"],
    ["#17364d", "#ffffff"],
    ["#586d7b", "#ffffff"],
    ["#ffffff", "#075b9b"],
    ["#203e53", "#e7eff5"],
    ["#123d2c", "#ffffff"],
    ["#ffffff", "#155b3b"]
  ];
  for (const [foreground, background] of pairs) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must be at least 4.5:1`);
  }
});
test("collapse controls remain accessible and use visible high-contrast labels", () => {
  for (const fragment of [
    "function WorkspacePaneCollapseControls()",
    "<WorkspacePaneCollapseControls/>",
    "new MutationObserver",
    'setAttribute("aria-controls", pane.id)',
    'setAttribute("aria-expanded", String(!collapsed))',
    'collapsed ? "EXPAND" : "COLLAPSE"',
    "child.inert = true",
    "child.inert = previous.inert"
  ]) assert.ok(entry.includes(fragment), "Missing accessible collapse behavior: " + fragment);
  assert.match(css, /button\.irpa-workspace-pane-collapse-toggle/);
});
test("stat, identity and portal information cards survive when their parent operational panel is collapsed", () => {
  assert.match(entry, /KEEP_VISIBLE_CONTENT_SELECTOR/);
  assert.match(entry, /child\.classList\.add\(KEEP_VISIBLE_CLASS\)/);
  assert.match(tokens, /\.irpa-workspace-pane-collapsed > \.irpa-workspace-pane-keep-visible/);
});
test("portal labels and operational content are not hidden by a global always-expanded override", () => {
  assert.doesNotMatch(tokens, /\.irpa-workspace-pane-collapsed > :not\(\.irpa-workspace-pane-collapse-bar\)\s*\{[^}]*height:\s*auto/i);
  assert.doesNotMatch(entry, /characterData:\s*true/);
});
test("presentation layer does not alter authorization, routing, data or workflow logic", () => {
  assert.doesNotMatch(tokens, /firebase|firestore|localStorage|sessionStorage|onClick|onSubmit|pointer-events:\s*none/i);
});
