export const EXTERNAL_TYPES_BY_CATEGORY = Object.freeze({
  Governance: Object.freeze(["CONTRACT", "MOU", "AGREEMENT", "DECLARATION", "CONSULTANT_DECLARATION", "PARTNER_DECLARATION"]),
  Administrative: Object.freeze(["CONTRACT", "MOU", "AGREEMENT", "DECLARATION", "CONSULTANT_DECLARATION", "PARTNER_DECLARATION"]),
  Procurement: Object.freeze(["SUPPLIER_ACKNOWLEDGEMENT"]),
  Finance: Object.freeze(["DONOR_ACKNOWLEDGEMENT"])
});

export const EXTERNAL_DELIVERY_PURPOSES = new Set([
  "Documents Portal",
  "Procurement — Controlled Document Upload",
  "Finance & Administration — Controlled Document Upload"
]);

export const EXTERNAL_TYPE_LABELS = Object.freeze({
  CONTRACT: "Contract",
  MOU: "Memorandum of Understanding",
  AGREEMENT: "Agreement",
  DECLARATION: "Declaration",
  CONSULTANT_DECLARATION: "Consultant Declaration",
  PARTNER_DECLARATION: "Partner Declaration",
  SUPPLIER_ACKNOWLEDGEMENT: "Supplier Acknowledgement",
  DONOR_ACKNOWLEDGEMENT: "Donor Acknowledgement"
});

export function externalTypeOptionsForCategory(category) {
  return EXTERNAL_TYPES_BY_CATEGORY[String(category || "")] || [];
}

export function canRequestExternalSignature({ enabled, purpose, category, activeAuthority }) {
  return enabled === true && EXTERNAL_DELIVERY_PURPOSES.has(String(purpose || "")) &&
    externalTypeOptionsForCategory(category).length > 0 &&
    String(activeAuthority || "").trim().toUpperCase() !== "BOARD SECRETARY";
}
