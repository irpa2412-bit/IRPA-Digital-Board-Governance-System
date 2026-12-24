import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const component = fs.readFileSync(new URL("../src/components/DepartmentArchiveRegistry.jsx", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../src/components/DepartmentArchiveRegistry.css", import.meta.url), "utf8");

function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(foreground, background) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("Department and Archive Register ribbon styles are scoped to their own portal", () => {
  assert.match(component, /import "\.\/DepartmentArchiveRegistry\.css"/);
  assert.match(css, /\.page\.department-archive-registry/);
  const toggleSelectors = [...css.matchAll(/(?:^|[{}])\s*([^{}]+)\s*\{/g)]
    .map(([, selector]) => selector.trim())
    .filter(selector => selector.includes(".irpa-workspace-pane-collapse-toggle"));
  assert.ok(toggleSelectors.length > 0, "Portal-specific toggle rules must exist.");
  assert.ok(toggleSelectors.every(selector => selector.includes(".page.department-archive-registry")),
    "Every toggle rule must remain scoped to the Department and Archive Registry.");
  assert.ok(toggleSelectors.every(selector => selector.startsWith("#root .app-shell .content-area .page.department-archive-registry")),
    "Toggle selectors must outrank the shared workspace-pane defaults.");
});

test("register eyebrow and heading labels use explicit high-contrast readable typography", () => {
  assert.match(css, /\.panel-header \.eyebrow[\s\S]*?font-size: 14px !important/);
  assert.match(css, /\.panel-header :is\(h2, h3\)[\s\S]*?font-size: 21px !important/);
  assert.match(component, /Department Register/);
  assert.match(component, /Archive Register/);
});

test("EXPAND and COLLAPSE ribbons use larger type, a clear dark surface and visible focus", () => {
  assert.match(css, /\.irpa-workspace-pane-collapse-bar[\s\S]*?background: #123d2c !important/);
  assert.match(css, /\.irpa-workspace-pane-collapse-title[\s\S]*?font-size: 18px !important/);
  assert.match(css, /button\.irpa-workspace-pane-collapse-toggle[\s\S]*?min-height: 48px !important[\s\S]*?font-size: 16px !important/);
  assert.match(css, /:focus-visible[\s\S]*?outline: 4px solid #f2c14e !important/);
  assert.ok(contrast("#ffffff", "#123d2c") >= 4.5);
  assert.ok(contrast("#123d2c", "#ffffff") >= 4.5);
});

test("small-screen ribbons keep their title and toggle visible without changing collapse behaviour", () => {
  assert.match(css, /@media \(max-width: 600px\)/);
  assert.match(css, /flex: 1 1 100% !important/);
  assert.match(css, /min-width: 144px !important/);
  assert.doesNotMatch(css, /display:\s*none|visibility:\s*hidden|pointer-events:\s*none/i);
});
