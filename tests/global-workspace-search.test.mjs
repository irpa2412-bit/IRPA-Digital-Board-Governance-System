import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const stylesMatch = app.match(/const GLOBAL_WORKSPACE_SEARCH_STYLES = ("(?:\\.|[^"\\])*");/);
const styles = stylesMatch ? JSON.parse(stylesMatch[1]) : "";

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
  assert.ok(stylesMatch, "shared search styles are not embedded in the approved application shell");
  assert.match(styles, /\.irpa-global-search-results/);
  assert.match(styles, /:focus-within/);
  assert.match(styles, /@media\(max-width:760px\)/);
  assert.doesNotMatch(styles, /font-size:\s*(?:[0-9]|1[01])px/);
});

test("search is placed in the persistent blue top header, outside the weather/dashboard heading row", () => {
  const mount = app.indexOf('<div className="topbar-search-row"><GlobalWorkspaceSearch');
  const heading = app.indexOf('<div className="topbar-heading-row">', mount);
  assert.ok(mount >= 0 && heading > mount, "search must be a sibling row before the title/weather row");
  assert.match(app, /\.topbar-search-row/);
  assert.match(styles, /color:#e8f4ff/);
  assert.match(styles, /\.irpa-global-search-mobile-toggle/);
  assert.doesNotMatch(app.slice(heading, app.indexOf('</header>', heading)), /<GlobalWorkspaceSearch/);
});

test("search supports global slash and Ctrl+K focus shortcuts", () => {
  assert.match(app, /event\.key==="\/"[^\n]*editing/);
  assert.match(app, /event\.key\.toLowerCase\(\)==="k"/);
  assert.match(app, /inputRef\.current\?\.focus\(\)/);
});
