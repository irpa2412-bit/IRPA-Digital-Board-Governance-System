import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {test} from "node:test";
import assert from "node:assert/strict";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=relative=>readFileSync(path.join(root,relative),"utf8");

test("Finance portal exposes the assigned-attendant archive, compiled pages and optional mobile verification evidence",()=>{
 const inbox=read("src/pages/PaymentSheetFinanceInbox.jsx");
 assert.ok(inbox.includes("Authorised Payment Sheets · Finance archive"));
 assert.ok(inbox.includes("Download final compiled authorised pages"));
 assert.ok(inbox.includes("uploadVerification"));
 assert.ok(inbox.includes("downloadVerification"));
 assert.ok(inbox.includes("Optional verification attachment (PDF, PNG or JPEG; max 5 MB)"));
 assert.ok(inbox.includes("Mobile number verified"));
 assert.ok(inbox.includes("does not mark payments as paid or execute payments"));
 assert.ok(!inbox.includes("Mark as paid"));
});

test("Gateway keeps Finance attachments private, integrity checked and UID-bound",()=>{
 const service=read("drive-gateway/src/paymentSheet.mjs");
 const router=read("drive-gateway/src/paymentSheetRouter.mjs");
 assert.ok(service.includes("saveFinanceVerificationAttachment"));
 assert.ok(service.includes("financeVerificationAttachment"));
 assert.ok(service.includes("PAYMENT_SHEET_MOBILE_VERIFICATION_NOT_COMPLETE"));
 assert.ok(service.includes("PAYMENT_SHEET_FINANCE_VERIFICATION_HASH_MISMATCH"));
 assert.ok(service.includes("financeCompiledPdf"));
 assert.ok(service.includes("currentFinanceAttendantForRecord"));
 assert.ok(router.includes("finance-verification"));
 assert.ok(router.includes("finance-compiled\\.pdf"));
});

test("recipient delivery page requires verified recipient access and never uses the signing-token route",()=>{
 const page=read("src/pages/PaymentSheetDeliveryPage.jsx");
 const route=read("src/utils/signature/paymentSheetRoute.mjs");
 assert.ok(page.includes("user.emailVerified!==true"));
 assert.ok(page.includes("finance-compiled.pdf"));
 assert.ok(page.includes("/delivery/"));
 assert.ok(route.includes("paymentDelivery"));
 assert.ok(!page.includes("emailSignToken"));
});
