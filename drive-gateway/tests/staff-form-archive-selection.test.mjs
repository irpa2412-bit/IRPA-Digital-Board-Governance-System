import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");

test("staff forms require a registered active archive and resolve its canonical identity server-side",async()=>{
 const router=await read("src/staffFormWorkflowRouter.mjs");
 const ui=await read("../src/pages/EmployeePayments.jsx");
 const gateway=await read("src/index.js");
 assert.match(router,/\/api\/staff-form-workflow\/archives/);
 assert.match(router,/getFirestoreDocumentsByField\(env,"departmentArchives","status","Active"/);
 assert.match(router,/getFirestoreDocumentsByFieldIn\(env,"departmentArchives","status",\["Active","active","ACTIVE"\],who\.token,1000\)/);
 assert.match(gateway,/createStaffFormWorkflowRouter\(\{[^}]*getFirestoreDocumentsByFieldIn/);
 assert.match(router,/ARCHIVE_SELECTION_REQUIRED/);
 assert.match(router,/ARCHIVE_SELECTION_INVALID/);
 assert.match(router,/get\(env,who\.token,"departmentArchives",archiveId\)/);
 assert.match(router,/String\(archiveRecord\.status\|\|""\)\.toLowerCase\(\)!=="active"/);
 assert.match(router,/archiveReference=\{id:archiveId,name:clean\(archiveRecord\.name\),departmentId:clean\(archiveRecord\.departmentId\)/);
 assert.match(router,/recordOrigin:env\.IRPA_ENVIRONMENT==="production"\?"PRODUCTION":"TRIAL",archiveReference,signatureDeclaration/);
 assert.match(router,/archiveId:archiveReference\.id,archiveName:archiveReference\.name/);
 assert.match(gateway,/archiveReference:current\.archiveReference\|\|null/);
 assert.match(gateway,/"requestId","archiveReference"/);
 assert.match(ui,/Archive for tracing \*/);
 assert.match(ui,/archiveSetup\.archives/);
 assert.match(ui,/payload,archiveId/);
 assert.match(ui,/r\.archiveReference\?\.name/);
});

test("staff archive choice is required in the form UI and remains visible to requester and reviewer",async()=>{
 const ui=await read("../src/pages/EmployeePayments.jsx");
 assert.match(ui,/required value=\{archiveId\}/);
 assert.match(ui,/!archiveId\|\|!archives\.some\(item=>item\.id===archiveId\)/);
 assert.match(ui,/label:"Archive for tracing"/);
 assert.match(ui,/Archive: \{r\.archiveReference\?\.departmentName/);
});
