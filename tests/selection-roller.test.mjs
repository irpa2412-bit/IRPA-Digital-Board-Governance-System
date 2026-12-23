import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { flattenSelectionOptions, getNextEnabledIndex, getSelectedOption } from "../src/selection/selectionRoller.mjs";

test("category entries remain primary and their forms are indented branches", () => {
  const options = flattenSelectionOptions([
    { id: "documents", label: "Documents and Finance", items: [{ value: "invoice", label: "Invoice" }] },
    { id: "staff", label: "Staff and employment", items: [{ value: "leave", label: "Leave application" }] }
  ]);
  assert.deepEqual(options.map(option => [option.kind, option.depth, option.label]), [
    ["category", 0, "Documents and Finance"],
    ["form", 1, "Invoice"],
    ["category", 0, "Staff and employment"],
    ["form", 1, "Leave application"]
  ]);
});

test("keyboard movement skips disabled entries and wraps in both directions", () => {
  const options = [{ disabled: false }, { disabled: true }, { disabled: false }];
  assert.equal(getNextEnabledIndex(options, 0, 1), 2);
  assert.equal(getNextEnabledIndex(options, 2, 1), 0);
  assert.equal(getNextEnabledIndex(options, 0, -1), 2);
  assert.equal(getNextEnabledIndex([{ disabled: true }], 0, 1), -1);
});

test("selected option is retained as a visible selected value", () => {
  const options = flattenSelectionOptions([{ id: "staff", label: "Staff", items: [{ value: "leave", label: "Leave application" }] }]);
  assert.equal(getSelectedOption(options, "leave").label, "Leave application");
  assert.equal(getSelectedOption(options, "missing"), null);
});

test("roller exposes selected and active pointers plus keyboard controls", async () => {
  const component = await readFile(new URL("../src/selection/SelectionRoller.jsx", import.meta.url), "utf8");
  assert.match(component, /isSelected \? "▶" : isActive \? "›"/);
  assert.match(component, /aria-selected=\{isSelected\}/);
  for (const key of ["ArrowDown", "ArrowUp", "Enter", "Escape", "Home", "End"]) assert.ok(component.includes(key));
  assert.ok(component.includes("scrollIntoView"));
  assert.ok(component.includes("useId"));
});

test("roller dropdown is scrollable, touch-sized and prevents horizontal overflow", async () => {
  const css = await readFile(new URL("../src/selection/SelectionRoller.css", import.meta.url), "utf8");
  assert.match(css, /max-height:min\(65vh,360px\)/);
  assert.match(css, /overflow-y:auto/);
  assert.match(css, /scroll-behavior:smooth/);
 fix/selection-roller-test-20261223
  assert.ok(css.includes("var(--irpa-readable-text"));

  assert.match(css, /var\(--irpa-readable-text/);
 main
  assert.match(css, /overflow-x:hidden/);
  assert.match(css, /option--form\{padding-left:32px/);
  assert.match(css, /min-height:46px/);
  assert.match(css, /@media\(max-width:600px\)/);
});
