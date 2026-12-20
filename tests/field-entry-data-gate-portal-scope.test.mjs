import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { portalDataCategoryFor, PORTAL_DATA_TYPE_LABELS } from "../src/portalDataCategories.mjs";

const gate = await readFile(new URL("../src/FieldEntryDataGate.jsx", import.meta.url), "utf8");

test("the data category is derived from the selected portal rather than a global category picker", () => {
  assert.match(gate, /portalDataCategoryFor\(name\)/);
  assert.match(gate, /Data category · matched to this portal/);
  assert.doesNotMatch(gate, /const DATA_TYPES=/);
  assert.doesNotMatch(gate, /name="irpa-data-type"/);
  assert.equal((gate.match(/<fieldset\\b/g) || []).length, (gate.match(/<\\/fieldset>/g) || []).length, "each data gate fieldset must have a matching closing tag");
  assert.match(gate, /Choose the data environment \(Required\)/);
  assert.doesNotMatch(gate, /2\. Select the data environment/);
});

test("principal IRPA portals resolve to the data category relevant to their work", () => {
  const cases = [
    ["Meetings", "governance"],
    ["Executive Director Oversight", "governance"],
    ["Risk Register", "governance"],
    ["Finance Portfolio", "finance"],
    ["Employee Payments", "finance"],
    ["Procurement", "procurement"],
    ["Members & Personnel", "personnel"],
    ["Board Members Registration", "personnel"],
    ["Invitations", "invitations"],
    ["Induction and Orientation", "invitations"],
    ["Signature Platform", "signatures"],
    ["Authorization & Approvals", "signatures"],
    ["Settings", "system"],
    ["IT Operations", "system"],
    ["Administrative Profiles & Archives", "system"],
    ["Documents", "documents"],
    ["Department and Archive Registry", "documents"],
    ["Communication & Media", "documents"],
    ["GIS Mapping", "operations"],
    ["Rangeland Management", "operations"],
    ["Grant Intelligence & Funding Opportunities", "operations"]
  ];
  for (const [portal, expected] of cases) {
    assert.equal(portalDataCategoryFor(portal), expected, portal);
  }
  assert.equal(portalDataCategoryFor("Unclassified Department Workspace"), "other");
  for (const category of ["governance", "finance", "procurement", "personnel", "invitations", "signatures", "system", "documents", "operations", "other"]) {
    assert.ok(PORTAL_DATA_TYPE_LABELS[category], `missing display label: ${category}`);
  }
});

test("trial and actual environment controls remain explicit and fail closed", () => {
  assert.match(gate, /const ENVIRONMENTS=\[\["TRIAL"/);
  assert.match(gate, /getActualDataAccessStatus\(\)/);
  assert.match(gate, /Fail closed: a missing\/unavailable gate status never enables actual-data entry/);
  assert.ok(gate.includes('environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen'));
  assert.ok(gate.includes('if(environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen)return;'));
  assert.ok(gate.includes('const ACTUAL_ONLY_TYPES=new Set(["system"]); '.trim()));
  assert.match(gate, /if\\(environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen\\)return/);
  assert.match(gate, /const ACTUAL_ONLY_TYPES=new Set\\(\\["system"\\]\\)/);
});
