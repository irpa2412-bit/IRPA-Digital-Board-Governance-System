import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const heroCss = readFileSync(new URL("../src/styles/shared-header-hero.css", import.meta.url), "utf8");
const layoutCss = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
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

test("search is mounted inside the shared sticky title pane below the PWA status/install strip", () => {
  const heading = app.indexOf('<div className="topbar-heading-row">');
  const search = app.indexOf('<GlobalWorkspaceSearch modules={modules} onNavigate={requestDataGate}/>', heading);
  const authority = app.indexOf('<div className="topbar-access-category">', heading);
  assert.ok(heading >= 0 && search > heading && authority > search, "search must be inside the shared title pane after the title and before access metadata");
  assert.doesNotMatch(app, /topbar-search-row/);
  assert.match(styles, /position:sticky!important;top:0!important;z-index:12000!important/);
  assert.match(styles, /overflow:visible!important/);
  assert.match(styles, /width:100%!important;max-width:none!important/);
  assert.match(styles, /grid-template-areas:"title weather authority" "search search search"/);
  assert.match(styles, /irpa-global-search\{grid-area:search;display:flex;justify-self:start;align-self:start;width:min\(100%,380px\);max-width:380px/);
  assert.doesNotMatch(styles, /grid-template-columns:minmax\(180px,1fr\) minmax\(280px,360px\)/);
  assert.match(styles, /grid-template-areas:"title" "authority" "weather" "search"/);
  assert.match(styles, /irpa-global-search-results\{z-index:13000/);
});

test("shared hero spans the content width independently of the compact search pane", () => {
  assert.match(heroCss, /header\\.topbar\\{[^}]*width:100%!important;max-width:none!important/s);
  assert.match(heroCss, /topbar-heading-row\\{[^}]*grid-template-columns:minmax\\(150px,\\.75fr\\) minmax\\(0,1\\.7fr\\) minmax\\(280px,360px\\)!important/s);
  assert.match(layoutCss, /\\.main-area>main\\.content-area[^}]*width:100%/s);
  assert.match(styles, /header\\.topbar\\{[^}]*width:100%!important;max-width:none!important/s);
  assert.match(styles, /topbar-heading-row[^}]*grid-template-areas:"title weather authority" "search search search"/s);
  assert.match(styles, /irpa-global-search\\{[^}]*max-width:380px/);
  assert.match(styles, /@media\\(max-width:760px\\)[^]*grid-template-columns:minmax\\(0,1fr\\)!important;grid-template-areas:"title" "authority" "weather" "search"/);
  assert.doesNotMatch(styles, /topbar-heading-row[^}]*grid-template-columns:minmax\\(180px,1fr\\)/);
});
 
test("search supports global slash and Ctrl+K focus shortcuts", () => {
  assert.match(app, /event\.key==="\/"[^\n]*editing/);
  assert.match(app, /event\.key\.toLowerCase\(\)==="k"/);
  assert.match(app, /inputRef\.current\?\.focus\(\)/);
});
