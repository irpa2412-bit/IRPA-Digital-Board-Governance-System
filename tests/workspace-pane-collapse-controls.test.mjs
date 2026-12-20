import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/styles/portal-readability-standard.css", import.meta.url), "utf8");

test("workspace-wide pane controls are mounted in the protected shared application shell", () => {
  assert.match(app, /function WorkspacePaneCollapseControls\(\)/);
  assert.match(app, /<WorkspacePaneCollapseControls\s*\/>/);
  assert.match(app, /if\(e\.target\.closest\?\.\("\[data-irpa-pane-collapse-toggle\]"\)\)return/);
});

test("common titled portal panes are independently enhanced without replacing portal content", () => {
  assert.match(app, /const PANE_SELECTOR = "\.panel, \.module-panel, \.welcome-panel, section\[aria-labelledby\], section\[aria-label\]"/);
  assert.match(app, /querySelectorAll\(PANE_SELECTOR\)/);
  assert.match(app, /data-active-portal-content/);
  assert.match(app, /MutationObserver/);
  assert.match(app, /childList: true, subtree: true/);
  assert.doesNotMatch(app, /characterData: true/);
  assert.match(app, /requestAnimationFrame\(flushPendingPanes\)/);
  assert.match(app, /pane\.classList\.toggle\(COLLAPSED_CLASS, collapsed\)/);
  assert.match(app, /pane\.matches\(SKIP_SELECTOR\)/);
  assert.match(app, /"button"[\s\S]*"input"[\s\S]*"select"[\s\S]*"textarea"/);
});

test("controls preserve a readable semantic title and expose their expanded state", () => {
  assert.match(app, /setAttribute\("role", "heading"\)/);
  assert.match(app, /setAttribute\("aria-level", heading\.level\)/);
  assert.match(app, /setAttribute\("aria-controls", pane\.id\)/);
  assert.match(app, /setAttribute\("aria-expanded", String\(!collapsed\)\)/);
  assert.match(app, /setAttribute\("aria-hidden", String\(!collapsed\)\)/);
  assert.match(app, /child\.inert = true/);
  assert.match(app, /child\.inert = wasInert/);
  assert.match(app, /collapsed \? "EXPAND" : "COLLAPSE"/);
  assert.match(app, /aria-label/);
});

test("collapsed panes keep their title and a high-contrast, wrapping expand control", () => {
  assert.match(styles, /\.irpa-workspace-pane-collapsed > :not\(\.irpa-workspace-pane-collapse-bar\)/);
  assert.match(styles, /\.irpa-workspace-pane-collapse-title[\s\S]*?white-space:\s*normal/);
  assert.match(styles, /overflow-wrap:\s*anywhere/);
  assert.match(styles, /min-height:\s*44px/);
  assert.match(styles, /color:\s*#fff/i);
  assert.match(styles, /background(?:-color)?:\s*#123d2c/i);
  assert.match(styles, /@media\s*\(max-width:\s*600px\)/);
});
