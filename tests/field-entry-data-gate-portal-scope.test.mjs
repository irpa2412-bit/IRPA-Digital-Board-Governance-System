import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gate = await readFile(new URL("../src/FieldEntryDataGate.jsx", import.meta.url), "utf8");

test("the data category is derived from the selected portal rather than a global category picker", () => {
  assert.match(gate, /const PORTAL_DATA_TYPE_RULES=/);
  assert.match(gate, /const dataTypeForPortal=portal=>/);
  assert.match(gate, /setDataType\(dataTypeForPortal\(name\)\)/);
  assert.match(gate, /Data category · matched to this portal/);
  assert.doesNotMatch(gate, /const DATA_TYPES=/);
  assert.doesNotMatch(gate, /name="irpa-data-type"/);
});

test("portal category rules cover the principal IRPA workspaces without exposing unrelated choices", () => {
  for (const category of ["governance", "finance", "procurement", "personnel", "invitations", "signatures", "system", "documents", "operations"]) {
    assert.match(gate, new RegExp('"' + category + '"'), `missing portal category: ${category}`);
  }
  assert.match(gate, /\[\/auditor\|security\|system settings\|administrator\|administrative profiles\|settings portal\|it operations\|department portal builder\/i,"system"\]/);
  assert.match(gate, /\[\/procurement\/i,"procurement"\]/);
  assert.match(gate, /\[\/finance\|accounting\|employee payments\/i,"finance"\]/);
});

test("trial and actual environment controls remain explicit and fail closed", () => {
  assert.match(gate, /const ENVIRONMENTS=\[\["TRIAL"/);
  assert.match(gate, /getActualDataAccessStatus\(\)/);
  assert.match(gate, /Fail closed: a missing\/unavailable gate status never enables actual-data entry/);
  assert.match(gate, /environment==="ACTUAL"&&!actualDataAccessOpen/);
});
