import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const links = read("../src/firebase/workflowLinks.js");
const authorization = read("../src/pages/AuthorizationWorkflow.jsx");
const finance = read("../src/pages/FinancePortfolio.jsx");
const procurement = read("../src/pages/ProcurementPortal.jsx");
const authorizationApi = read("../src/firebase/authorizationWorkflow.js");

test("central workflow links preserve bounded source context and Finance record identity", () => {
  assert.match(links, /\["financeRecordId",\s*"financeReference",\s*"Finance Portfolio"\]/);
  for (const field of ["sourcePortal", "sourceRecordType", "sourceRecordId", "sourceRecordReference", "sourceTitle", "requestCategory"]) {
    assert.match(links, new RegExp('"'+field+'"'));
  }
});

test("Authorization and Approval pre-fills linked Finance and Procurement source records", () => {
  assert.match(authorization, /f\.relatedType==="Finance"/);
  assert.match(authorization, /sourceRecordId\|\|c\.procurementId\|\|c\.financeRecordId/);
  assert.match(authorization, /requestCategory:c\.requestCategory\|\|v\.requestCategory/);
  assert.match(authorizationApi, /"Finance Portal"/);
});

test("Finance and Procurement portals expose central Authorization and Approval entry points", () => {
  assert.match(finance, /"Authorization & Approvals"/);
  assert.match(finance, /navigateWorkflow\("Authorization & Approvals"/);
  assert.match(finance, /sourcePortal:"Finance Portfolio"/);
  assert.match(procurement, /"Authorization & Approvals"/);
  assert.match(procurement, /navigateWorkflow\("Authorization & Approvals"/);
  assert.match(procurement, /sourcePortal:"Procurement Portal"/);
  assert.match(procurement, /sourceRecordId:selected\.id/);
});
