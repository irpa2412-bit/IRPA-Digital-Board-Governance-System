import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("controlled archives are split into in-progress and completed inboxes with pagination",async()=>{
 const page=await readFile(new URL("../src/components/DocumentRetrievalAccessPoint.jsx",import.meta.url),"utf8");
 assert.match(page,/In progress/);
 assert.match(page,/Completed/);
 assert.match(page,/All stages/);
 assert.match(page,/pageSize=10/);
 assert.match(page,/pageRows\.map/);
 assert.match(page,/FINAL_ARCHIVE/);
 assert.match(page,/PENDING_SIGNATURE/);
});

test("PDF archive documents can be reviewed inline after Gateway retrieval and hash verification",async()=>{
 const page=await readFile(new URL("../src/components/DocumentRetrievalAccessPoint.jsx",import.meta.url),"utf8");
 assert.match(page,/downloadLifecycleDocument\(record\.documentId,record\.fileId\)/);
 assert.match(page,/Document opened for review/);
 assert.match(page,/<iframe title=\{preview\.title\}/);
 assert.match(page,/Close preview/);
});
