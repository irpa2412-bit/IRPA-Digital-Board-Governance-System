import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const layoutCss = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
const heroCss = readFileSync(new URL("../src/styles/shared-header-hero.css", import.meta.url), "utf8");
const styleSource = app.slice(app.indexOf("const GLOBAL_WORKSPACE_SEARCH_STYLES = "), app.indexOf("\n\nfunction GlobalWorkspaceSearch"));
const styles = [...styleSource.matchAll(/"((?:\\.|[^"\\])*)"/g)].map(match => JSON.parse("\"" + match[1] + "\"")).join("");

test("global search is mounted in the shared authenticated workspace shell", () => {
  assert.match(app, /function GlobalWorkspaceSearch\(/);
  assert.match(app, /<GlobalWorkspaceSearch modules=\{modules\} onNavigate=\{requestDataGate\}\/>/);
  assert.match(app, /const GLOBAL_WORKSPACE_SEARCH_STYLES =/);
  assert.match(app, /<style>\{GLOBAL_WORKSPACE_SEARCH_STYLES\}<\/style>/);
});

test("search suggestions are scoped to modules already available to the signed-in identity", () => {
  assert.match(app, /for\(const module of modules\)/);
  assert.match(app, /available\.set\(module/);
  assert.match(app, /No matching portals or profile workspaces are available to this account/);
});

test("member, employee, board and administrative profile workspaces are discoverable", () => {
  for (const label of [
    "Member and Employee Profiles",
    "Board Member Profiles",
    "Administrative Profiles and Archives",
    "Employee Payment Profiles"
  ]) assert.ok(app.includes(label), "missing profile shortcut: " + label);
});

test("live suggestion roller supports accessible combobox, listbox and keyboard selection", () => {
  assert.match(app, /role="combobox"/);
  assert.match(app, /role="listbox"/);
  assert.match(app, /role="option"/);
  assert.match(app, /event\.key==="ArrowDown"/);
  assert.match(app, /event\.key==="ArrowUp"/);
  assert.match(app, /event\.key==="Enter"/);
  assert.match(app, /event\.key==="Escape"/);
});

test("search roller has responsive styling, visible focus and readable text", () => {
  assert.ok(styleSource.length > 0, "shared search styles are not embedded in the approved application shell");
  assert.match(styles, /\.irpa-global-search-results/);
  assert.match(styles, /:focus-within/);
  assert.match(styles, /@media\(max-width:760px\)/);
  assert.doesNotMatch(styles, /font-size:\s*(?:[0-9]|1[01])px/);
});

test("search is mounted in the sticky global navigation bar between clock and selector", () => {
  const roller = app.indexOf('className="desktop-webapp-navigation-roller"');
  const search = app.indexOf('<GlobalWorkspaceSearch modules={modules} onNavigate={onNavigate}/>', roller);
  const selector = app.indexOf('<select aria-label="Navigate to a sub-portal within the current portal"', roller);
  assert.ok(roller >= 0 && search > roller && selector > search);
  assert.ok(app.includes('placeholder="Find a portal or profile..." aria-label="Find a portal or profile"'));
  assert.ok(!app.includes("SEARCH WORKSPACE · / OR CTRL+K"));
  assert.ok(styles.includes("min-width:180px;min-height:40px;flex:1 1 auto"));
  assert.ok(styles.includes("max-width:420px"));
  assert.ok(styles.includes("max-height:60vh;overflow-y:auto"));
  assert.ok(styles.includes('grid-template-areas:"clock select" "search search"'));
  assert.ok(styles.includes("overflow:visible!important"));
});
test("shared hero spans the content width independently of the compact search pane", () => {
  assert.ok(layoutCss.includes(".main-area>main.content-area{order:2") || layoutCss.includes(".main-area>main.content-area{order:3"));
  assert.ok(heroCss.includes("width:100%!important"));
  assert.ok(heroCss.includes("max-width:none!important"));
  assert.ok(heroCss.includes("minmax(280px,360px)!important"));
  assert.ok(heroCss.includes('grid-template-areas:"title weather authority"'));
  assert.ok(!app.slice(app.indexOf('<div className="topbar-heading-row">'), app.indexOf("</header>",app.indexOf('<div className="topbar-heading-row">'))).includes("<GlobalWorkspaceSearch"));
});
test("search supports global slash and Ctrl+K focus shortcuts", () => {
  assert.match(app, /event\.key==="\/"[^\n]*editing/);
  assert.match(app, /event\.key\.toLowerCase\(\)==="k"/);
  assert.match(app, /inputRef\.current\?\.focus\(\)/);
});
