import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const layoutCss = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
const styleStart = app.indexOf("const GLOBAL_WORKSPACE_SEARCH_STYLES = ");
const styleEnd = app.indexOf("\n\nfunction GlobalWorkspaceSearch", styleStart);
const styles = app.slice(styleStart, styleEnd);

test("global search is mounted in the shared authenticated workspace shell", () => {
  assert.ok(app.includes("function GlobalWorkspaceSearch("));
  assert.ok(app.includes("<GlobalWorkspaceSearch modules={modules} onNavigate={onNavigate}/>"));
  assert.ok(styleStart >= 0 && styleEnd > styleStart);
  assert.ok(app.includes("<style>{GLOBAL_WORKSPACE_SEARCH_STYLES}</style>"));
});

test("search suggestions are scoped to modules already available to the signed-in identity", () => {
  assert.ok(app.includes("for(const module of modules)"));
  assert.ok(app.includes("available.set(module"));
  assert.ok(app.includes("No matching portals or profile workspaces are available to this account"));
});

test("member, employee, board and administrative profile workspaces are discoverable", () => {
  for (const label of ["Member and Employee Profiles","Board Member Profiles","Administrative Profiles and Archives","Employee Payment Profiles"]) assert.ok(app.includes(label));
});

test("live suggestion roller supports accessible combobox, listbox and keyboard selection", () => {
  for (const token of ['role="combobox"','role="listbox"','role="option"','event.key==="ArrowDown"','event.key==="ArrowUp"','event.key==="Enter"','event.key==="Escape"']) assert.ok(app.includes(token), token);
});

test("search roller has responsive styling, visible focus and readable text", () => {
  assert.ok(styles.includes(".irpa-global-search-results"));
  assert.ok(styles.includes(":focus-within"));
  assert.ok(styles.includes("@media(max-width:760px)"));
});

test("search is mounted in the sticky global navigation bar between clock and selector", () => {
  const rollerStart = app.indexOf("function WebAppNavigationRoller(");
  const rollerEnd = app.indexOf("\n\nimport ", rollerStart);
  assert.ok(rollerStart >= 0 && rollerEnd > rollerStart, "Could not isolate the shared navigation roller component");
  const rollerMarkup = app.slice(rollerStart, rollerEnd);
  const search = rollerMarkup.indexOf("<GlobalWorkspaceSearch modules={modules} onNavigate={onNavigate}/>");
  const selector = rollerMarkup.indexOf('<select aria-label="Navigate to a sub-portal within the current portal"');
  assert.ok(search >= 0 && selector > search, "Search must remain between the live clock and portal selector");
  assert.ok(!rollerMarkup.includes("webapp-navigation-roller-kicker"));
  assert.ok(!rollerMarkup.includes("<strong>{label}</strong>"));
  assert.ok(app.includes("onClick={()=>choose(item)}"));
  assert.ok(app.includes('placeholder="Find a portal or profile..." aria-label="Find a portal or profile"'));
  assert.ok(!app.includes("SEARCH WORKSPACE · / OR CTRL+K"));
  assert.ok(styles.includes("min-width:180px;min-height:40px;flex:1 1 auto"));
  assert.ok(styles.includes("max-width:420px"));
  assert.ok(styles.includes("max-height:60vh;overflow-y:auto"));
  assert.ok(styles.includes('grid-template-areas:\\\"clock select\\\" \\\"search search\\\"'));
  assert.ok(styles.includes("overflow:visible!important"));
});

test("shared hero spans the content width independently of the compact search pane", () => {
  assert.ok(layoutCss.includes(".main-area>main.content-area"));
  assert.ok(styles.includes("width:100%!important"));
  assert.ok(styles.includes("max-width:none!important"));
  assert.ok(styles.includes("minmax(280px,360px)!important"));
  assert.ok(styles.includes("title weather authority"));
  assert.ok(styles.includes("grid-template-columns:minmax(0,1fr)!important"));
  const heroStart = app.indexOf('<div className="topbar-heading-row">');
  const heroEnd = app.indexOf("</header>", heroStart);
  assert.ok(!app.slice(heroStart,heroEnd).includes("<GlobalWorkspaceSearch"));
});

test("search supports global slash and Ctrl+K focus shortcuts", () => {
  assert.ok(app.includes('event.key==="/"'));
  assert.ok(app.includes('event.key.toLowerCase()==="k"'));
  assert.ok(app.includes("inputRef.current?.focus()"));
});
