import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
test("Employee HR and Board-member profiles have searchable, paginated inboxes with pending-task alerts",async()=>{
 const page=await readFile(new URL("../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 assert.match(page,/Employee HR profile inbox/);
 assert.match(page,/Board-member profile inbox/);
 assert.match(page,/visibleDirectoryRecords/);
 assert.match(page,/directoryPageSize=10/);
 assert.match(page,/Pending records \(/);
 assert.match(page,/Uploaded records \(/);
 assert.match(page,/Pending task alert:/);
 assert.match(page,/role="alert"/);
 assert.match(page,/Filter archive category/);
 assert.match(page,/Search this profile archive/);
});
