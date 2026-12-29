import test from "node:test";
import assert from "node:assert/strict";
import { IRPA_DOCUMENT_TYPES } from "../src/documents/irpaDocumentTypes.mjs";
import { EXTERNAL_DELIVERY_PURPOSES, EXTERNAL_TYPE_LABELS, canRequestExternalSignature, externalTypeOptionsForCategory } from "../src/documents/externalFormDeliveryPolicy.mjs";

test("external completion choices cover the existing document archive pathways without adding issuance registry keys", () => {
  assert.deepEqual(externalTypeOptionsForCategory("Governance"), ["MOU", "AGREEMENT", "DECLARATION", "CONSULTANT_DECLARATION", "PARTNER_DECLARATION"]);
  assert.deepEqual(externalTypeOptionsForCategory("Administrative"), ["MOU", "AGREEMENT", "DECLARATION", "CONSULTANT_DECLARATION", "PARTNER_DECLARATION"]);
  assert.deepEqual(externalTypeOptionsForCategory("Procurement"), ["SUPPLIER_ACKNOWLEDGEMENT"]);
  assert.deepEqual(externalTypeOptionsForCategory("Finance"), ["DONOR_ACKNOWLEDGEMENT"]);
  for (const key of ["MOU", "AGREEMENT", "DECLARATION", "CONSULTANT_DECLARATION", "PARTNER_DECLARATION", "SUPPLIER_ACKNOWLEDGEMENT", "DONOR_ACKNOWLEDGEMENT"]) {
    assert.equal(IRPA_DOCUMENT_TYPES[key], undefined, `${key} must remain delivery-only, not a new issuance-registry key`);
    assert.ok(EXTERNAL_TYPE_LABELS[key], `${key} must have a user-facing label`);
  }
});

test("external signature is fail-closed by feature flag and Board Secretary authority, not ED identity", () => {
  const purpose = "Documents Portal";
  assert.equal(canRequestExternalSignature({ enabled: false, purpose, category: "Governance", activeAuthority: "Executive Director" }), false);
  assert.equal(canRequestExternalSignature({ enabled: true, purpose, category: "Governance", activeAuthority: "Board Secretary" }), false);
  assert.equal(canRequestExternalSignature({ enabled: true, purpose, category: "Governance", activeAuthority: "Executive Director" }), true);
  assert.equal(canRequestExternalSignature({ enabled: true, purpose, category: "Governance", activeAuthority: "Finance Officer" }), true);
  assert.equal(canRequestExternalSignature({ enabled: true, purpose: "Signature Source Document", category: "Governance", activeAuthority: "Executive Director" }), false);
  assert.equal(canRequestExternalSignature({ enabled: true, purpose, category: "Research Archive", activeAuthority: "Executive Director" }), false);
  assert.ok(EXTERNAL_DELIVERY_PURPOSES.has(purpose));
});
