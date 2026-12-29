import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
test("issued document register has pending, awaiting PDF, completed and voided inboxes",async()=>{
 const page=await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 for(const label of ["Pending review (","Awaiting PDF (","Completed (","Voided (","registerPageSize=10","Previous","Next"])assert.ok(page.includes(label),label);
 assert.match(page,/registerBuckets=useMemo/);
 assert.match(page,/issued document\(s\) are awaiting Executive Director review/);
 assert.match(page,/issued document\(s\) are awaiting their archived PDF/);
});
test("ED reviews the archived PDF before approval; Board Secretary remains read-only",async()=>{
 const page=await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 const gateway=await readFile(new URL("../drive-gateway/src/documentLifecycle.mjs",import.meta.url),"utf8");
 assert.match(page,/downloadLifecycleDocument\(row\.documentId,row\.fileId\)/);
 assert.match(page,/<iframe title=\{"Archived PDF "/);
 assert.match(page,/I have opened and reviewed the complete document/);
 assert.match(page,/disabled={!reviewConfirmed/);
 assert.match(page,/PDF file references and approval actions remain unavailable in this authority/);
 assert.match(gateway,/expectedRole==="Executive Director"\?listedDocuments:listedDocuments\.map\(\(\{fileId,fileName,contentType,issuedByUid/);
});
test("document inbox view state is initialized before derived rows (no TDZ)",async()=>{
 const page=await readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
 assert.ok(page.indexOf('const [registerView,setRegisterView]=useState("PENDING")')<page.indexOf("const registerBuckets=useMemo"));
 assert.ok(page.indexOf('const [registerPage,setRegisterPage]=useState(1)')<page.indexOf("const pagedRegisterRows="));
});
