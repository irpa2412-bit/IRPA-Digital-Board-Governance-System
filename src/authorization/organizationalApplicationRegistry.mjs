/**
 * Canonical scope for organizational applications routed through Authorisation & Approval.
 * Staff self-service applications are intentionally outside this registry.
 */
export const ORGANIZATIONAL_APPLICATIONS = Object.freeze([
  { id: "procurement", label: "Procurement", modules: ["Procurement"], categories: ["Procurement Authorization", "Procurement Request", "RFQ / Supplier Sourcing", "Purchase Order Authorization", "Contract / Agreement"] },
  { id: "finance", label: "Finance & Administration", modules: ["Finance Portfolio"], categories: ["Financial Authorization", "Budget / Reallocation", "Funding / Grant Commitment", "Payment / Expense Authorization", "Travel / Representation", "Asset / Property"] },
  { id: "human-resources", label: "Institutional Human Resources", modules: ["Role Descriptions"], categories: ["Institutional HR Request", "Recruitment / Establishment", "Training / Capacity Development", "Organisational Assignment"] },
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


/**
 * Category-driven intake fields. These are presentation/data descriptors only:
 * workflow identity, authority resolution and transition permissions remain
 * governed by the central authorization workflow.
 */
const APPLICATION_FIELD_SETS = Object.freeze({
  procurement: [
    { name: "procurementMethod", label: "Procurement Method", type: "select", options: ["Open Tender", "Restricted Tender", "Request for Quotations", "Direct Procurement", "Framework / Call-off", "Other"] },
    { name: "goodsServices", label: "Goods / Works / Services Required", type: "textarea", required: true },
    { name: "quantitySpecification", label: "Quantity and Technical Specifications", type: "textarea", required: true },
    { name: "vendorName", label: "Proposed Supplier / Vendor", type: "text" },
    { name: "deliveryLocation", label: "Delivery / Performance Location", type: "text" },
    { name: "procurementJustification", label: "Procurement Justification", type: "textarea", required: true }
  ],
  finance: [
    { name: "financialAction", label: "Financial Action", type: "select", options: ["Budget Allocation", "Budget Reallocation", "Payment", "Expense", "Travel / Representation", "Asset Acquisition / Disposal", "Funding Commitment", "Other"] },
    { name: "amount", label: "Requested Amount", type: "number", required: true },
    { name: "currency", label: "Currency", type: "select", options: ["TZS", "USD"] },
    { name: "budgetLine", label: "Budget Line / Code", type: "text", required: true },
    { name: "fundingSource", label: "Funding Source / Donor", type: "text", required: true },
    { name: "financialPeriod", label: "Financial Period", type: "text" },
    { name: "paymentPurpose", label: "Purpose and Cost Breakdown", type: "textarea", required: true }
  ],
  humanResources: [
    { name: "hrAction", label: "Institutional HR Action", type: "select", options: ["Establishment / Position", "Recruitment", "Organisational Assignment", "Training / Capacity Development", "Structure / Job Description", "Other"] },
    { name: "department", label: "Department / Directorate", type: "text", required: true },
    { name: "positionTitle", label: "Position / Role", type: "text" },
    { name: "staffingRationale", label: "Institutional Need and Rationale", type: "textarea", required: true },
    { name: "effectivePeriod", label: "Proposed Effective Period", type: "text" },
    { name: "hrBudget", label: "Approved HR Budget / Cost Implication", type: "textarea" }
  ],
  informationTechnology: [
    { name: "itRequestType", label: "IT Request Type", type: "select", options: ["Service / Support", "System Access / Role", "Equipment", "Infrastructure", "Data / Security Exception", "System Change"] },
    { name: "systemOrAsset", label: "System / Equipment / Service", type: "text", required: true },
    { name: "usersAffected", label: "Users / Units Affected", type: "text" },
    { name: "accessLevel", label: "Access Level / Permission Requested", type: "text" },
    { name: "itImpact", label: "Operational Impact / Risk", type: "textarea", required: true },
    { name: "itSpecification", label: "Technical Requirements / Details", type: "textarea", required: true }
  ],
  programmesField: [
    { name: "programmeAction", label: "Programme / Field Activity", type: "select", options: ["Programme / Project Activity", "Field Deployment", "GIS / Data Collection", "Research / Knowledge Activity"] },
    { name: "projectName", label: "Programme / Project", type: "text", required: true },
    { name: "fieldLocation", label: "Location / Ward / Village", type: "text", required: true },
    { name: "activityDescription", label: "Activity and Expected Outputs", type: "textarea", required: true },
    { name: "beneficiaries", label: "Target Beneficiaries / Stakeholders", type: "text" },
    { name: "implementationPeriod", label: "Implementation Period", type: "text" },
    { name: "fieldResources", label: "Required Personnel / Logistics / Resources", type: "textarea" }
  ],
  grantsFunding: [
    { name: "fundingAction", label: "Funding Action", type: "select", options: ["Grant Application", "Resource Mobilisation", "Donor Compliance", "Donor Reporting", "Grant Amendment"] },
    { name: "donorName", label: "Donor / Funding Institution", type: "text", required: true },
    { name: "opportunityTitle", label: "Call / Opportunity / Grant Title", type: "text" },
    { name: "grantAmount", label: "Funding Amount", type: "number" },
    { name: "grantCurrency", label: "Currency", type: "select", options: ["TZS", "USD", "EUR", "Other"] },
    { name: "grantDeadline", label: "Submission / Reporting Deadline", type: "date" },
    { name: "grantPurpose", label: "Purpose, Outputs and Compliance Requirements", type: "textarea", required: true }
  ],
  communications: [
    { name: "communicationType", label: "Communication Activity", type: "select", options: ["Media Engagement", "Publication", "Public Information", "Outreach Event", "Campaign"] },
    { name: "targetAudience", label: "Target Audience", type: "text", required: true },
    { name: "channel", label: "Channel / Media", type: "text" },
    { name: "keyMessage", label: "Key Message / Content", type: "textarea", required: true },
    { name: "publicationDate", label: "Proposed Publication / Event Date", type: "date" },
    { name: "communicationsRisk", label: "Reputational / Consent / Communications Risk", type: "textarea" }
  ],
  governanceAdministration: [
    { name: "governanceAction", label: "Governance / Administrative Action", type: "select", options: ["Policy / Institutional Decision", "Risk / Compliance Exception", "Report / Publication Approval", "Records / Document Authorization", "Administrative Request"] },
    { name: "governingInstrument", label: "Governing Policy / Resolution / Instrument", type: "text" },
    { name: "decisionSought", label: "Specific Decision / Authority Sought", type: "textarea", required: true },
    { name: "institutionalImplication", label: "Institutional Implications", type: "textarea" },
    { name: "consultedParties", label: "Departments / Committees Consulted", type: "text" },
    { name: "governanceEvidence", label: "Supporting Records / Evidence", type: "textarea", required: true }
  ],
  general: [
    { name: "applicationDomain", label: "Organisational Area", type: "select", options: ["Operations", "Administration", "Governance", "Other"] },
    { name: "requestedOutcome", label: "Requested Outcome", type: "textarea", required: true },
    { name: "operationalReason", label: "Operational Need / Reason", type: "textarea", required: true }
  ]
});

export function getOrganizationalApplicationForm(category = "") {
  const value = String(category || "").toLowerCase();
  const key = /procurement|supplier|rfq|purchase order|contract/.test(value) ? "procurement"
    : /financial|budget|funding|payment|expense|travel|asset/.test(value) ? "finance"
    : /human resource|recruitment|training|organisational assignment/.test(value) ? "humanResources"
    : /it service|system|access|equipment|infrastructure|data|security/.test(value) ? "informationTechnology"
    : /programme|project|field|gis|research|knowledge/.test(value) ? "programmesField"
    : /grant|donor|resource mobilisation/.test(value) ? "grantsFunding"
    : /communication|media|publication|public information|event|outreach/.test(value) ? "communications"
    : /administrative|policy|institutional decision|risk|compliance|report|records|document/.test(value) ? "governanceAdministration"
    : "general";
  return APPLICATION_FIELD_SETS[key];
}
