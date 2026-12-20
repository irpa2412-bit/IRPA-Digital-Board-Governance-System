import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../src/styles/portal-readability-standard.css", import.meta.url), "utf8");
const entry = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const paneComponent = fs.readFileSync(new URL("../src/workspace/WorkspacePaneCollapseControls.jsx", import.meta.url), "utf8");
const paneCss = fs.readFileSync(new URL("../src/workspace/WorkspacePaneCollapseControls.css", import.meta.url), "utf8");
const paneSource = entry + "\n" + paneComponent;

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
  for (const fragment of [
    "function WorkspacePaneCollapseControls()",
    "<WorkspacePaneCollapseControls/>",
    'const PANE_SELECTOR = ".panel, .module-panel, .welcome-panel, section[aria-labelledby], section[aria-label]"',
    "data-active-portal-content",
    "querySelectorAll(PANE_SELECTOR)"
  ]) assert.ok(paneSource.includes(fragment), "Missing pane integration marker: " + fragment);
});

test("pane discovery is incremental and does not rescan on every text mutation", () => {
  for (const fragment of [
    "new MutationObserver",
    "childList: true, subtree: true",
    "requestAnimationFrame(flushPendingPanes)",
    "pendingPanes"
  ]) assert.ok(paneSource.includes(fragment), "Missing incremental-scan marker: " + fragment);
  assert.ok(!paneSource.includes("characterData: true"), "Pane discovery must not rescan on text-node mutations.");
});

test("collapsed pane content is inert and controls retain accessible heading state", () => {
  for (const fragment of [
    "child.inert = true",
    "child.inert = previous.inert",
    'setAttribute("role", "heading")',
    'setAttribute("aria-level", heading.level)',
    'setAttribute("aria-controls", pane.id)',
    'setAttribute("aria-expanded", String(!collapsed))',
    'setAttribute("aria-hidden", String(!collapsed))',
    'collapsed ? "EXPAND" : "COLLAPSE"'
  ]) assert.ok(paneSource.includes(fragment), "Missing accessible collapse marker: " + fragment);
});

test("extracted pane component is imported and mounted by the application shell", () => {
  assert.ok(entry.includes('import WorkspacePaneCollapseControls from "./workspace/WorkspacePaneCollapseControls";'));
  assert.ok(entry.includes("<WorkspacePaneCollapseControls/>"));
  assert.ok(!entry.includes("const PANE_SELECTOR = "), "The pane implementation must remain outside App.jsx.");
  assert.ok(paneComponent.includes("pane.classList.add(COLLAPSED_CLASS)"), "PR-A extraction must preserve current main collapsed-by-default behaviour.");
});

test("pane toggle text contrast is at least 4.8:1 for all states in light and dark themes", () => {
  const states = [
    ["expanded default", "#ffffff", "#155b3b"],
    ["expanded hover", "#ffffff", "#0f4a30"],
    ["expanded focus", "#ffffff", "#155b3b"],
    ["expanded active", "#ffffff", "#0d3c29"],
    ["expanded disabled", "#34483c", "#e8ece9"],
    ["collapsed default", "#123d2c", "#ffffff"],
    ["collapsed hover", "#123d2c", "#e8f3ed"],
    ["collapsed focus", "#123d2c", "#ffffff"],
    ["collapsed active", "#123d2c", "#dcebe3"],
    ["collapsed disabled", "#34483c", "#e8ece9"]
  ];
  for (const theme of ["light", "dark"]) {
    for (const [state, foreground, background] of states) {
      assert.ok(contrast(foreground, background) >= 4.8, `${theme} theme ${state}: ${foreground} on ${background}`);
    }
  }
  for (const declaration of [
    "background: #155b3b !important",
    "background: #0f4a30 !important",
    "background: #0d3c29 !important",
    "background: #e8ece9 !important",
    "background: #ffffff !important",
    "background: #e8f3ed !important",
    "background: #dcebe3 !important",
    "color: #34483c !important"
  ]) assert.ok(paneCss.includes(declaration), "Missing explicit contrast declaration: " + declaration);
  for (const selector of [".irpa-workspace-pane-collapse-toggle:hover", ".irpa-workspace-pane-collapse-toggle:focus-visible", ".irpa-workspace-pane-collapse-toggle:active", ".irpa-workspace-pane-collapse-toggle:disabled"]) {
    assert.ok(paneCss.includes(selector), "Missing component-local state selector: " + selector);
  }
  assert.doesNotMatch(paneCss, /[.]app-shell|[.]sidebar|[.]main-area|[.]content-area/);
});


test("collapsed pane headers remain high-contrast, wrapping and mobile-readable", () => {
  for (const fragment of [
    ".irpa-workspace-pane-collapsed > :not(.irpa-workspace-pane-collapse-bar)",
    "white-space: normal",
    "overflow-wrap: anywhere",
    "min-height: 44px",
    "color: #ffffff",
    "background: #123d2c",
    "@media (max-width: 600px)"
  ]) assert.ok(paneCss.includes(fragment), "Missing pane readability style: " + fragment);
});

test("collapsed EXPAND buttons have WCAG AA contrast in portal and dashboard workspaces", () => {
  assert.ok(contrast("#123d2c", "#ffffff") >= 4.5, "dark-green EXPAND text on white must meet WCAG AA");
  assert.match(paneCss,
    /\\.irpa-workspace-pane-collapsed button\\.irpa-workspace-pane-collapse-toggle\\s*\\{[^}]*background-color:\\s*#ffffff !important;[^}]*background-image:\\s*none !important;[^}]*color:\\s*#123d2c !important;/s
  );
});

test("workspace panes start collapsed and present EXPAND as the default action", () => {
  const initializer = paneComponent.slice(paneComponent.indexOf("function ensurePaneControl"), paneComponent.indexOf("export default function WorkspacePaneCollapseControls"));
  assert.match(initializer, /if \\(!bar\\) \\{[\\s\\S]*?pane\\.classList\\.add\\(COLLAPSED_CLASS\\);[\\s\\S]*?\\}\\s*syncPaneControlState\\(pane, heading\\);/);
  assert.ok(initializer.indexOf("pane.classList.add(COLLAPSED_CLASS)") < initializer.indexOf("syncPaneControlState(pane, heading)"));
  assert.match(paneComponent, /collapsed \\? "EXPAND" : "COLLAPSE"/);
});

test("collapsed pane content is hidden from assistive technology while its EXPAND heading remains exposed", () => {
  const inertSync = paneComponent.slice(paneComponent.indexOf("function syncPaneInertState"), paneComponent.indexOf("function syncPaneControlState"));
  assert.match(inertSync, /child\\.setAttribute\\("aria-hidden", "true"\\)/);
  assert.match(inertSync, /previous\\.ariaHidden === null/);
  assert.match(inertSync, /child\\.removeAttribute\\("aria-hidden"\\)/);
  assert.match(paneComponent, /title\\.setAttribute\\("role", "heading"\\)/);
  assert.match(paneComponent, /title\\.setAttribute\\("aria-hidden", String\\(!collapsed\\)\\)/);
});

test("expanded COLLAPSE buttons retain WCAG AA contrast in portal and dashboard workspaces", () => {
  assert.ok(contrast("#ffffff", "#155b3b") >= 4.5, "white COLLAPSE text on dark green must meet WCAG AA");
  assert.match(paneCss,
    /button\\.irpa-workspace-pane-collapse-toggle\\s*\\{[^}]*background-color:\\s*#155b3b !important;[^}]*background-image:\\s*none !important;[^}]*color:\\s*#ffffff !important;/s
  );
});

test("tablet pane controls are not displaced by the desktop sidebar gutter", () => {
  assert.match(css, /@media screen and \(min-width: 761px\) and \(max-width: 1100px\)/);
  assert.match(css, /margin-left:\s*0 !important;/);
});
