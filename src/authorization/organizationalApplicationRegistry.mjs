/**
 * Canonical scope for organizational applications routed through Authorisation & Approval.
 * Staff self-service applications are intentionally outside this registry.
 */
export const ORGANIZATIONAL_APPLICATIONS = Object.freeze([
  { id: "procurement", label: "Procurement", modules: ["Procurement"], categories: ["Procurement Authorization", "Procurement Request", "RFQ / Supplier Sourcing", "Purchase Order Authorization", "Contract / Agreement"] },
  { id: "finance", label: "Finance & Administration", modules: ["Finance Portfolio"], categories: ["Financial Authorization", "Funds Availability Confirmation", "Budget / Reallocation", "Funding / Grant Commitment", "Payment / Expense Authorization", "Travel / Representation", "Asset / Property"] },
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
 * The request-category roller is the form schema selector. Only fields declared
 * for the selected category are rendered; governance controls are rendered
 * separately by AuthorizationWorkflow and remain common to every request.
 */
const FIELD = (name, label, type = "text", required = false, options = []) =>
  Object.freeze({ name, label, type, required, options: Object.freeze(options) });

const COMMON_APPLICATION_FIELDS = Object.freeze([
  FIELD("requestedAction", "Requested Action", "textarea", true),
  FIELD("requestedEffectiveDate", "Requested Effective Date", "date"),
  FIELD("urgency", "Urgency", "select", true, ["Normal", "High", "Urgent", "Emergency"])
]);

const CATEGORY_FORM_FIELDS = Object.freeze({
  "Procurement Authorization": [FIELD("procurementMethod","Proposed Procurement Method","select",true,["Open Tender","Request for Quotations","Competitive Quotations","Single Source (justification required)","Framework / Existing Contract"]),FIELD("supplierName","Supplier / Vendor (if identified)"),FIELD("specifications","Goods / Works / Services Specifications","textarea",true),FIELD("estimatedAmount","Estimated Procurement Value","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("budgetLine","Budget Line / Code", "text",true),FIELD("fundingSource","Funding Source", "text",true),FIELD("deliveryLocation","Delivery / Implementation Location")],
  "Procurement Request": [FIELD("department","Department / Directorate","text",true),FIELD("unit","Unit","text",true),FIELD("supplierName","Proposed Supplier / Vendor (if known)"),FIELD("procurementMethod","Proposed Procurement Method","select",true,["Open Tender","Request for Quotations","Competitive Quotations","Single Source (justification required)","Framework / Existing Contract"]),FIELD("specifications","Goods / Works / Services Required","textarea",true),FIELD("estimatedAmount","Estimated Procurement Value","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("budgetLine","Budget Line / Code","text",true),FIELD("fundingSource","Funding Source","text",true),FIELD("deliveryLocation","Delivery / Implementation Location")],
  "RFQ / Supplier Sourcing": [FIELD("specifications","Items / Services to be Quoted","textarea",true),FIELD("supplierName","Proposed Supplier(s) / Market Segment"),FIELD("estimatedAmount","Estimated Value","number"),FIELD("currency","Currency","select",false,["TZS","USD"]),FIELD("deliveryLocation","Delivery Location"),FIELD("quotationDeadline","Quotation Deadline","date",true)],
  "Purchase Order Authorization": [FIELD("supplierName","Approved Supplier / Vendor","text",true),FIELD("linkedPurchaseRequest","Procurement Request / Evaluation Reference","text",true),FIELD("specifications","Order Description / Specifications","textarea",true),FIELD("estimatedAmount","Purchase Order Value","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("budgetLine","Budget Line / Code","text",true),FIELD("deliveryLocation","Delivery Location","text",true)],
  "Contract / Agreement": [FIELD("supplierName","Counterparty / Partner","text",true),FIELD("contractPurpose","Contract / Agreement Purpose","textarea",true),FIELD("estimatedAmount","Contract Value (if applicable)","number"),FIELD("currency","Currency","select",false,["TZS","USD"]),FIELD("contractStartDate","Proposed Start Date","date"),FIELD("contractEndDate","Proposed End Date","date"),FIELD("legalReview","Legal / Compliance Review Required","select",true,["Yes","No"])],
  "Financial Authorization": [FIELD("financialPurpose","Financial Purpose / Transaction","textarea",true),FIELD("estimatedAmount","Requested Amount","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("budgetLine","Budget Line / Account Code","text",true),FIELD("fundingSource","Funding Source","text",true),FIELD("beneficiary","Payee / Beneficiary"),FIELD("paymentMethod","Proposed Payment Method","select",false,["Bank Transfer","Cheque","Cash","Mobile Money","Other"])],
  "Funds Availability Confirmation": [FIELD("programme","Programme / Activity","text",true),FIELD("budgetLine","Budget Line / Code","text",true),FIELD("fundingSource","Funding Source","text",true),FIELD("availableBalance","Available Budget Balance","number",true),FIELD("committedAmount","Existing Commitments","number"),FIELD("requestedAmount","Amount to be Confirmed","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("confirmationBasis","Budget / Ledger Reference","text",true),FIELD("availabilityNotes","Finance Verification Notes","textarea",true)],
  "Budget / Reallocation": [FIELD("estimatedAmount","Amount to be Allocated / Reallocated","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("budgetLine","Current Budget Line","text",true),FIELD("proposedBudgetLine","Proposed Budget Line","text",true),FIELD("fundingSource","Funding Source","text",true),FIELD("financialPurpose","Budget Justification","textarea",true)],
  "Funding / Grant Commitment": [FIELD("grantName","Grant / Donor / Funding Window","text",true),FIELD("estimatedAmount","Commitment Amount","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("fundingSource","Funding Source / Donor","text",true),FIELD("budgetLine","Budget / Project Code"),FIELD("commitmentConditions","Commitment Conditions","textarea")],
  "Payment / Expense Authorization": [FIELD("financialPurpose","Payment / Expense Purpose","textarea",true),FIELD("estimatedAmount","Amount Requested","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("beneficiary","Payee / Beneficiary","text",true),FIELD("budgetLine","Budget Line / Code","text",true),FIELD("fundingSource","Funding Source","text",true),FIELD("paymentMethod","Payment Method","select",true,["Bank Transfer","Cheque","Cash","Mobile Money","Other"])],
  "Travel / Representation": [FIELD("travelPurpose","Travel / Representation Purpose","textarea",true),FIELD("travelDestination","Destination / Location","text",true),FIELD("travelStartDate","Start Date","date",true),FIELD("travelEndDate","End Date","date",true),FIELD("estimatedAmount","Estimated Cost","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("fundingSource","Funding Source","text",true)],
  "Asset / Property": [FIELD("assetDescription","Asset / Property Description","textarea",true),FIELD("assetAction","Action Requested","select",true,["Purchase","Allocation","Transfer","Disposal","Repair","Write-off","Other"]),FIELD("estimatedAmount","Estimated Value","number"),FIELD("currency","Currency","select",false,["TZS","USD"]),FIELD("assetLocation","Current / Proposed Location"),FIELD("budgetLine","Budget Line / Asset Register Code")],
  "Institutional HR Request": [FIELD("hrAction","Institutional HR Action","select",true,["Establishment","Recruitment","Deployment","Training","Role Change","Performance / Capacity Support","Other"]),FIELD("department","Department / Directorate","text",true),FIELD("positionTitle","Position / Role Title"),FIELD("staffingImpact","Staffing / Organisational Impact","textarea",true),FIELD("estimatedAmount","Cost Implication (if any)","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "Recruitment / Establishment": [FIELD("department","Department / Directorate","text",true),FIELD("positionTitle","Position to Establish / Recruit","text",true),FIELD("positionsCount","Number of Positions","number",true),FIELD("employmentBasis","Proposed Employment Basis","select",true,["Permanent","Fixed Term","Consultancy","Internship","Other"]),FIELD("staffingJustification","Establishment / Recruitment Justification","textarea",true),FIELD("estimatedAmount","Estimated Cost","number")],
  "Training / Capacity Development": [FIELD("trainingSubject","Training / Capacity Development Subject","text",true),FIELD("participants","Target Participants / Roles","textarea",true),FIELD("trainingProvider","Proposed Provider / Institution"),FIELD("trainingStartDate","Proposed Start Date","date"),FIELD("trainingEndDate","Proposed End Date","date"),FIELD("estimatedAmount","Estimated Cost","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "Organisational Assignment": [FIELD("department","Department / Directorate","text",true),FIELD("positionTitle","Assignment / Responsibility","text",true),FIELD("assignee","Proposed Assignee / Role"),FIELD("assignmentStartDate","Effective From","date",true),FIELD("assignmentEndDate","Effective To","date"),FIELD("staffingJustification","Assignment Rationale","textarea",true)],
  "IT Service Request": [FIELD("itService","IT Service Required","select",true,["Technical Support","Software / Application","Hardware / Equipment","Network / Connectivity","Email / Account","Website / Hosting","Other"]),FIELD("affectedSystem","Affected System / Device / Service"),FIELD("usersAffected","Users / Units Affected"),FIELD("serviceImpact","Operational Impact","textarea",true),FIELD("requiredByDate","Required By","date"),FIELD("estimatedAmount","Estimated Cost","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "System / Access Authorization": [FIELD("affectedSystem","System / Application","text",true),FIELD("accessUser","Person / Role Requiring Access","text",true),FIELD("accessLevel","Access Level Requested","select",true,["Read Only","Initiator","Editor","Approver","Administrator (exception only)"]),FIELD("accessDuration","Access Duration / End Date"),FIELD("accessJustification","Business Need / Justification","textarea",true),FIELD("dataClassification","Data Classification","select",true,["Public","Internal","Confidential","Restricted"])],
  "Equipment / Infrastructure Request": [FIELD("equipmentRequired","Equipment / Infrastructure Required","textarea",true),FIELD("quantity","Quantity","number",true),FIELD("technicalSpecification","Technical Specifications","textarea"),FIELD("businessNeed","Operational Need","textarea",true),FIELD("estimatedAmount","Estimated Cost","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("budgetLine","Budget Line / Code")],
  "Data / Security Exception": [FIELD("affectedSystem","System / Data Asset","text",true),FIELD("dataClassification","Data Classification","select",true,["Internal","Confidential","Restricted"]),FIELD("exceptionRequested","Exception Requested","textarea",true),FIELD("securityRisk","Security / Privacy Risk","textarea",true),FIELD("mitigation","Mitigation / Expiry Controls","textarea",true),FIELD("exceptionEndDate","Exception Expiry Date","date",true)],
  "Programme / Project": [FIELD("programmeName","Programme / Project","text",true),FIELD("projectObjective","Objective / Expected Results","textarea",true),FIELD("targetArea","Target Area / Beneficiaries"),FIELD("implementationPeriod","Implementation Period"),FIELD("estimatedAmount","Budget / Cost","number"),FIELD("currency","Currency","select",false,["TZS","USD"]),FIELD("fundingSource","Funding Source / Project Code")],
  "Field Operation / Deployment": [FIELD("operationName","Field Operation / Deployment","text",true),FIELD("fieldLocation","Location / District / Village","text",true),FIELD("deploymentDates","Deployment Dates"),FIELD("personnelDeployed","Personnel / Team","textarea",true),FIELD("logisticsRequired","Transport / Logistics / Equipment","textarea"),FIELD("estimatedAmount","Estimated Cost","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "GIS / Data Collection": [FIELD("gisActivity","GIS / Data Collection Activity","text",true),FIELD("geographicArea","Geographic Area / Coordinates","text",true),FIELD("dataPurpose","Data to be Collected and Purpose","textarea",true),FIELD("dataCustodian","Data Custodian / Responsible Unit","text",true),FIELD("dataClassification","Data Classification","select",true,["Public","Internal","Confidential","Restricted"]),FIELD("fieldDates","Planned Collection Dates")],
  "Research / Knowledge Activity": [FIELD("researchTitle","Research / Knowledge Activity","text",true),FIELD("researchObjective","Research Question / Objective","textarea",true),FIELD("methodology","Methodology / Data Sources","textarea",true),FIELD("ethicsStatus","Ethics / Consent Requirement","select",true,["Approved","Not Required","Approval Pending","Not Yet Assessed"]),FIELD("outputs","Expected Outputs / Publication","textarea")],
  "Grant / Donor Application": [FIELD("grantName","Grant / Donor / Opportunity","text",true),FIELD("donorDeadline","Submission Deadline","date"),FIELD("grantObjective","Proposed Intervention / Objective","textarea",true),FIELD("estimatedAmount","Requested Grant Amount","number",true),FIELD("currency","Currency","select",true,["TZS","USD"]),FIELD("coFunding","Co-funding / Contribution","textarea"),FIELD("grantLead","Responsible Grant Lead / Unit","text",true)],
  "Resource Mobilisation": [FIELD("mobilisationTarget","Resource Mobilisation Target","text",true),FIELD("fundingSource","Prospective Donor / Partner"),FIELD("estimatedAmount","Target Value","number"),FIELD("currency","Currency","select",false,["TZS","USD"]),FIELD("mobilisationPlan","Engagement / Mobilisation Plan","textarea",true),FIELD("responsibleUnit","Responsible Unit","text",true)],
  "Donor Compliance / Reporting": [FIELD("grantName","Grant / Donor / Project","text",true),FIELD("reportingPeriod","Reporting Period","text",true),FIELD("donorRequirement","Donor Requirement / Deliverable","textarea",true),FIELD("submissionDeadline","Submission Deadline","date"),FIELD("responsibleUnit","Responsible Unit","text",true)],
  "Communication / Media Activity": [FIELD("communicationObjective","Communication Objective","textarea",true),FIELD("targetAudience","Target Audience","text",true),FIELD("channels","Proposed Channels","text"),FIELD("publicationDate","Proposed Publication / Activity Date","date"),FIELD("estimatedAmount","Estimated Cost","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "Publication / Public Information": [FIELD("publicationTitle","Publication / Information Title","text",true),FIELD("contentSummary","Content Summary","textarea",true),FIELD("audience","Intended Audience","text",true),FIELD("publicationChannel","Publication Channel","text"),FIELD("publicationDate","Proposed Release Date","date"),FIELD("clearanceRequired","Technical / Legal Clearance","select",true,["Yes","No"])],
  "Event / Outreach Activity": [FIELD("eventName","Event / Outreach Activity","text",true),FIELD("eventLocation","Venue / Location","text",true),FIELD("eventDate","Event Date","date",true),FIELD("targetParticipants","Target Participants","text"),FIELD("eventPurpose","Purpose / Programme","textarea",true),FIELD("estimatedAmount","Estimated Cost","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "Administrative Request": [FIELD("administrativeAction","Administrative Action","select",true,["Office Administration","Facilities","Transport","Records","Policy / Procedure","Other"]),FIELD("department","Responsible Department / Unit","text",true),FIELD("administrativeDetails","Details / Requirements","textarea",true),FIELD("estimatedAmount","Cost Implication","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "Policy / Institutional Decision": [FIELD("policyTitle","Policy / Decision Subject","text",true),FIELD("decisionSought","Decision Sought","textarea",true),FIELD("governingInstrument","Governing Instrument / Policy Basis","text",true),FIELD("consultation","Consultation / Stakeholders","textarea"),FIELD("effectiveDate","Proposed Effective Date","date")],
  "Risk / Compliance Exception": [FIELD("riskDescription","Risk / Compliance Issue","textarea",true),FIELD("riskLevel","Risk Level","select",true,["Low","Medium","High","Critical"]),FIELD("controlGap","Control Gap / Non-compliance","textarea",true),FIELD("mitigation","Mitigation / Corrective Action","textarea",true),FIELD("exceptionEndDate","Review / Expiry Date","date")],
  "Report / Publication Approval": [FIELD("reportTitle","Report / Publication Title","text",true),FIELD("reportPeriod","Reporting Period"),FIELD("reportAudience","Intended Audience","text",true),FIELD("approvalPurpose","Approval / Clearance Required","textarea",true),FIELD("submissionDeadline","Required Clearance Date","date")],
  "Records / Document Authorization": [FIELD("documentTitle","Document / Record Title","text",true),FIELD("documentReferenceInput","Document Reference"),FIELD("recordsAction","Records Action","select",true,["Create","Register","Classify","Release","Share","Archive","Supersede"]),FIELD("classification","Proposed Classification","select",true,["Public","Internal","Confidential","Restricted"]),FIELD("recordsJustification","Access / Records Justification","textarea",true)],
  "General Organizational Request": [FIELD("requestDetails","Request Details","textarea",true),FIELD("department","Responsible Department / Unit"),FIELD("estimatedAmount","Cost Implication","number"),FIELD("currency","Currency","select",false,["TZS","USD"])],
  "Emergency / Exception": [FIELD("emergencyNature","Emergency / Exception","textarea",true),FIELD("immediateRisk","Immediate Risk if Delayed","textarea",true),FIELD("temporaryControls","Temporary Controls","textarea",true),FIELD("estimatedAmount","Immediate Cost (if any)","number"),FIELD("currency","Currency","select",false,["TZS","USD"])]
});

export const ORGANIZATIONAL_CATEGORY_OPTIONS = Object.freeze(ORGANIZATIONAL_APPLICATIONS.map(item => Object.freeze({
  label: item.label,
  categories: Object.freeze(item.categories)
})));

export function getOrganizationalRequestFormFields(category) {
  const specific = CATEGORY_FORM_FIELDS[String(category || "")] || CATEGORY_FORM_FIELDS["General Organizational Request"];
  return Object.freeze([...COMMON_APPLICATION_FIELDS, ...specific]);
}
