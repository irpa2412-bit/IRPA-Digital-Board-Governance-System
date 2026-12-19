/**
 * Canonical scope for organizational applications routed through Authorisation & Approval.
 * Staff self-service applications are intentionally outside this registry.
 */
export const ORGANIZATIONAL_APPLICATIONS = Object.freeze([
  { id: "procurement", label: "Procurement", modules: ["Procurement"], categories: ["Procurement Authorization", "Procurement Request", "RFQ / Supplier Sourcing", "Purchase Order Authorization", "Contract / Agreement"] },
  { id: "finance", label: "Finance & Administration", modules: ["Finance Portfolio"], categories: ["Financial Authorization", "Budget / Reallocation", "Funding / Grant Commitment", "Payment / Expense Authorization", "Travel / Representation", "Asset / Property"] },
  { id: "human-resources", label: "Institutional Human Resources", modules: ["Members & Personnel", "Role Descriptions"], categories: ["Institutional HR Request", "Recruitment / Establishment", "Training / Capacity Development", "Organisational Assignment"] },
  { id: "information-technology", label: "Information Technology", modules: ["IT Operations"], categories: ["IT Service Request", "System / Access Authorization", "Equipment / Infrastructure Request", "Data / Security Exception"] },
  { id: "programmes-field", label: "Programmes & Field Operations", modules: ["Research, Statistics and Knowledge", "GIS Mapping"], categories: ["Programme / Project", "Field Operation / Deployment", "GIS / Data Collection", "Research / Knowledge Activity"] },
  { id: "grants-funding", label: "Grants & Resource Mobilisation", modules: ["Grant Intelligence & Funding Opportunities"], categories: ["Grant / Donor Application", "Resource Mobilisation", "Donor Compliance / Reporting"] },
  { id: "communications", label: "Communication & Media", modules: ["Communication & Media"], categories: ["Communication / Media Activity", "Publication / Public Information", "Event / Outreach Activity"] },
  { id: "governance-administration", label: "Governance & Administration", modules: ["Documents", "Reports", "Actions", "Risk Register", "Policies and Strategic Plans"], categories: ["Administrative Request", "Policy / Institutional Decision", "Risk / Compliance Exception", "Report / Publication Approval", "Records / Document Authorization"] }
]);

export const ORGANIZATIONAL_REQUEST_CATEGORIES = Object.freeze([
  ...new Set(ORGANIZATIONAL_APPLICATIONS.flatMap(item => item.categories)),
  "General Organizational Request",
  "Emergency / Exception"
]);

export const STAFF_SELF_SERVICE_EXCLUSIONS = Object.freeze([
  "Employee personal applications",
  "Employee Payments personal requests",
  "Staff personal leave, advances and individual employment-benefit applications"
]);

export const ORGANIZATIONAL_WORKSPACE_LAYOUT = Object.freeze({
  desktopColumns: 12,
  tabletColumns: 8,
  mobileColumns: 4,
  minCardWidthPx: 240,
  maxContentWidthPx: 1440,
  gapPx: 16,
  pageGutterPx: 24,
  mobileGutterPx: 12,
  minimumControlHeightPx: 44,
  allowHorizontalPageOverflow: false,
  allowHorizontalTableScroll: true
});
