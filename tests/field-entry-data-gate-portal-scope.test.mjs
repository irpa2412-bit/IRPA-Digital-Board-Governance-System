import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { portalDataCategoryFor, PORTAL_DATA_TYPE_LABELS } from "../src/portalDataCategories.mjs";

const gate = await readFile(new URL("../src/FieldEntryDataGate.jsx", import.meta.url), "utf8");

test("the data category is derived from the selected portal rather than a global category picker", () => {
  assert.ok(gate.includes("portalDataCategoryFor(name)"));
  assert.ok(gate.includes('el.closest("[data-irpa-data-category]")'));
  const upload = await readFile(new URL("../src/components/ControlledDocumentUpload.jsx", import.meta.url), "utf8");
  assert.ok(upload.includes('data-irpa-data-category="documents"'));
  assert.ok(gate.includes("Data category · matched to this portal"));
  assert.ok(!gate.includes("const DATA_TYPES="));
  assert.ok(!gate.includes('name="irpa-data-type"'));
  assert.equal(gate.split("<fieldset").length - 1, gate.split("</fieldset>").length - 1, "each data gate fieldset must have a matching closing tag");
  assert.ok(gate.includes("Choose the data environment (Required)"));
  assert.ok(!gate.includes("2. Select the data environment"));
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
    ["Policies and Strategic Plans", "documents"],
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
  assert.ok(gate.includes('const ENVIRONMENTS=[["TRIAL"'));
  assert.ok(gate.includes("getActualDataAccessStatus()"));
  assert.ok(gate.includes("Fail closed: a missing/unavailable gate status never enables actual-data entry"));
  assert.ok(gate.includes('environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen'));
  assert.ok(gate.includes('if(environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen)return;'));
  assert.ok(gate.includes('const ACTUAL_ONLY_TYPES=new Set(["system"]);'));
});


test("portal-matched Data Gate category is the single selected radio used by the Finance browser regression", async () => {
  assert.ok(gate.includes('aria-label="Data category for selected portal"'));
  assert.ok(gate.includes('type="radio" name="irpa-data-category"'));
  assert.equal(PORTAL_DATA_TYPE_LABELS.finance, "Finance, payments and accounting");
  assert.equal(PORTAL_DATA_TYPE_LABELS.documents, "Documents, correspondence and files");
  const issueFlow = await readFile(new URL("../tests/browser/document-issue-workspace-tdz.spec.mjs", import.meta.url), "utf8");
  assert.ok(issueFlow.includes("Finance, payments and accounting"));
  assert.ok(issueFlow.includes("Trial data — testing and demonstrations"));
  assert.ok(issueFlow.includes("toHaveCount(0)"));
});
