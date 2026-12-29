import { IRPA_DOCUMENT_TYPES } from "../documents/irpaDocumentTypes.mjs";
import {
  ORGANIZATIONAL_REQUEST_CATEGORIES,
  getOrganizationalRequestFormFields
} from "./organizationalApplicationRegistry.mjs";

export const FORM_TEMPLATE_APPROVAL_SCOPE = "FORM_TEMPLATE_AUTHORISATION";

const slug = value => String(value || "").trim().toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const labelField = value => String(value || "").replace(/([a-z])([A-Z])/g, "$1 $2")
  .replace(/[_-]+/g, " ").replace(/\b\w/g, char => char.toUpperCase());

const documentFields = spec => (spec.fields || []).map(name => ({
  name, label: labelField(name),
  type: /date/i.test(name) ? "date" : /(amount|value|cost|balance|quantity|number|days)/i.test(name) ? "number" : "text",
  required: false, options: []
}));

const staffField = (name, label, type="text", required=false, options=[], policy={}) =>
  Object.freeze({name,label,type,required,options:Object.freeze(options),fieldOwner:String(policy.fieldOwner||"APPLICANT").toUpperCase(),visibleFromStart:true,editableByStage:String(policy.editableByStage||policy.fieldOwner||"APPLICANT").toUpperCase()});

const leaveFields = Object.freeze([
  staffField("leaveType","Leave category","select",true,["Annual leave","Sick leave","Maternity leave","Paternity leave","Compassionate leave","Study leave","Unpaid leave","Special leave"]),
  staffField("leaveStartDate","Leave start date","date",true),
  staffField("leaveEndDate","Leave end date","date",true),
  staffField("workingDays","Working days requested","number",true),
  staffField("leaveBalance","Available leave balance (days)","number"),
  staffField("handoverOfficer","Handover officer","text",true),
  staffField("handoverNotes","Handover / coverage notes","textarea")
]);

const STAFF_FORMS = Object.freeze([
  {key:"SALARY_REQUEST",label:"Salary / Payroll Payment",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Payroll month / salary period","text",true)]},
  {key:"SALARY_ADVANCE_REQUEST",label:"Salary Advance Request",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("recoveryMonths","Recovery period (months)","number",true),staffField("monthlyRecovery","Monthly recovery amount","number",true)]},
  {key:"SPECIAL_LOAN_REQUEST",label:"Special Loan Request",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("loanPurpose","Loan purpose","textarea",true),staffField("loanTerms","Loan / recovery terms","textarea",true),staffField("urgencyJustification","Urgency justification","textarea",true),staffField("recoveryMonths","Repayment period (months)","number",true),staffField("monthlyRecovery","Monthly recovery amount","number",true)]},
  {key:"LEAVE_APPLICATION",label:"Staff Leave Application",fields:[...leaveFields]},
  {key:"SPECIAL_LEAVE_FORM",label:"Special Leave Form",workflowType:"LEAVE_APPLICATION",preset:{leaveType:"Special leave"},fields:leaveFields.map(field=>field.name==="leaveType"?{...field,options:["Special leave"]}:field)},
  {key:"LEAVE_EXTENSION_REQUEST",label:"Leave Extension Request",fields:[...leaveFields,staffField("leaveReference","Original leave approval reference","text",true)]},
  {key:"LEAVE_CANCELLATION_REQUEST",label:"Leave Cancellation Request",fields:[staffField("leaveReference","Original leave approval reference","text",true)]},
  {key:"RETURN_FROM_LEAVE_NOTICE",label:"Return from Leave / Resumption Notice",fields:[staffField("leaveReference","Original leave approval reference","text",true),staffField("returnDate","Actual return-to-duty date","date",true)]},
  {key:"ALLOWANCE_REQUEST",label:"Allowance Request",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("allowanceType","Allowance category","select",true,["Housing","Transport","Communication","Field","Other"]),staffField("paymentCategory","Payment category / entitlement basis","text",true)]},
  {key:"PER_DIEM_REQUEST",label:"Per Diem Request",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("dutyStation","Duty station / destination","text",true),staffField("travelDates","Travel dates / period","text",true)]},
  {key:"REIMBURSEMENT_REQUEST",label:"Reimbursement / Expense Claim",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("expenseCategory","Expense category","text",true),staffField("expenseDate","Expense date","date",true),staffField("receiptReference","Receipt / evidence reference","text",true)]},
  {key:"TRAVEL_EXPENSE_CLAIM",label:"Travel / Expense Claim",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("expenseCategory","Expense category","text",true),staffField("expenseDate","Expense date","date",true),staffField("receiptReference","Receipt / evidence reference","text",true)]},
  {key:"EMERGENCY_LOAN_REQUEST",label:"Emergency Loan Request",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("urgencyJustification","Urgency justification","textarea",true),staffField("recoveryMonths","Requested repayment period (months, maximum 60)","number",true),staffField("hrEligibilityStatus","HR eligibility decision","select",true,["ELIGIBLE","INELIGIBLE"],{fieldOwner:"HR",editableByStage:"HR"}),staffField("hrEligibilityNotes","HR eligibility notes","textarea",true,[],{fieldOwner:"HR",editableByStage:"HR"}),staffField("verifiedRepaymentSchedule","Finance-verified repayment schedule","textarea",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"}),staffField("monthlyRecovery","Finance-verified monthly recovery amount","number",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"})]},
  {key:"OTHER_EMPLOYEE_PAYMENT",label:"Other Employee Payment",fields:[staffField("amount","Amount","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("paymentCategory","Payment category","text",true),staffField("payee","Payee / beneficiary","text",true)]},
  {key:"FUNDS_AVAILABILITY_CONFIRMATION",label:"Funds Availability Confirmation",fields:[staffField("amount","Amount to be confirmed","number",true),staffField("currency","Currency","select",true,["TZS","USD"]),staffField("period","Period / claim date","text",true),staffField("programme","Programme / activity","text",true),staffField("budgetLine","Budget line / code","text",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"}),staffField("fundingSource","Funding source","text",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"}),staffField("availableBalance","Available budget balance","number",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"}),staffField("committedAmount","Existing commitments","number",false,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"}),staffField("confirmationBasis","Budget / ledger reference","text",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"}),staffField("availabilityNotes","Finance verification notes","textarea",true,[],{fieldOwner:"FINANCE",editableByStage:"FINANCE"})]}
].map(item=>Object.freeze({...item,fields:Object.freeze([
  ...item.fields,
  staffField("justification","Justification / details","textarea",true),
  staffField("supportingReference","Supporting document reference")
])})));

const workflowFor = (group, key, category, spec=null) => {
  if (group === "DOCUMENTS") {
    const portal=spec?.destinationPortal||spec?.portal||"";
    if(portal==="Finance Portfolio")return "/#/finance-forms/"+slug(key);
    if(portal==="Procurement Portal")return "/#/procurement-forms/"+slug(key);
    return "/#/documents/"+slug(key);
  }
  if (group === "STAFF") return "/#/staff-forms/" + slug(key);
  return "/#/organisational-forms/" + slug(category);
};

export function buildExecutableFormCatalog() {
  const documentForms = Object.entries(IRPA_DOCUMENT_TYPES)
    .filter(([, spec]) => spec.registration !== false)
    .map(([key, spec]) => ({
      id:"document-" + slug(key), formKey:key, group:"DOCUMENTS",
      label:spec.label, sourcePortal:spec.destinationPortal || spec.portal,
      workflowType:key, workflowPath:workflowFor("DOCUMENTS",key,null,spec),
      fields:documentFields(spec), preset:{}
    }));

  const staffForms = STAFF_FORMS.map(item => ({
    id:"staff-" + slug(item.key), formKey:item.key, group:"STAFF",
    label:item.label, sourcePortal:"Employee Payments",
    workflowType:item.workflowType || item.key,
    workflowPath:workflowFor("STAFF",item.key), fields:item.fields,
    preset:item.preset || {}
  }));

  const organisationalForms = ORGANIZATIONAL_REQUEST_CATEGORIES.map(category => ({
    id:"organisational-" + slug(category), formKey:category, group:"ORGANISATIONAL",
    label:category, sourcePortal:"Authorization & Approvals",
    workflowType:"ORGANISATIONAL_REQUEST",
    workflowPath:workflowFor("ORGANISATIONAL",slug(category),category),
    fields:getOrganizationalRequestFormFields(category).map(field => ({
      name:field.name,label:field.label,type:field.type,required:field.required,
      options:field.options || []
    })), preset:{requestCategory:category}
  }));

  return [...documentForms,...staffForms,...organisationalForms].map(form => ({
    ...form,
    workflowLabel:form.sourcePortal + " · " + form.label,
    authorisationScope:FORM_TEMPLATE_APPROVAL_SCOPE
  }));
}

export function formTemplateFingerprintPayload(form) {
  return JSON.stringify({
    id:form.id,formKey:form.formKey,group:form.group,label:form.label,
    sourcePortal:form.sourcePortal,workflowType:form.workflowType,
    workflowPath:form.workflowPath,fields:form.fields,preset:form.preset
  });
}

export function formTemplateDocumentId(formId, templateFingerprint="") {
  const key=String(formId || "").toUpperCase().replace(/[^A-Z0-9_-]/g,"-").slice(0,90);
  const version=String(templateFingerprint||"").slice(0,24).toUpperCase();
  return "FORM-" + key + (version?"-"+version:"");
}


export const FORM_TEMPLATE_FOLDER_LABELS = Object.freeze({
  DOCUMENTS: "Documents and Finance",
  STAFF: "Staff and employment",
  ORGANISATIONAL: "Other organisational forms"
});

export function formTemplateFolderFingerprintPayload(group, forms) {
  const key=String(group||"").trim().toUpperCase();
  return JSON.stringify({
    scopeType:"FOLDER",
    group:key,
    label:FORM_TEMPLATE_FOLDER_LABELS[key]||key,
    forms:forms.filter(form=>form.group===key)
      .map(form=>formTemplateFingerprintPayload(form))
      .sort()
  });
}

export function formTemplateFolderDocumentId(group, fingerprint="") {
  const key=String(group||"").trim().toUpperCase().replace(/[^A-Z0-9_-]/g,"-").slice(0,60);
  const version=String(fingerprint||"").slice(0,24).toUpperCase();
  return "FORM-FOLDER-"+key+(version?"-"+version:"");
}
