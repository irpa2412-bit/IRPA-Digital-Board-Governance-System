export const IRPA_DOCUMENT_TYPES = Object.freeze({
  CASH_RECEIPT: { label: "Cash Receipt / Acknowledgement", prefix: "CR", portal: "Finance Portfolio", audience: ["Finance", "Executive Director"], registrationNumber: true },
  PURCHASE_ORDER: { label: "Purchase Order", prefix: "PO", portal: "Procurement Portal", audience: ["Procurement", "Finance", "Executive Director"], registrationNumber: true },
  PAYMENT_VOUCHER: { label: "Payment Voucher", prefix: "PV", portal: "Finance Portfolio", audience: ["Finance", "Executive Director"], registrationNumber: true },
  REQUEST_FOR_QUOTATION: { label: "Request for Quotation", prefix: "RFQ", portal: "Procurement Portal", audience: ["Procurement", "Executive Director"], registrationNumber: true },
  GOODS_SERVICES_RECEIVED_NOTE: { label: "Goods/Services Received Note", prefix: "GRN", portal: "Procurement Portal", audience: ["Procurement", "Finance", "Executive Director"], registrationNumber: true },
  DONOR_INVOICE_FUND_REQUEST: { label: "Donor Invoice / Fund Request", prefix: "DFR", portal: "Finance Portfolio", audience: ["Finance", "Executive Director"], registrationNumber: true },
  PETTY_CASH_IMPREST_VOUCHER: { label: "Petty Cash / Imprest Voucher", prefix: "PCV", portal: "Finance Portfolio", audience: ["Finance", "Executive Director"], registrationNumber: true },
  EXPENSE_CLAIM_TRAVEL_AUTHORISATION: { label: "Expense Claim and Travel Authorisation", prefix: "ETA", portal: "Finance Portfolio", audience: ["Finance", "Executive Director"], registrationNumber: true },
  DONOR_FINANCIAL_REPORT: { label: "Donor Financial Report", prefix: "DFRPT", portal: "Finance Portfolio", audience: ["Finance", "Executive Director", "Board Secretary"], registrationNumber: true },
  DOCUMENT_REGISTER: { label: "Document Register", prefix: "REG", portal: "Documents Portal", audience: ["Document Owner", "Designated Recipients", "Executive Director", "Board Secretary"], registrationNumber: false }
});

export const IRPA_DOCUMENT_REGISTRATION_NUMBER = "00NGO/R/5491";
export const IRPA_DOCUMENT_WORKFLOW = Object.freeze({
  procurement: ["REQUEST_FOR_QUOTATION", "PURCHASE_ORDER", "GOODS_SERVICES_RECEIVED_NOTE", "PAYMENT_VOUCHER"],
  donorFunding: ["DONOR_INVOICE_FUND_REQUEST", "CASH_RECEIPT"]
});

const normalized = value => String(value || "").trim().toLowerCase();
const values = record => [
  record?.role,
  ...(Array.isArray(record?.roles) ? record.roles : []),
  ...(Array.isArray(record?.assignedRoles) ? record.assignedRoles : []),
  ...(Array.isArray(record?.selectedRoles) ? record.selectedRoles : []),
  ...(Array.isArray(record?.roleAssignments) ? record.roleAssignments : [])
].map(normalized).filter(Boolean);

export function documentPortalForType(type) {
  return IRPA_DOCUMENT_TYPES[type]?.portal || null;
}

export function documentRegistrationNumberForType(type) {
  return IRPA_DOCUMENT_TYPES[type]?.registrationNumber ? IRPA_DOCUMENT_REGISTRATION_NUMBER : null;
}

/**
 * Client-side visibility hint only. Every read, download, issue, approval,
 * sharing and void operation MUST independently enforce the same policy in
 * the authenticated Gateway before returning or changing document content.
 */
export function canSeeDocumentRecord(record, actor) {
  const uid = String(actor?.uid || "");
  if (!uid || !record) return false;
  if (record.ownerUid === uid || record.createdByUid === uid || record.issuedByUid === uid) return true;
  if ([...(record.authorizedUids || []), ...(record.recipientUids || []), ...(record.approverUids || [])].includes(uid)) return true;
  const roles = values(actor);
  if (roles.includes("executive director") && actor?.activeAuthority === "EXECUTIVE_DIRECTOR") return true;
  if (roles.includes("board secretary") && actor?.activeAuthority === "BOARD_SECRETARY" && record.governanceReportingVisible === true) return true;
  const department = normalized(actor?.department);
  return Boolean(record.department && department && normalized(record.department) === department &&
    record.departmentAccess === "DESIGNATED_DEPARTMENT");
}
