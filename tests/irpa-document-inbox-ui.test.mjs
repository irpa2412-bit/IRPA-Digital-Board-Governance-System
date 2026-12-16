import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("issued documents are separated into pending, completed and voided inboxes",async()=>{
 const page=await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 for(const label of ["Pending review (","Awaiting PDF (","Completed (","Voided (","registerPageSize=10","Previous","Next"])assert.ok(page.includes(label),label);
 assert.match(page,/registerBuckets=useMemo/);
 assert.match(page,/approvalStatus.*APPROVED/);
});

test("Executive Director must open the archived PDF and affirm review before approval",async()=>{
 const page=await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 assert.match(page,/downloadLifecycleDocument\(row\.documentId,row\.fileId\)/);
 assert.match(page,/<iframe title=\{"Archived PDF "/);
 assert.match(page,/I have opened and reviewed the complete document/);
 assert.match(page,/disabled={!reviewConfirmed/);
 assert.match(page,/{isExecutiveDirector&&<button type="button" className="secondary-button" onClick=\{\(\)=>openRegisterReview\(row\)\}/);
});

test("Board Secretary remains read-only and does not receive issued-PDF file references",async()=>{
 const page=await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 const gateway=await readFile(new URL("../drive-gateway/src/documentLifecycle.mjs",import.meta.url),"utf8");
 assert.match(page,/isExecutiveDirector&&<button type="button" className="secondary-button" onClick=\{\(\)=>openRegisterReview\(row\)\}/);
 assert.match(gateway,/expectedRole==="Executive Director"\?listedDocuments:listedDocuments\.map\(\(\{fileId,fileName,contentType,issuedByUid/);
});
