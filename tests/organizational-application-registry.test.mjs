import test from "node:test";
import assert from "node:assert/strict";
import {
  ORGANIZATIONAL_APPLICATIONS,
  ORGANIZATIONAL_REQUEST_CATEGORIES,
  ORGANIZATIONAL_WORKSPACE_LAYOUT,
  STAFF_SELF_SERVICE_EXCLUSIONS
} from "../src/authorization/organizationalApplicationRegistry.mjs";

test("organizational application registry covers the operational domains", () => {
  const ids = ORGANIZATIONAL_APPLICATIONS.map(item => item.id);
  for (const id of ["procurement", "finance", "human-resources", "information-technology", "programmes-field", "grants-funding", "communications", "governance-administration"]) {
    assert.ok(ids.includes(id), id + " is registered");
  }
  assert.ok(ORGANIZATIONAL_REQUEST_CATEGORIES.includes("Procurement Request"));
  assert.ok(ORGANIZATIONAL_REQUEST_CATEGORIES.includes("IT Service Request"));
  assert.ok(ORGANIZATIONAL_REQUEST_CATEGORIES.includes("Grant / Donor Application"));
});

test("employee personal applications are explicitly excluded from organizational workflow", () => {
  assert.ok(STAFF_SELF_SERVICE_EXCLUSIONS.some(value => value.includes("Employee personal")));
  assert.ok(STAFF_SELF_SERVICE_EXCLUSIONS.some(value => value.includes("leave")));
  assert.ok(!ORGANIZATIONAL_APPLICATIONS.some(item => item.modules.includes("Employee Payments")));
});

test("workspace space budget follows responsive viewport constraints", () => {
  assert.deepEqual(
    [ORGANIZATIONAL_WORKSPACE_LAYOUT.desktopColumns, ORGANIZATIONAL_WORKSPACE_LAYOUT.tabletColumns, ORGANIZATIONAL_WORKSPACE_LAYOUT.mobileColumns],
    [12, 8, 4]
  );
  assert.equal(ORGANIZATIONAL_WORKSPACE_LAYOUT.allowHorizontalPageOverflow, false);
  assert.equal(ORGANIZATIONAL_WORKSPACE_LAYOUT.allowHorizontalTableScroll, true);
  assert.ok(ORGANIZATIONAL_WORKSPACE_LAYOUT.minCardWidthPx >= 220);
  assert.ok(ORGANIZATIONAL_WORKSPACE_LAYOUT.minimumControlHeightPx >= 44);
});
