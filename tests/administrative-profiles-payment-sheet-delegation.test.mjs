import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync("src/pages/AdministrativeProfiles.jsx","utf8");

test("ED delegation picker offers current Employee Register appointments for a Payment Sheet-only approver grant",()=>{
 assert.match(source,/paymentSheetEmployees/);
 assert.match(source,/approverForm\.docTypes\[0\]==="PAYMENT_SHEET"&&\["FINANCE","BOTH"\]\.includes\(approverForm\.portal\)\?paymentSheetEmployees:approverEmployees/);
 assert.match(source,/Payment Sheet authority is APPROVER-only/);
});

test("Payment Sheet is excluded from initiator grant selections",()=>{
 assert.match(source,/approverForm\.grantType==="INITIATOR"&&item\.value==="PAYMENT_SHEET"/);
 assert.match(source,/grantType:e\.target\.value,employeeUid:"",docTypes:e\.target\.value==="INITIATOR"\?\(old\.docTypes\|\|\[\]\)\.filter\(value=>value!=="PAYMENT_SHEET"\)/);
});

test("ordinary approver and initiator employee pickers remain separate",()=>{
 assert.match(source,/approverForm\.grantType==="INITIATOR"\?initiatorEmployees:/);
 assert.match(source,/paymentSheetEmployees:approverEmployees/);
});
