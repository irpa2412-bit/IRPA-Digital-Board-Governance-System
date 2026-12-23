import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("controlled archive retrieval renders every lifecycle stage and gate together without pagination or filters",async()=>{
 const page=await readFile(new URL("../src/components/DocumentRetrievalAccessPoint.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(page,/inboxView|In progress|role="tablist"|irpa-retrieval-stage|irpa-retrieval-archive|irpa-retrieval-classification|archive!==|classification!==|pageSize|pageRows|pageCount|setPage/);
 assert.match(page,/visible\.map/);
 assert.match(page,/FINAL_ARCHIVE/);
 assert.match(page,/PENDING_SIGNATURE/);
 assert.match(page,/WORKING/);
 assert.match(page,/SIGNED/);
 assert.match(page,/POST_SIGNATURE/);
 assert.match(page,/item\.status/);
 assert.match(page,/All authorized documents from every lifecycle stage and gate appear together in one register/);
});
test("PDF archive documents can be reviewed inline after Gateway retrieval and hash verification",async()=>{
 const page=await readFile(new URL("../src/components/DocumentRetrievalAccessPoint.jsx",import.meta.url),"utf8");
 assert.match(page,/downloadLifecycleDocument\(record\.documentId,record\.fileId\)/);
 assert.match(page,/Document opened for review/);
 assert.match(page,/<iframe title=\{preview\.title\}/);
 assert.match(page,/Close preview/);
});


test("owner-facing My Documents interfaces expose no delete action while deletion is under repair",async()=>{
 const lifecycle=await readFile(new URL("../src/pages/DocumentLifecycleModule.jsx",import.meta.url),"utf8");
 const signature=await readFile(new URL("../src/pages/SignaturePlatform.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(lifecycle,/Delete from My Profile|hideLifecyclePdfFromProfile/);
 assert.doesNotMatch(signature,/Delete My Copy|deleteMySignedDocumentCopy/);
});


test("Documents Storage Manager is read-only while recovery-safe deletion is repaired",async()=>{
 const manager=await readFile(new URL("../src/pages/DocumentsStorageManager.jsx",import.meta.url),"utf8");
 assert.match(manager,/Deletion controls/);
 assert.doesNotMatch(manager,/deleteDocumentsStorageItems|previewDocumentsStorageDeletion|Permanently delete|Review selected deletion|type="checkbox"/);
});


test("Gateway blocks every remaining legacy deletion entry point before Drive mutation",async()=>{
 const gateway=await readFile(new URL("../drive-gateway/src/index.js",import.meta.url),"utf8");
 assert.match(gateway,/url\.pathname === "\/api\/delete"[\s\S]{0,350}DOCUMENT_DELETION_SUSPENDED/);
 assert.doesNotMatch(gateway,/url\.pathname === "\/api\/delete"[\s\S]{0,350}deleteDriveFile\(request, env\)/);
 assert.match(gateway,/url\.pathname === "\/api\/signature\/distribution\/delete-copy"[\s\S]{0,350}PERSONAL_COPY_DELETION_SUSPENDED/);
 assert.doesNotMatch(gateway,/url\.pathname === "\/api\/signature\/distribution\/delete-copy"[\s\S]{0,350}deleteMySignatureCopy\(request, env\)/);
});
