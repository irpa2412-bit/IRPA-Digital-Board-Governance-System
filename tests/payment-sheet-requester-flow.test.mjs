import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

test("requester must attest to returned signed-row review before dispatching authorisation",()=>{
 const requester=readFileSync(new URL("../src/pages/PaymentSheetRequesterPage.jsx",import.meta.url),"utf8");
 const gateway=readFileSync(new URL("../drive-gateway/src/paymentSheet.mjs",import.meta.url),"utf8");
 const router=readFileSync(new URL("../drive-gateway/src/paymentSheetRouter.mjs",import.meta.url),"utf8");
 assert.match(requester,/Requester review declaration/);
 assert.match(requester,/checkedBy/);
 assert.match(requester,/requesterDeclaration:\\{accepted:requesterCheckAccepted/);
 assert.match(gateway,/PAYMENT_SHEET_REQUESTER_CHECK_REQUIRED/);
 assert.match(gateway,/PAYMENT_SHEET_CHECKED_BY_REQUIRED/);
 assert.match(gateway,/requesterCheckDeclaration:record\\.requesterCheckDeclaration\\?\\{accepted:record\\.requesterCheckDeclaration\\.accepted===true/,"the requester overview returns the saved declaration state");
 assert.match(router,/requesterDeclaration:body\\?\\.requesterDeclaration,checkedBy:body\\?\\.checkedBy/);
});
