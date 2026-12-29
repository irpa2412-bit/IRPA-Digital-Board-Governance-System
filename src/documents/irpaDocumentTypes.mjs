export const IRPA_DOCUMENT_TYPES = Object.freeze({
  PROCUREMENT_REQUEST:{label:"Procurement Request",code:"PRQ",portal:"Documents Portal",department:"Procurement",issueScope:"ALL_IRPA_USERS",fields:["date","requester","department","unit","title","description","estimatedAmount","currency","procurementMethod","requiredByDate"],registration:true},
  REQUEST_FOR_QUOTATION:{label:"Request for Quotation",code:"RFQ",portal:"Documents Portal",destinationPortal:"Procurement Portal",initiationMode:"PROCUREMENT_PORTAL_ONLY",department:"Procurement",issueScope:"ALL_IRPA_USERS",fields:["date","procurementRequestReference","supplier","items","closingDate","deliveryTerms","issuedBy"],registration:true},
  PURCHASE_ORDER:{label:"Purchase Order",code:"PO",portal:"Procurement Portal",department:"Procurement",issueScope:"PROCUREMENT_APPROVER",fields:["date","supplier","items","amount","currency","deliveryTerms","approvedBy","requestForQuotationReference"],registration:true},
  GOODS_SERVICES_RECEIVED_NOTE:{label:"Goods/Services Received Note",code:"GRN",portal:"Procurement Portal",department:"Procurement",issueScope:"PROCUREMENT",fields:["date","purchaseOrderReference","supplier","items","receivedBy","inspection"],registration:true},
  DELIVERY_NOTE:{label:"Delivery Note",code:"DN",portal:"Procurement Portal",department:"Procurement",issueScope:"PROCUREMENT",fields:["date","deliveryNoteNumber","purchaseOrderReference","supplier","items","deliveredBy","receivedBy","condition","inspection"],registration:true},
  PAYMENT_VOUCHER:{label:"Payment Voucher",code:"PV",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE",fields:["date","payee","amount","currency","purpose","accountCode","preparedBy","approvedBy","goodsReceivedNoteReference","supplierInvoiceReference"],registration:true},
  INVOICE:{label:"INVOICE",code:"INV",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE_DIRECTORS",fields:["date","funder","funderAddress","grantReference","fundingAgreementDate","project","fundingPeriod","fundingMilestone","amount","currency","paymentDueDate"],registration:true},
  DONOR_INVOICE_FUND_REQUEST:{label:"INVOICE",code:"DFR",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE",fields:["date","donor","project","amount","currency","budgetLine","preparedBy","approvedBy"],registration:true},
  CASH_RECEIPT:{label:"Cash Receipt",code:"CR",portal:"Finance Portfolio",department:"Finance",issueScope:"CASH_RECEIPT_DIRECTORATE",fields:["date","payer","amount","currency","paymentMethod","sourceReference"],registration:true},
  DONOR_INVOICE:{label:"INVOICE",code:"INV",portal:"Documents Portal",department:"Finance",issueScope:"DONOR_INVOICE_SIGNATORY",fields:["date","funder","funderAddress","grantReference","fundingAgreementDate","project","fundingPeriod","fundingMilestone","amount","currency","paymentDueDate"],registration:true},
  EXPENSE_CLAIM_TRAVEL_AUTHORISATION:{label:"Expense Claim / Travel Authorisation",code:"ETA",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE",fields:["date","claimant","destination","purpose","amount","currency","travelDates","approvedBy"],registration:true},
  PETTY_CASH_IMPREST_VOUCHER:{label:"Cash Imprest Voucher",code:"PCV",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE",fields:["date","custodian","amount","currency","purpose","retirementDate","approvedBy"],registration:true},
  PETTY_CASH_VOUCHER:{label:"Petty Cash Voucher",code:"PCVCH",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE",fields:["date","payee","amount","currency","purpose","accountCode","preparedBy","approvedBy","supportingReference"],registration:true},
  DONOR_FINANCIAL_REPORT:{label:"Donor Financial Report",code:"DFRPT",portal:"Finance Portfolio",department:"Finance",issueScope:"FINANCE",fields:["date","donor","project","periodStart","periodEnd","currency","preparedBy","approvedBy"],registration:true},
  STAFF_APPLICATION:{label:"Staff Application",code:"SA",portal:"Staff Applications",department:"Human Resources",issueScope:"CENTRAL_AUTHORIZATION_ONLY",fields:["date","requestId","formType","requesterName","requesterEmployeeNumber","requesterAppointment","applicationPayload","authorisingOffice","authorisingOfficerName","authorisingOfficerRole","authorisedAt","financeStatus","paymentTransactionReference","signatureEnvelopeId","signatureFinalHash"],registration:true},
  DOCUMENT_REGISTER:{label:"Document Register",code:"REG",portal:"Documents Portal",department:"Administration",issueScope:"GOVERNANCE",fields:["date","title","documentType","classification","custodian"],registration:false}
});

export const IRPA_DOCUMENT_GOVERNANCE_TIERS=Object.freeze({
  tier1:Object.freeze(["PAYMENT_VOUCHER","PURCHASE_ORDER","EXPENSE_CLAIM_TRAVEL_AUTHORISATION","PETTY_CASH_IMPREST_VOUCHER","PETTY_CASH_VOUCHER","PROCUREMENT_REQUEST"]),
  tier2:Object.freeze(["DONOR_FINANCIAL_REPORT","DONOR_INVOICE_FUND_REQUEST","DONOR_INVOICE","REQUEST_FOR_QUOTATION","INVOICE","CASH_RECEIPT"]),
  tier3:Object.freeze(["GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE"]),
  readOnly:Object.freeze(["DOCUMENT_REGISTER"])
});
export const IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES=Object.freeze(["CASH_RECEIPT"]);
export const IRPA_OTHER_INCOME_CATEGORIES=Object.freeze([
 {value:"MEMBERSHIP",label:"Membership"},
 {value:"TRAINING_EVENT_FEES",label:"Training and event fees"},
 {value:"PUBLICATIONS_MATERIALS",label:"Publications and materials"},
 {value:"SERVICE_CONSULTANCY",label:"Service and consultancy"},
 {value:"INTEREST_BANK",label:"Interest and bank income"},
 {value:"ASSET_DISPOSAL",label:"Asset disposal"},
 {value:"REFUNDS_RECOVERIES",label:"Refunds and recoveries"},
 {value:"OTHER_NON_DONOR",label:"Other non-donor income (explanation required)",requiresExplanation:true}
]);
export const IRPA_INVOICE_SIGNATORY_ROLES=Object.freeze(["Executive Director","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]);
export const IRPA_FINANCE_DOCUMENT_DIRECTOR_ROLES=Object.freeze(["Executive Director","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]);
export const IRPA_CASH_RECEIPT_ISSUER_ROLES=Object.freeze([
 "Executive Director","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director",
 "Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration"
]);
export const IRPA_CASH_RECEIPT_RECONCILER_ROLES=Object.freeze([
 ...IRPA_CASH_RECEIPT_ISSUER_ROLES,"Finance Personnel","Finance Manager","Accountant","Finance Officer"
]);
export const IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE=Object.freeze(Object.fromEntries(
  Object.entries(IRPA_DOCUMENT_GOVERNANCE_TIERS).flatMap(([tier,types])=>types.map(type=>[type,tier]))
));
export function documentGovernanceTier(type){return IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE[type]||null;}

export const IRPA_WORKFLOWS=Object.freeze({
 procurement:["PROCUREMENT_REQUEST","REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE","PAYMENT_VOUCHER"],
 donorFunding:["DONOR_INVOICE_FUND_REQUEST","INVOICE","DONOR_INVOICE"],
 otherIncome:["CASH_RECEIPT"]
});
export const IRPA_REGISTRATION_NUMBER="00NGO/R/5491";
export const IRPA_TIN="176-519-746";
export const IRPA_BANK_PARTICULARS=Object.freeze({bankName:"KCB Bank Tanzania Limited",branch:"Arusha PAPU",branchAddress:"PAPU Tower, Arusha, Tanzania",bankAddress:"P.O. Box 804, Dar es Salaam, Tanzania",beneficiary:"IMPROVEMENT OF RANGELAND IN PASTORAL AREAS",swift:"KCBLTZTZ",accounts:Object.freeze({TZS:"3391631279",USD:"3391631309"}),intermediaryBank:"",paymentReference:"Quote the invoice UID"});
export function formatDocumentReference(type,year,sequence){
 const spec=IRPA_DOCUMENT_TYPES[type];if(!spec)throw new Error("Unsupported IRPA document type.");
 if(!Number.isInteger(year)||year<2000||year>9999||!Number.isSafeInteger(sequence)||sequence<1)throw new Error("Invalid document reference components.");
 return "IRPA-"+spec.code+"-"+year+"-"+String(sequence).padStart(6,"0");
}
const ones=["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const tens=["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
function underThousand(n){let out=[];if(n>=100){out.push(ones[Math.floor(n/100)],"hundred");n%=100;}if(n>=20){out.push(tens[Math.floor(n/10)]);if(n%10)out.push(ones[n%10]);}else if(n)out.push(ones[n]);return out.join(" ");}
export function amountInWords(value,currency="TZS"){
 const n=Number(value);if(!Number.isFinite(n)||n<0||n>999999999999.99)throw new Error("Amount must be a non-negative valid monetary value.");
 const currencyCode=String(currency||"TZS").toUpperCase();if(!["TZS","USD"].includes(currencyCode))throw new Error("Supported currencies are TZS and USD.");
 const totalMinor=Math.round(n*100),whole=Math.floor(totalMinor/100),minor=totalMinor%100;
 const scales=["","thousand","million","billion"];
 let rest=whole,parts=[],i=0;while(rest>0){const group=rest%1000;if(group)parts.unshift([underThousand(group),scales[i]].filter(Boolean).join(" "));rest=Math.floor(rest/1000);i++;}
 const names={TZS:["Tanzanian shillings","cents"],USD:["US dollars","cents"]};const [major,minorName]=names[currencyCode];
 return (parts.join(" ")||"zero")+" "+major+(minor?" and "+underThousand(minor)+" "+minorName:"")+" only";
}
export function documentPortalFor(type){return IRPA_DOCUMENT_TYPES[type]?.portal||null;}
export function documentDestinationPortalFor(type){const spec=IRPA_DOCUMENT_TYPES[type];return spec?.destinationPortal||spec?.portal||null;}
const FINANCE_AUTHORITY_ROLES=Object.freeze(["Finance Personnel","Finance Manager","Accountant","Finance Officer","Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"]);
const PROCUREMENT_AUTHORITY_ROLES=Object.freeze(["Procurement Officer","Procurement Manager","Procurement Team Member","Executive Director"]);
const PROCUREMENT_APPROVER_ROLES=Object.freeze(["Procurement Manager","Executive Director","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Operations","Outreach Director","Community Development Director","Environment Director"]);
export const PURCHASE_ORDER_RELEASE_ROLES=Object.freeze(["Procurement Officer","Procurement Manager","Procurement Team Member","Director Procurement","Finance Personnel","Finance Manager","Accountant","Finance Officer","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]);
const GOVERNANCE_AUTHORITY_ROLES=Object.freeze(["Executive Director","Board Secretary"]);
export function documentAuthorizedRolesForType(type){
 const scope=IRPA_DOCUMENT_TYPES[type]?.issueScope;
 if(scope==="ALL_IRPA_USERS"||scope==="CENTRAL_AUTHORIZATION_ONLY")return [];
 if(scope==="FINANCE")return [...FINANCE_AUTHORITY_ROLES];
 if(scope==="FINANCE_DIRECTORS")return [...IRPA_FINANCE_DOCUMENT_DIRECTOR_ROLES];
 if(scope==="DONOR_INVOICE_SIGNATORY")return [...IRPA_INVOICE_SIGNATORY_ROLES];
 if(scope==="CASH_RECEIPT_DIRECTORATE")return [...IRPA_CASH_RECEIPT_ISSUER_ROLES];
 if(scope==="PROCUREMENT")return [...PROCUREMENT_AUTHORITY_ROLES];
 if(scope==="PROCUREMENT_APPROVER")return [...PROCUREMENT_APPROVER_ROLES];
 if(scope==="GOVERNANCE")return [...GOVERNANCE_AUTHORITY_ROLES];
 return [];
}
export function documentReadRolesForType(type){
 if(type==="CASH_RECEIPT")return [...IRPA_CASH_RECEIPT_RECONCILER_ROLES];
 const scope=IRPA_DOCUMENT_TYPES[type]?.issueScope;
 const roles=documentAuthorizedRolesForType(type);
 if(scope==="PROCUREMENT"||scope==="PROCUREMENT_APPROVER")return [...new Set([...roles,...PROCUREMENT_AUTHORITY_ROLES,...FINANCE_AUTHORITY_ROLES])];
 return roles;
}
export function purchaseOrderReleaseAllowed(identity,authoritySession){
 if(!identity?.uid)return false;
 const authority=String(authoritySession?.authorityRole||"").trim();
 return Boolean(authority)&&PURCHASE_ORDER_RELEASE_ROLES.includes(authority);
}
export function documentIssueAllowed(identity,authoritySession,type){
 const spec=IRPA_DOCUMENT_TYPES[type];if(!spec||!identity?.uid)return false;
 if(spec.issueScope==="CENTRAL_AUTHORIZATION_ONLY")return false;
 if(spec.issueScope==="ALL_IRPA_USERS")return ["EMPLOYEE","MEMBER","ADMINISTRATOR"].includes(identity.actorType);
 const authority=String(authoritySession?.authorityRole||"").trim();
 return Boolean(authority)&&documentAuthorizedRolesForType(type).includes(authority);
}
export function documentDirectIssueAllowed(identity,authoritySession,type){
 const spec=IRPA_DOCUMENT_TYPES[type];if(!spec||!identity?.uid)return false;
 if(spec.initiationMode==="CENTRAL_AUTHORIZATION_ONLY")return false;
 if(spec.initiationMode==="PROCUREMENT_PORTAL_ONLY"){const authority=String(authoritySession?.authorityRole||"").trim();return Boolean(authority)&&PROCUREMENT_AUTHORITY_ROLES.includes(authority);}
 return documentIssueAllowed(identity,authoritySession,type);
}
export function documentAuthorityAllows(actor,action,type){
 const spec=IRPA_DOCUMENT_TYPES[type];if(!spec)return false;
 const office=String(actor?.activeAuthority||"").toUpperCase();
 if(action==="ISSUE")return actor?.active===true&&documentDirectIssueAllowed(actor?.identity,actor?.session,type);
 if(action==="VOID"||action==="APPROVE")return office==="EXECUTIVE_DIRECTOR"&&actor?.active===true;
 if(action==="GOVERNANCE_REGISTER")return ["EXECUTIVE_DIRECTOR","BOARD_SECRETARY"].includes(office)&&actor?.active===true;
 if(action==="BOARD_RECORD")return office==="BOARD_SECRETARY"&&actor?.active===true;
 return actor?.active===true&&(actor?.role==="administrator"||actor?.department===spec.department||actor?.uid===actor?.ownerUid);
}
