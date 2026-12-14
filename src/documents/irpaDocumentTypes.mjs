export const IRPA_DOCUMENT_TYPES = Object.freeze({
  CASH_RECEIPT:{label:"Cash Receipt",code:"CR",portal:"Finance Portfolio",department:"Finance",fields:["date","payer","amount","currency","purpose","receivedBy","donorFundRequestReference"],registration:true},
  PURCHASE_ORDER:{label:"Purchase Order",code:"PO",portal:"Procurement Portal",department:"Procurement",fields:["date","supplier","items","amount","currency","deliveryTerms","approvedBy","requestForQuotationReference"],registration:true},
  PAYMENT_VOUCHER:{label:"Payment Voucher",code:"PV",portal:"Finance Portfolio",department:"Finance",fields:["date","payee","amount","currency","purpose","accountCode","preparedBy","approvedBy","goodsReceivedNoteReference"],registration:true},
  REQUEST_FOR_QUOTATION:{label:"Request for Quotation",code:"RFQ",portal:"Procurement Portal",department:"Procurement",fields:["date","supplier","items","closingDate","deliveryTerms","issuedBy"],registration:true},
  GOODS_SERVICES_RECEIVED_NOTE:{label:"Goods/Services Received Note",code:"GRN",portal:"Procurement Portal",department:"Procurement",fields:["date","purchaseOrderReference","supplier","items","receivedBy","inspection"],registration:true},
  DONOR_INVOICE_FUND_REQUEST:{label:"Donor Invoice / Fund Request",code:"DFR",portal:"Finance Portfolio",department:"Finance",fields:["date","donor","project","amount","currency","budgetLine","preparedBy","approvedBy"],registration:true},
  PETTY_CASH_IMPREST_VOUCHER:{label:"Petty Cash Imprest Voucher",code:"PCV",portal:"Finance Portfolio",department:"Finance",fields:["date","custodian","amount","currency","purpose","retirementDate","approvedBy"],registration:true},
  EXPENSE_CLAIM_TRAVEL_AUTHORISATION:{label:"Expense Claim / Travel Authorisation",code:"ETA",portal:"Finance Portfolio",department:"Finance",fields:["date","claimant","destination","purpose","amount","currency","travelDates","approvedBy"],registration:true},
  DONOR_FINANCIAL_REPORT:{label:"Donor Financial Report",code:"DFRPT",portal:"Finance Portfolio",department:"Finance",fields:["date","donor","project","periodStart","periodEnd","currency","preparedBy","approvedBy"],registration:true},
  DOCUMENT_REGISTER:{label:"Document Register",code:"REG",portal:"Documents Portal",department:"Administration",fields:["date","title","documentType","classification","custodian"],registration:false}
});
export const IRPA_WORKFLOWS=Object.freeze({
 procurement:["REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","PAYMENT_VOUCHER"],
 donorFunding:["DONOR_INVOICE_FUND_REQUEST","CASH_RECEIPT"]
});
export const IRPA_REGISTRATION_NUMBER="00NGO/R/5491";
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
export function documentAuthorityAllows(actor,action,type){
 const spec=IRPA_DOCUMENT_TYPES[type];if(!spec)return false;
 const office=String(actor?.activeAuthority||"").toUpperCase();
 const role=String(actor?.role||"").toLowerCase();
 if(action==="ISSUE"||action==="VOID"||action==="APPROVE")return office==="EXECUTIVE_DIRECTOR"&&actor?.active===true;
 if(action==="GOVERNANCE_REGISTER")return ["EXECUTIVE_DIRECTOR","BOARD_SECRETARY"].includes(office)&&actor?.active===true;
 if(action==="BOARD_RECORD")return office==="BOARD_SECRETARY"&&actor?.active===true;
 return actor?.active===true&&(role==="administrator"||actor?.department===spec.department||actor?.uid===actor?.ownerUid);
}
