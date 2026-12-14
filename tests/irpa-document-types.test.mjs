import test from "node:test";
import assert from "node:assert/strict";
import {IRPA_DOCUMENT_TYPES,IRPA_WORKFLOWS,IRPA_REGISTRATION_NUMBER,formatDocumentReference,amountInWords,documentPortalFor} from "../src/documents/irpaDocumentTypes.mjs";
test("ten document types have unique type-specific codes and portal assignments",()=>{
 assert.equal(Object.keys(IRPA_DOCUMENT_TYPES).length,10);
 assert.equal(new Set(Object.values(IRPA_DOCUMENT_TYPES).map(x=>x.code)).size,10);
 for(const [type,spec] of Object.entries(IRPA_DOCUMENT_TYPES)){assert.ok(spec.label);assert.ok(spec.fields.length);assert.ok(spec.portal);assert.equal(documentPortalFor(type),spec.portal);}
});
test("type-specific references are year-scoped and six-digit sequential identifiers",()=>{
 assert.equal(formatDocumentReference("PURCHASE_ORDER",2026,1),"IRPA-PO-2026-000001");
 assert.equal(formatDocumentReference("CASH_RECEIPT",2026,42),"IRPA-CR-2026-000042");
 assert.throws(()=>formatDocumentReference("UNKNOWN",2026,1));
});
test("registration number is the approved NGO registration number",()=>{for(const [type,spec] of Object.entries(IRPA_DOCUMENT_TYPES)){assert.equal(spec.registration?IRPA_REGISTRATION_NUMBER:null,spec.registration? "00NGO/R/5491":null);}});
test("procurement and donor workflows retain required linked-record order",()=>{
 assert.deepEqual(IRPA_WORKFLOWS.procurement,["REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","PAYMENT_VOUCHER"]);
 assert.deepEqual(IRPA_WORKFLOWS.donorFunding,["DONOR_INVOICE_FUND_REQUEST","CASH_RECEIPT"]);
});
test("amounts render in words for TZS and USD with minor units",()=>{
 assert.equal(amountInWords(1250.5,"TZS"),"one thousand two hundred fifty Tanzanian shillings and fifty cents only");
 assert.equal(amountInWords(20,"USD"),"twenty US dollars only");
 assert.throws(()=>amountInWords(-1,"TZS"));
 assert.equal(amountInWords(1.999,"TZS"),"two Tanzanian shillings only");
 assert.throws(()=>amountInWords(10,"EUR"));
});
