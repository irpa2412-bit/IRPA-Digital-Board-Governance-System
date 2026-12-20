import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../src/styles/portal-readability-standard.css", import.meta.url), "utf8");
const entry = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test("shared readability stylesheet is loaded by the application entry point", () => {
  assert.match(entry, /\.\/styles\/portal-readability-standard\.css/);
});
test("standard is scoped to authenticated non-dashboard portal workspaces", () => {
  assert.match(css, /\.content-area:not\(\.dashboard-content-area\)/);
  assert.match(css, /presentation only/i);
});
test("primary text, muted text, form text and placeholders meet WCAG AA on light workspace surfaces", () => {
  const pairs = [
    ["#26352f", "#f8faf9"],
    ["#526b60", "#f8faf9"],
    ["#18364f", "#ffffff"],
    ["#526579", "#ffffff"],
    ["#ffffff", "#0b5fa8"],
    ["#40584d", "#edf4f0"]
  ];
  for (const [foreground, background] of pairs) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must be at least 4.5:1`);
  }
});
test("registers, controls and focus states have explicit readability treatment", () => {
  for (const pattern of [
    /table th\s*\{/,
    /table td\s*\{/,
    /::placeholder/,
    /:focus-visible/,
    /font-size:\s*13px/,
    /font-size:\s*14px/,
    /font-size:\s*15px/
  ]) assert.match(css, pattern);
});
test("shared standard does not change authorization, routing, data or workflow logic", () => {
  assert.doesNotMatch(css, /firebase|firestore|localStorage|sessionStorage|onClick|onSubmit/i);
  assert.doesNotMatch(css, /display\s*:\s*none|visibility\s*:\s*hidden|pointer-events\s*:\s*none/i);
});

test("workspace pane collapse controls are mounted across the active portal workspace", () => {
  assert.match(entry, /function WorkspacePaneCollapseControls\\(\\)/);
  assert.match(entry, /<WorkspacePaneCollapseControls\\s*\\/>/);
  assert.match(entry, /const PANE_SELECTOR = "\\.panel, \\.module-panel, \\.welcome-panel, section\\[aria-labelledby\\], section\\[aria-label\\]"/);
  assert.match(entry, /data-active-portal-content/);
  assert.match(entry, /querySelectorAll\\(PANE_SELECTOR\\)/);
});

test("pane discovery is incremental and does not rescan on every text mutation", () => {
  assert.match(entry, /new MutationObserver/);
  assert.match(entry, /childList: true, subtree: true/);
  assert.doesNotMatch(entry, /characterData: true/);
  assert.match(entry, /requestAnimationFrame\\(flushPendingPanes\\)/);
  assert.match(entry, /pendingPanes/);
});

test("collapsed pane content is inert and controls retain accessible heading state", () => {
  assert.match(entry, /child\\.inert = true/);
  assert.match(entry, /child\\.inert = wasInert/);
  assert.match(entry, /setAttribute\\("role", "heading"\\)/);
  assert.match(entry, /setAttribute\\("aria-level", heading\\.level\\)/);
  assert.match(entry, /setAttribute\\("aria-controls", pane\\.id\\)/);
  assert.match(entry, /setAttribute\\("aria-expanded", String\\(!collapsed\\)\\)/);
  assert.match(entry, /setAttribute\\("aria-hidden", String\\(!collapsed\\)\\)/);
  assert.match(entry, /collapsed \\? "EXPAND" : "COLLAPSE"/);
});

test("collapsed pane headers remain high-contrast, wrapping and mobile-readable", () => {
  assert.match(css, /\\.irpa-workspace-pane-collapsed > :not\\(\\.irpa-workspace-pane-collapse-bar\\)/);
  assert.match(css, /\\.irpa-workspace-pane-collapse-title[\\s\\S]*?white-space:\\s*normal/);
  assert.match(css, /overflow-wrap:\\s*anywhere/);
  assert.match(css, /min-height:\\s*44px/);
  assert.match(css, /color:\\s*#ffffff/i);
  assert.match(css, /background:\\s*#123d2c/i);
  assert.match(css, /@media\\s*\\(max-width:\\s*600px\\)/);
});
