import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../src/styles/portal-readability-standard.css", import.meta.url), "utf8");
const tokens = fs.readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
const bootstrap = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const entry = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const letterhead = fs.readFileSync(new URL("../public/assets/letterhead.svg", import.meta.url), "utf8");
const helper = fs.readFileSync(new URL("./browser/helpers/expand-workspace-panes.mjs", import.meta.url), "utf8");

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
  ]) assert.ok(entry.includes(fragment), "Missing pane integration marker: " + fragment);
});

test("pane discovery is incremental and does not rescan on every text mutation", () => {
  for (const fragment of [
    "new MutationObserver",
    "childList: true, subtree: true",
    "requestAnimationFrame(flushPendingPanes)",
    "pendingPanes"
  ]) assert.ok(entry.includes(fragment), "Missing incremental-scan marker: " + fragment);
  assert.ok(!entry.includes("characterData: true"), "Pane discovery must not rescan on text-node mutations.");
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
  ]) assert.ok(entry.includes(fragment), "Missing accessible collapse marker: " + fragment);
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
  ]) assert.ok(css.includes(fragment), "Missing pane readability style: " + fragment);
});

test("collapsed EXPAND buttons have WCAG AA contrast in portal and dashboard workspaces", () => {
  assert.ok(contrast("#123d2c", "#ffffff") >= 4.5, "dark-green EXPAND text on white must meet WCAG AA");
  assert.match(css,
    /#root \.app-shell :is\(\.content-area, \.dashboard-content-area\) \.irpa-workspace-pane-collapsed button\.irpa-workspace-pane-collapse-toggle\s*\{[^}]*background-color:\s*#ffffff !important;[^}]*background-image:\s*none !important;[^}]*color:\s*#123d2c !important;/s
  );
});

test("workspace panes start collapsed and present EXPAND as the default action", () => {
  const initializer = entry.slice(entry.indexOf("function ensurePaneControl"), entry.indexOf("function WorkspacePaneCollapseControls"));
  assert.match(initializer, /if \(!bar\) \{[\s\S]*?pane\.classList\.add\(COLLAPSED_CLASS\);[\s\S]*?\}\s*syncPaneControlState\(pane, heading\);/);
  assert.ok(initializer.indexOf("pane.classList.add(COLLAPSED_CLASS)") < initializer.indexOf("syncPaneControlState(pane, heading)"));
  assert.match(entry, /collapsed \? "EXPAND" : "COLLAPSE"/);
});

test("collapsed pane content is hidden from assistive technology while its EXPAND heading remains exposed", () => {
  const inertSync = entry.slice(entry.indexOf("function syncPaneInertState"), entry.indexOf("function syncPaneControlState"));
  assert.match(inertSync, /child\.setAttribute\("aria-hidden", "true"\)/);
  assert.match(inertSync, /previous\.ariaHidden === null/);
  assert.match(inertSync, /child\.removeAttribute\("aria-hidden"\)/);
  assert.match(entry, /title\.setAttribute\("role", "heading"\)/);
  assert.match(entry, /title\.setAttribute\("aria-hidden", String\(!collapsed\)\)/);
});


test("expanded COLLAPSE buttons retain WCAG AA contrast in portal and dashboard workspaces", () => {
  assert.ok(contrast("#ffffff", "#155b3b") >= 4.5, "white COLLAPSE text on dark green must meet WCAG AA");
  assert.match(css,
    /button\.irpa-workspace-pane-collapse-toggle\s*\{[^}]*background-color:\s*#155b3b !important;[^}]*background-image:\s*none !important;[^}]*color:\s*#ffffff !important;/s
  );
});

test("tablet pane controls are not displaced by the desktop sidebar gutter", () => {
  assert.match(css, /@media screen and \(min-width: 761px\) and \(max-width: 1100px\)/);
  assert.match(css, /margin-left:\s*0 !important;/);
});


test("shared portal information architecture styles are loaded through the existing application bootstrap", () => {
  assert.match(bootstrap, /import "\.\/styles\/tokens\.css";/);
  assert.match(tokens, /IRPA-DBGS shared portal presentation architecture/);
});

test("portal identity and descriptive information stay visible while operational panes remain collapsible", () => {
  for (const selector of [
    ".welcome-panel", ".portal-header", ".portal-intro", ".portal-information",
    ".portal-information-label", ".portal-info", ".portal-context", ".portal-summary",
    ".portal-description", ".portal-identity", ".portal-metadata", ".portal-overview",
    ".portal-label", "[data-irpa-portal-info]", "[data-irpa-keep-visible]"
  ]) assert.ok(entry.includes(selector), "Missing persistent information selector: " + selector);
  assert.match(entry, /pane\.closest\(NEVER_COLLAPSE_PANE_SELECTOR\)/);
  assert.match(entry, /child\.matches\(KEEP_VISIBLE_CONTENT_SELECTOR\)/);
  assert.match(entry, /child\.classList\.add\(KEEP_VISIBLE_CLASS\)/);
});

test("shared presentation covers portal content that has no nested page wrapper", () => {
  assert.ok(tokens.includes(".active-portal-content :is("));
  for (const fragment of [
    "--irpa-ia-canvas", "--irpa-ia-surface", ".welcome-panel", ".panel",
    "table th", "table td", "::placeholder", ":focus-visible"
  ]) assert.ok(tokens.includes(fragment), "Missing shared portal presentation rule: " + fragment);
});

test("new shared text, form, table and action colour pairs meet WCAG AA", () => {
  const pairs = [
    ["#172b3b", "#edf2f6"],
    ["#465d6d", "#ffffff"],
    ["#17364d", "#ffffff"],
    ["#586d7b", "#ffffff"],
    ["#ffffff", "#075b9b"],
    ["#203e53", "#e7eff5"],
    ["#123d2c", "#ffffff"],
    ["#ffffff", "#0f4a30"],
    ["#123d2c", "#dcefe3"],
    ["#ffffff", "#155b3b"]
  ];
  for (const [foreground, background] of pairs) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must be at least 4.5:1`);
  }
});

test("selected portal information cards remain visible within a collapsed operational pane", () => {
  assert.match(entry, /KEEP_VISIBLE_CONTENT_SELECTOR/);
  assert.match(tokens, /\.irpa-workspace-pane-collapsed > \.irpa-workspace-pane-keep-visible/);
});

test("the shared presentation layer does not change authorization, routing, storage or workflow behavior", () => {
  const presentationLayer = tokens.slice(tokens.indexOf("/* IRPA-DBGS shared portal presentation architecture."));
  assert.ok(presentationLayer.length > 0, "Shared presentation layer marker must exist.");
  assert.doesNotMatch(presentationLayer, /firebase|firestore|localStorage|sessionStorage|onClick|onSubmit|pointer-events:\s*none/i);
  assert.doesNotMatch(entry, /characterData:\\s*true/);
});


test("operational stat, identity, workflow-stage and record-detail cards are not exempted from parent collapse", () => {
  const keepVisible = entry.slice(
    entry.indexOf("const KEEP_VISIBLE_CONTENT_SELECTOR"),
    entry.indexOf("const NEVER_COLLAPSE_PANE_SELECTOR")
  );
  for (const selector of [".stat-card", ".identity-card", ".workflow-stage", ".record-details"]) {
    assert.ok(!keepVisible.includes(selector), "Operational card must collapse with its parent: " + selector);
  }
});


test("document output buttons retain readable contrast, touch targets and mobile stacking", () => {
  const output = fs.readFileSync(new URL("../src/documents/IrpaFormOutputActions.jsx", import.meta.url), "utf8");
  assert.match(output, /minHeight: 48/);
  assert.match(output, /background: "#155b3b"/);
  assert.match(output, /color: "#ffffff"/);
  assert.match(css, /html body #root \.app-shell \.active-portal-content \.irpa-form-output-actions > button\s*\{[^}]*min-height: 48px !important;[^}]*background: #155b3b !important;[^}]*color: #ffffff !important;/s);
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*?\.irpa-form-output-actions > button\s*\{[^}]*flex: 1 1 100%/);
});

test("entire workspace collapse ribbon toggles on pointer and keyboard interaction", () => {
  for (const fragment of [
    'bar.dataset.irpaPaneCollapseRibbon = "true"',
    'bar.setAttribute("role", "group")',
    'bar.setAttribute("aria-roledescription", "Workspace pane controls")',
    'bar.setAttribute("tabindex", "0")',
    'bar.setAttribute("aria-label", "Collapse or expand " + heading.text + " section")',
    'target?.closest("[data-irpa-pane-collapse-ribbon]")',
    'const activatePaneRibbon = (ribbon, event) =>',
    'event.key !== "Enter" && event.key !== " "',
    'appRoot.addEventListener("keydown", handleKeyDown)',
    'appRoot.removeEventListener("keydown", handleKeyDown)'
  ]) assert.ok(entry.includes(fragment), "Missing whole-ribbon interaction marker: " + fragment);
  assert.match(css, /\.irpa-workspace-pane-collapse-bar:hover/);
  assert.match(css, /\.irpa-workspace-pane-collapse-bar:focus-visible/);
  assert.match(css, /\.irpa-workspace-pane-collapse-bar\s*\{[^}]*scroll-margin-block-start: 190px/s);
});


test("Payment Sheet authorisation status and error text use theme-aware high-contrast tokens", () => {
  assert.match(css, /section\[data-testid="payment-sheet-authorisation-pane"\] h2\.payment-sheet-authorisation-heading \{[^}]*color: var\(--text, #f4f8f6\) !important/s);
  assert.match(css, /section\[data-testid="payment-sheet-authorisation-pane"\] :is\(p\[role="status"\], p\[role="alert"\]\) \{[^}]*color: var\(--text, #f4f8f6\) !important/s);
  assert.match(css, /payment-sheet-authorisation-heading \{[^}]*-webkit-text-fill-color: var\(--text, #f4f8f6\) !important/s);
  assert.match(css, /section\[data-testid="payment-sheet-authorisation-pane"\] :is\(p\[role="status"\], p\[role="alert"\]\) \{[^}]*-webkit-text-fill-color: var\(--text, #f4f8f6\) !important/s);
  assert.match(css, /section\[data-testid="payment-sheet-authorisation-pane"\] :is\(p\[role="status"\], p\[role="alert"\]\) \{[^}]*font-weight: 600 !important;[^}]*line-height: 1\.5 !important;/s);
  assert.doesNotMatch(css, /payment-sheet-authorisation-heading \{[^}]*color: #ffffff !important/s);
  assert.doesNotMatch(css, /data-testid="payment-sheet-authorisation-pane"[^}]*:is\(h1,h2,h3,h4,h5,h6\)/s);
});


test("Payment Sheet semantic text tokens meet WCAG AA on dark, light and blue surfaces", () => {
  const themePairs = [
    ["#f4f8f6", "#0e251b"],
    ["#17372b", "#f4f8f5"],
    ["#ffffff", "#1672bf"]
  ];
  for (const [foreground, background] of themePairs) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must be at least 4.5:1`);
    assert.ok(tokens.includes(`--text:${foreground}`) || tokens.includes(`--text: ${foreground}`), `Missing theme text token ${foreground}`);
    assert.ok(tokens.includes(`--surface-raised:${background}`) || tokens.includes(`--surface-raised: ${background}`), `Missing theme surface token ${background}`);
  }
});


test("Finance Portfolio inactive register tabs use WCAG AA dark text on pale-green surfaces", () => {
  assert.ok(contrast("#173b2d", "#e8f4ed") >= 4.5, "Finance tab text must contrast with its pale-green surface");
  assert.ok(contrast("#173b2d", "#dceee4") >= 4.5, "Finance tab text must contrast with its hover surface");
  assert.match(css, /\.page\.finance-portal \.unified-control-tabs\s+\.unified-control-tab:not\(\.active\):not\(\[aria-selected="true"\]\)\s*\{[^}]*color: #173b2d !important;[^}]*-webkit-text-fill-color: #173b2d !important;/s);
});


test("Procurement workflow-map buttons retain contrast over their light or navy card surfaces", () => {
  for (const [foreground, background] of [
    ["#ffffff", "#13213a"],
    ["#13213a", "#c89b2c"],
    ["#13213a", "#e8edf5"],
    ["#f3d982", "#13213a"],
    ["#e3e9f4", "#13213a"]
  ]) assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must meet WCAG AA`);
  assert.match(css, /button\[aria-label\^="Stage "\]\s*\{[^}]*color: #ffffff !important;[^}]*background-color: #13213a !important;/s);
  assert.match(css, /button\[aria-label\^="Stage "\] > span:nth-of-type\(2\)\s*\{[^}]*color: #f3d982 !important;/s);
});

test("connected institutional portal shortcuts stay visible and are not collapsed as workflow panes", () => {
  assert.ok(entry.includes("Connected institutional portals"));
  assert.ok(helper.includes("Connected institutional portals"));
  assert.match(entry, /pane\.closest\(NEVER_COLLAPSE_PANE_SELECTOR\)/);
});

test("shared form-output readability repair is admitted only as the exact eight-owner shared bundle", () => {
  const guard = fs.readFileSync(new URL("../scripts/meeting-portal-fixture-isolation-guard.sh", import.meta.url), "utf8");
  const allowlist = guard.match(/const sharedFormOutputReadabilityPaths = new Set\(\[([\s\S]*?)\]\);/)?.[1] || "";
  for (const path of [
    "docs/approvals.md",
    "docs/portal-protection/records/board-members-portal.json",
    "docs/portal-protection/records/communication-and-media-portal.json",
    "docs/portal-protection/records/gis-mapping.json",
    "docs/portal-protection/records/grants-intelligence-and-funding-opportunities-portal.json",
    "docs/portal-protection/records/invitation-portal.json",
    "docs/portal-protection/records/meeting-portal.json",
    "docs/portal-protection/records/members-and-employees-portal.json",
    "docs/portal-protection/records/signature-portal.json",
    "docs/portal-protection/windows/board-members-portal.json",
    "docs/portal-protection/windows/communication-and-media-portal.json",
    "docs/portal-protection/windows/gis-mapping.json",
    "docs/portal-protection/windows/grants-intelligence-and-funding-opportunities-portal.json",
    "docs/portal-protection/windows/invitation-portal.json",
    "docs/portal-protection/windows/meeting-portal.json",
    "docs/portal-protection/windows/members-and-employees-portal.json",
    "docs/portal-protection/windows/signature-portal.json",
    "package.json",
    "package-lock.json",
    "public/assets/letterhead.svg",
    "scripts/meeting-portal-fixture-isolation-guard.sh",
    "src/App.jsx",
    "src/documents/IrpaFormOutputActions.jsx",
    "src/documents/irpaFormDocumentOutput.mjs",
    "src/styles/portal-readability-standard.css",
    "tests/browser/helpers/expand-workspace-panes.mjs",
    "tests/irpa-unified-document-form-standard.test.mjs",
    "tests/portal-readability-standard.test.mjs"
  ]) assert.ok(allowlist.includes('"' + path + '"'), "missing exact shared bundle path: " + path);
  assert.match(guard, /sharedFormOutputReadabilityRequired\.every\(path => changed\.includes\(path\)\)/);
  assert.match(guard, /changed\.every\(path => sharedFormOutputReadabilityPaths\.has\(path\)\)/);
  assert.match(guard, /!sharedFormOutputReadabilityRepair/);
  assert.ok(!allowlist.includes('"src/pages/Meetings.jsx"'), "Meeting Portal runtime remains outside the shared bundle");
  assert.ok(!allowlist.includes('"drive-gateway/src/meetingServices.mjs"'), "Meeting Gateway runtime remains outside the shared bundle");
  assert.match(guard, /baselinePackage\.overrides\?\.tar === "8\.1\.0"/);
  assert.match(guard, /currentPackage\.overrides\?\.tar === "8\.2\.3"/);
  assert.match(guard, /baselineLock\.packages\?\.\["node_modules\/hono"\]\?\.version === "4\.13\.23"/);
  assert.match(guard, /currentLock\.packages\?\.\["node_modules\/hono"\]\?\.version === "4\.13\.26"/);
  assert.match(guard, /baselineLock\.packages\?\.\["node_modules\/tar"\]\?\.version === "8\.1\.0"/);
  assert.match(guard, /currentLock\.packages\?\.\["node_modules\/tar"\]\?\.version === "8\.2\.3"/);
  assert.match(guard, /packageLockSecurityPatchOnly/);
});


test("workspace pane ribbons keep their section title and action visible in both states across the shared portal shell", () => {
  const sharedRibbonStyles = tokens.slice(tokens.indexOf("/* Shared portal ribbon visibility:"));
  assert.ok(sharedRibbonStyles.length > 0, "Shared ribbon visibility styles must be present in the all-portal token layer.");
  for (const fragment of [
    "min-height: 56px !important",
    "background: #e8f3ed !important",
    "max-height: none !important",
    "opacity: 1 !important",
    "color: #123d2c !important",
    "background: #123d2c !important",
    "background: #0f4a30 !important",
    "color: #ffffff !important",
    "min-height: 44px !important",
    "@media (max-width: 600px)"
  ]) assert.ok(sharedRibbonStyles.includes(fragment), "Missing visible ribbon treatment: " + fragment);
  for (const [foreground, background] of [
    ["#123d2c", "#e8f3ed"],
    ["#ffffff", "#123d2c"],
    ["#ffffff", "#155b3b"],
    ["#123d2c", "#ffffff"]
  ]) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must meet WCAG AA`);
  }
});
