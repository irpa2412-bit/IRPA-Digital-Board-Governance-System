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
  for (const id of ["authorization-inbox","general-requests-authorisations","finance-approvals","procurement-approvals","new-request"]) {
    assert.match(source, new RegExp(`pane\\("${id}"`));
  }
  assert.doesNotMatch(source, /pane\("form-template-authorisation"/, "form template review and use approval now live in Administrative Profiles");
  assert.doesNotMatch(source, /pane\("supporting-documents"/, "supporting documents now live inside General Requests, not a separate portal pane");
});

 fix/authorization-pane-mobile-collapse-controls
test("pane sizing stays isolated and collapse controls remain usable on mobile", () => {
  assert.match(source, /\.authorization-approvals-portal \{/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-approvals-sizing-controls/);
  assert.match(source, /@media \(max-width: 700px\)[\s\S]*\.authorization-approvals-sizing-controls[\s\S]*min-height: 44px/);
  assert.doesNotMatch(source, /\.authorization-approvals-sizing-controls\s*\{\s*display:\s*none/);
  assert.doesNotMatch(source, /width:\s*100%\s*!important/);

test("shrink and width-resize controls are removed; panes remain full-width and responsive", () => {
  assert.doesNotMatch(source, /Shrink portal pane|− Shrink|shrinkPane|paneWidth|Pane width:/i);
  assert.doesNotMatch(source, /aria-label="Reset portal pane width"/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-workspace-pane/);
  assert.match(source, /\.authorization-approvals-portal \.authorization-workspace-pane-header button/);
  assert.match(source, /max-width:min\(100%,1440px\)/);
  assert.doesNotMatch(source, /application-directory|ORGANIZATIONAL_APPLICATIONS|ORGANIZATIONAL_WORKSPACE_LAYOUT|STAFF_SELF_SERVICE_EXCLUSIONS|organizational-workspace-grid/);
 main
  assert.doesNotMatch(source, /(^|\n)\s*(body|#root|\.app-shell)\s*\{/);
});
