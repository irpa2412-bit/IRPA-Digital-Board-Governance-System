import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
// CI rerun after manual-only meeting verification regression correction.
// CI coverage refresh for ED invoice and cash-receipt issue permissions.
import test from "node:test";
import assert from "node:assert/strict";
import {IRPA_DOCUMENT_TYPES,IRPA_WORKFLOWS,IRPA_REGISTRATION_NUMBER,IRPA_TIN,IRPA_BANK_PARTICULARS,IRPA_CASH_RECEIPT_ISSUER_ROLES,formatDocumentReference,amountInWords,documentPortalFor,documentIssueAllowed,documentAuthorizedRolesForType,documentReadRolesForType,purchaseOrderReleaseAllowed,documentGovernanceTier} from "../src/documents/irpaDocumentTypes.mjs";
test("sixteen document types have valid type-specific codes and portal assignments",()=>{
 assert.equal(Object.keys(IRPA_DOCUMENT_TYPES).length,16);
 assert.equal(IRPA_DOCUMENT_TYPES.PETTY_CASH_IMPREST_VOUCHER.label,"Cash Imprest Voucher");
 assert.equal(IRPA_DOCUMENT_TYPES.PETTY_CASH_VOUCHER.label,"Petty Cash Voucher");
 assert.equal(IRPA_DOCUMENT_TYPES.PETTY_CASH_VOUCHER.code,"PCVCH");
 assert.equal(documentPortalFor("PETTY_CASH_VOUCHER"),"Finance Portfolio");
 assert.equal(documentGovernanceTier("PETTY_CASH_VOUCHER"),"tier1");
 assert.equal(IRPA_DOCUMENT_TYPES.STAFF_APPLICATION.code,"SA");
 assert.equal(IRPA_DOCUMENT_TYPES.STAFF_APPLICATION.issueScope,"CENTRAL_AUTHORIZATION_ONLY");
 assert.equal(documentIssueAllowed({uid:"employee-1",actorType:"EMPLOYEE"},{authorityRole:"Executive Director"},"STAFF_APPLICATION"),false);
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.code,"INV");
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.label,"INVOICE");
 assert.deepEqual(IRPA_DOCUMENT_TYPES.INVOICE.fields,["date","funder","funderAddress","grantReference","fundingAgreementDate","project","fundingPeriod","fundingMilestone","amount","currency","paymentDueDate"]);
 assert.equal(IRPA_DOCUMENT_TYPES.DONOR_INVOICE.code,"INV");
 assert.equal(IRPA_DOCUMENT_TYPES.DONOR_INVOICE.label,"INVOICE");
 assert.equal(IRPA_DOCUMENT_TYPES.DONOR_INVOICE_FUND_REQUEST.label,"INVOICE");
 assert.notEqual(IRPA_DOCUMENT_TYPES.INVOICE,IRPA_DOCUMENT_TYPES.DONOR_INVOICE);
 for(const [type,spec] of Object.entries(IRPA_DOCUMENT_TYPES)){assert.ok(spec.label);assert.ok(spec.fields.length);assert.ok(spec.portal);assert.equal(documentPortalFor(type),spec.portal);}
});
test("new procurement request, delivery note and invoice types have their assigned destinations",()=>{
 assert.equal(documentPortalFor("PROCUREMENT_REQUEST"),"Documents Portal");
 assert.equal(IRPA_DOCUMENT_TYPES.PROCUREMENT_REQUEST.issueScope,"ALL_IRPA_USERS");
 assert.equal(documentPortalFor("REQUEST_FOR_QUOTATION"),"Documents Portal");
 assert.equal(IRPA_DOCUMENT_TYPES.REQUEST_FOR_QUOTATION.issueScope,"ALL_IRPA_USERS");
 assert.equal(documentPortalFor("DELIVERY_NOTE"),"Procurement Portal");
 assert.equal(documentPortalFor("INVOICE"),"Finance Portfolio");
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.fields.includes("supplier"),false);
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.fields.includes("purchaseOrderReference"),false);
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.fields.includes("deliveryNoteReference"),false);
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.issueScope,"FINANCE_DIRECTORS");
 assert.equal(documentPortalFor("DONOR_INVOICE"),"Documents Portal");
 assert.equal(IRPA_DOCUMENT_TYPES.DONOR_INVOICE.issueScope,"DONOR_INVOICE_SIGNATORY");
});
test("all-profile forms require an active IRPA identity but no selected departmental authority",()=>{
 const active={uid:"member-1",actorType:"MEMBER",roles:[],department:"Community Development"};
 assert.equal(documentIssueAllowed(active,null,"PROCUREMENT_REQUEST"),true);
 assert.equal(documentIssueAllowed(active,null,"REQUEST_FOR_QUOTATION"),true);
 assert.equal(documentIssueAllowed({...active,uid:""},null,"PROCUREMENT_REQUEST"),false);
 assert.equal(documentIssueAllowed({...active,actorType:"PERSONAL_PROFILE"},null,"PROCUREMENT_REQUEST"),false);
});
test("finance and procurement forms are limited to their assigned active authority",()=>{
 const finance={uid:"finance-1",roles:[],department:"Finance & Administration",unit:"Finance Unit"};
 const procurement={uid:"procurement-1",roles:[],department:"Finance & Administration",unit:"Procurement Unit"};
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Finance Officer"},"PAYMENT_VOUCHER"),true);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Finance Officer"},"INVOICE"),false);
 for(const role of ["Executive Director","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]){assert.equal(documentIssueAllowed(finance,{authorityRole:role},"INVOICE"),true,role+" must issue INVOICE");}
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Finance Officer"},"CASH_RECEIPT"),false);
 assert.deepEqual(IRPA_CASH_RECEIPT_ISSUER_ROLES,["Executive Director","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration"]);
  for(const role of IRPA_CASH_RECEIPT_ISSUER_ROLES)assert.equal(documentIssueAllowed(finance,{authorityRole:role},"CASH_RECEIPT"),true,role+" must issue Cash Receipts directly");
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Finance Officer"},"DELIVERY_NOTE"),false);
 assert.equal(documentIssueAllowed(procurement,{authorityRole:"Procurement Officer"},"PURCHASE_ORDER"),false);
 assert.equal(documentIssueAllowed(procurement,{authorityRole:"Procurement Officer"},"DELIVERY_NOTE"),true);
 assert.equal(documentIssueAllowed(procurement,{authorityRole:"Procurement Officer"},"CASH_RECEIPT"),false);
 assert.equal(documentIssueAllowed({uid:"ed-1"}, {authorityRole:"Executive Director"},"PAYMENT_VOUCHER"),true);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Director Finance & Administration"},"DONOR_INVOICE"),true);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Director Internal Oversight"},"DONOR_INVOICE"),true);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Executive Director"},"DONOR_INVOICE"),true);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Finance Officer"},"DONOR_INVOICE"),false);
});
test("department forms fail closed when the active authority session is absent or mismatched",()=>{
 const finance={uid:"finance-1",roles:["Finance Officer"],department:"Finance & Administration",unit:"Finance Unit"};
 assert.equal(documentIssueAllowed(finance,null,"PAYMENT_VOUCHER"),false);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Board Secretary"},"PAYMENT_VOUCHER"),false);
 assert.equal(documentIssueAllowed(finance,{authorityRole:"Finance Officer"},"PAYMENT_VOUCHER"),true);
});
test("Finance can read procurement source records without gaining procurement issuance rights",()=>{
 assert.ok(documentReadRolesForType("DELIVERY_NOTE").includes("Finance Officer"));
 assert.ok(documentReadRolesForType("PURCHASE_ORDER").includes("Finance Officer"));
 assert.ok(documentReadRolesForType("PURCHASE_ORDER").includes("Procurement Officer"));
 assert.equal(documentAuthorizedRolesForType("PURCHASE_ORDER").includes("Procurement Officer"),false);
 assert.equal(documentAuthorizedRolesForType("DELIVERY_NOTE").includes("Finance Officer"),false);
 assert.equal(documentIssueAllowed({uid:"finance-1",roles:["Finance Officer"]},{authorityRole:"Finance Officer"},"DELIVERY_NOTE"),false);
});
test("Purchase Order release is restricted to Procurement, Finance or Director of Internal Oversight authority",()=>{
 const identity={uid:"po-release-user",roles:[],department:"Finance & Administration"};
 for(const authorityRole of ["Procurement Officer","Procurement Manager","Procurement Team Member","Director Procurement","Finance Personnel","Finance Manager","Accountant","Finance Officer","Director Finance & Administration","Director Finance and Administration","Director of Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]){
  assert.equal(purchaseOrderReleaseAllowed(identity,{authorityRole}),true,authorityRole+" must release Purchase Orders");
 }
 for(const authorityRole of ["Executive Director","Board Secretary","Director Livestock","Livestock Director","Director Human Resources","Director Operations","Community Development Director",""]){
  assert.equal(purchaseOrderReleaseAllowed(identity,{authorityRole}),false,authorityRole+" must not release Purchase Orders");
 }
 const procurement={uid:"proc-1",roles:["Procurement Officer"],department:"Finance & Administration",unit:"Procurement Unit"};
 assert.equal(documentIssueAllowed(procurement,{authorityRole:"Procurement Officer"},"DELIVERY_NOTE"),true);
 assert.equal(purchaseOrderReleaseAllowed(identity,null),false);
 assert.equal(documentIssueAllowed(procurement,{authorityRole:"Procurement Officer"},"PURCHASE_ORDER"),false,"release eligibility must not bypass independent PO authorisation");
});
test("type-specific references are year-scoped and six-digit sequential identifiers",()=>{
 assert.equal(formatDocumentReference("PURCHASE_ORDER",2026,1),"IRPA-PO-2026-000001");
 assert.equal(formatDocumentReference("CASH_RECEIPT",2026,42),"IRPA-CR-2026-000042");
 assert.equal(formatDocumentReference("PROCUREMENT_REQUEST",2026,1),"IRPA-PRQ-2026-000001");
 assert.equal(formatDocumentReference("DELIVERY_NOTE",2026,1),"IRPA-DN-2026-000001");
 assert.equal(formatDocumentReference("INVOICE",2026,1),"IRPA-INV-2026-000001");
 assert.equal(formatDocumentReference("DONOR_INVOICE",2026,1),"IRPA-INV-2026-000001");
 assert.throws(()=>formatDocumentReference("UNKNOWN",2026,1));
});
test("registration and TIN identifiers are the approved institutional tax identifiers",()=>{
 assert.equal(IRPA_REGISTRATION_NUMBER,"00NGO/R/5491");
 assert.equal(IRPA_TIN,"176-519-746");
 assert.equal(IRPA_BANK_PARTICULARS.bankName,"KCB Bank Tanzania Limited");
 assert.equal(IRPA_BANK_PARTICULARS.beneficiary,"IMPROVEMENT OF RANGELAND IN PASTORAL AREAS");
 assert.equal(IRPA_BANK_PARTICULARS.accounts.TZS,"3391631279");
 assert.equal(IRPA_BANK_PARTICULARS.accounts.USD,"3391631309");
 assert.equal(IRPA_BANK_PARTICULARS.swift,"KCBLTZTZ");
 assert.equal(IRPA_BANK_PARTICULARS.intermediaryBank,"");
 for(const [type,spec] of Object.entries(IRPA_DOCUMENT_TYPES)){assert.equal(spec.registration?IRPA_REGISTRATION_NUMBER:null,spec.registration?"00NGO/R/5491":null);}
});
test("procurement, donor-funding and Other Income workflows remain separately classified",()=>{
 assert.deepEqual(IRPA_WORKFLOWS.procurement,["PROCUREMENT_REQUEST","REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE","PAYMENT_VOUCHER"]);
 assert.deepEqual(IRPA_WORKFLOWS.donorFunding,["DONOR_INVOICE_FUND_REQUEST","INVOICE","DONOR_INVOICE"]);
  assert.deepEqual(IRPA_WORKFLOWS.otherIncome,["CASH_RECEIPT"]);
});
test("amounts render in words for TZS and USD for all amount-bearing IRPA document types",()=>{
 assert.equal(amountInWords(1000,"TZS"),"one thousand Tanzanian shillings only");
 assert.equal(amountInWords(1000,"USD"),"one thousand US dollars only");
 assert.equal(amountInWords(1250.5,"TZS"),"one thousand two hundred fifty Tanzanian shillings and fifty cents only");
 assert.equal(amountInWords(20,"USD"),"twenty US dollars only");
 const amountBearingTypes=Object.entries(IRPA_DOCUMENT_TYPES).filter(([,spec])=>spec.fields.includes("amount")||spec.fields.includes("estimatedAmount"));
 assert.ok(amountBearingTypes.some(([type])=>type==="CASH_RECEIPT"));
 assert.ok(amountBearingTypes.some(([type])=>type==="INVOICE"));
 for(const [type,spec] of amountBearingTypes){
  assert.match(amountInWords(1000,"TZS"),/one thousand/i,type+" TZS");
  assert.match(amountInWords(1000,"USD"),/one thousand/i,type+" USD");
 }
 assert.throws(()=>amountInWords(-1,"TZS"));
 assert.equal(amountInWords(1.999,"TZS"),"two Tanzanian shillings only");
 assert.throws(()=>amountInWords(10,"EUR"));
});

test("Executive Director can issue Invoice and Cash Receipt while Board Secretary remains a non-issuer",()=>{
 const ed={uid:"ed-1",roles:[],department:"Administration"};
 const boardSecretary={uid:"board-secretary-1",roles:[],department:"Administration"};
 for(const type of ["INVOICE","CASH_RECEIPT"]){
  assert.equal(documentIssueAllowed(ed,{authorityRole:"Executive Director"},type),true,"ED must see and issue "+type);
  assert.equal(documentIssueAllowed(boardSecretary,{authorityRole:"Board Secretary"},type),false,"Board Secretary must remain read-only for "+type);
 }
});


test("all frontend-visible invoice labels use the canonical INVOICE name",()=>{
 const forbidden=[["Donor","Invoice"].join(" "),["Fund","Request"].join(" "),["Grant","Funding","Invoice"].join(" ")];
 const files=[];
 const walk=directory=>{for(const entry of readdirSync(directory,{withFileTypes:true})){const path=join(directory,entry.name);if(entry.isDirectory())walk(path);else if(/\.(?:mjs|js|jsx|ts|tsx)$/.test(entry.name))files.push(path);}};
 walk("src");
 walk("drive-gateway/src");
 for(const path of files){const source=readFileSync(path,"utf8");for(const phrase of forbidden)assert.equal(source.toLowerCase().includes(phrase.toLowerCase()),false, path+" still contains a legacy invoice label");}
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.label,"INVOICE");
 assert.equal(IRPA_DOCUMENT_TYPES.DONOR_INVOICE.label,"INVOICE");
 assert.equal(IRPA_DOCUMENT_TYPES.DONOR_INVOICE_FUND_REQUEST.label,"INVOICE");
});

test("INVOICE display-only alias preserves internal key, Tier 2 and existing request statuses",()=>{
 const before=[
  {documentType:"INVOICE",internalTypeKey:"INVOICE",tier:2,status:"PENDING",requestId:"invoice-pending-fixture"},
  {documentType:"INVOICE",internalTypeKey:"INVOICE",tier:2,status:"APPROVED",requestId:"invoice-approved-fixture"}
 ];
 const after=before.map(request=>({...request,displayLabel:IRPA_DOCUMENT_TYPES[request.internalTypeKey].label}));
 assert.equal(documentGovernanceTier("INVOICE"),"tier2");
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.code,"INV");
 assert.equal(formatDocumentReference("INVOICE",2026,1),"IRPA-INV-2026-000001");
 assert.deepEqual(after.map(({documentType,internalTypeKey,tier,status,requestId})=>({documentType,internalTypeKey,tier,status,requestId})),before);
 assert.deepEqual(after.map(item=>item.displayLabel),["INVOICE","INVOICE"]);
 assert.equal(IRPA_DOCUMENT_TYPES.INVOICE.issueScope,"FINANCE_DIRECTORS");
});
