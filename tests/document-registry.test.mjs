import test from "node:test";
import assert from "node:assert/strict";
import {
  IRPA_DOCUMENT_TYPES, IRPA_DOCUMENT_WORKFLOW,
  documentPortalForType, documentRegistrationNumberForType, canSeeDocumentRecord
} from "../src/documents/documentRegistry.mjs";

test("all ten requested document types have a portal and stable type prefix", () => {
  assert.equal(Object.keys(IRPA_DOCUMENT_TYPES).length, 10);
  for (const [key, value] of Object.entries(IRPA_DOCUMENT_TYPES)) {
    assert.ok(value.prefix, key);
    assert.ok(value.portal, key);
    assert.ok(value.label, key);
  }
});

test("documents are routed to their operational portals", () => {
  assert.equal(documentPortalForType("PURCHASE_ORDER"), "Procurement Portal");
  assert.equal(documentPortalForType("REQUEST_FOR_QUOTATION"), "Procurement Portal");
  assert.equal(documentPortalForType("CASH_RECEIPT"), "Finance Portfolio");
  assert.equal(documentPortalForType("DOCUMENT_REGISTER"), "Documents Portal");
  assert.equal(documentPortalForType("UNKNOWN"), null);
});

test("registration number is supplied only for configured document types", () => {
  assert.equal(documentRegistrationNumberForType("PURCHASE_ORDER"), "00NGO/R/5491");
  assert.equal(documentRegistrationNumberForType("DOCUMENT_REGISTER"), null);
});

test("procurement and donor workflows preserve the requested document sequence", () => {
  assert.deepEqual(IRPA_DOCUMENT_WORKFLOW.procurement, [
    "REQUEST_FOR_QUOTATION", "PURCHASE_ORDER", "GOODS_SERVICES_RECEIVED_NOTE", "PAYMENT_VOUCHER"
  ]);
  assert.deepEqual(IRPA_DOCUMENT_WORKFLOW.donorFunding, ["DONOR_INVOICE_FUND_REQUEST", "CASH_RECEIPT"]);
});

test("record visibility is restricted to owner, designated users and explicit authority", () => {
  const record = { ownerUid: "owner", authorizedUids: ["recipient"], department: "Finance & Administration", departmentAccess: "DESIGNATED_DEPARTMENT", governanceReportingVisible: true };
  assert.equal(canSeeDocumentRecord(record, { uid: "owner" }), true);
  assert.equal(canSeeDocumentRecord(record, { uid: "recipient" }), true);
  assert.equal(canSeeDocumentRecord(record, { uid: "other", department: "Finance & Administration" }), true);
  assert.equal(canSeeDocumentRecord(record, { uid: "bs", role: "Board Secretary", activeAuthority: "BOARD_SECRETARY" }), true);
  assert.equal(canSeeDocumentRecord(record, { uid: "ed", role: "Executive Director", activeAuthority: "EXECUTIVE_DIRECTOR" }), true);
  assert.equal(canSeeDocumentRecord(record, { uid: "outsider" }), false);
  assert.equal(canSeeDocumentRecord(record, { uid: "bs", role: "Board Secretary" }), false);
});
