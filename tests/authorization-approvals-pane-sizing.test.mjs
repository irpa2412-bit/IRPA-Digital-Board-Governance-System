import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/pages/AuthorizationApprovals.jsx", import.meta.url), "utf8");

test("large Authorization & Approvals workspaces expose independent collapse and expand controls", () => {
  assert.match(source, /data-testid="authorization-approvals-pane"/);
  assert.match(source, /const\[collapsed,setCollapsed\]=useState\(\{\}\)/);
  assert.match(source, /const togglePane=id=>setCollapsed\(current=>\(\{\.\.\.current,\[id\]:!current\[id\]\}\)\)/);
  assert.match(source, /collapsed\[id\]\?"EXPAND":"COLLAPSE"/);
  assert.match(source, /aria-expanded=\{!collapsed\[id\]\}/);
  assert.match(source, /!collapsed\[id\]&&<div className="authorization-workspace-pane-content"/);
 feat/authorization-pane-collapse-expand-20261219
  for (const id of ["application-directory","authorization-inbox","finance-approvals","procurement-approvals","supporting-documents","new-request"]) {

  for (const id of ["authorization-inbox","finance-approvals","procurement-approvals","supporting-documents","new-request"]) {
 main
    assert.match(source, new RegExp(`pane\\("${id}"`));
  }
});

test("shrink and width-resize controls are removed; panes remain full-width and responsive", () => {
  assert.doesNotMatch(source, /Shrink portal pane|− Shrink|shrinkPane|paneWidth|Pane width:/i);
  assert.doesNotMatch(source, /aria-label="Reset portal pane width"/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-workspace-pane/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-workspace-pane-header button/);
  assert.match(source, /max-width:min\(100%,1440px\)/);
 feat/authorization-pane-collapse-expand-20261219

  assert.doesNotMatch(source, /application-directory|ORGANIZATIONAL_APPLICATIONS|ORGANIZATIONAL_WORKSPACE_LAYOUT|STAFF_SELF_SERVICE_EXCLUSIONS|organizational-workspace-grid/);
 main
  assert.doesNotMatch(source, /(^|\n)\s*(body|#root|\.app-shell)\s*\{/);
});
