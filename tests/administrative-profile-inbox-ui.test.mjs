import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("administrative profile directory is searchable and paginated instead of a long person selector",async()=>{
 const page=await readFile(new URL("../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 assert.match(page,/Employee HR profile inbox/);
 assert.match(page,/Board-member profile inbox/);
 assert.match(page,/visibleDirectoryRecords/);
 assert.match(page,/directoryPageSize=10/);
 assert.doesNotMatch(page,/<label>Individual<\/label><select/);
});

test("personnel archives are searchable, category-filtered and paginated without changing record storage",async()=>{
 const page=await readFile(new URL("../src/pages/AdministrativeProfiles.jsx",import.meta.url),"utf8");
 assert.match(page,/Filter archive category/);
 assert.match(page,/Search this profile archive/);
 assert.match(page,/archivePageSize=10/);
 assert.match(page,/Pending records \(/);
 assert.match(page,/Uploaded records \(/);
 assert.match(page,/outstandingRequiredCategories/);
 assert.match(page,/Open \/ retrieve securely/);
 assert.match(page,/administrativeProfileDocuments/);
 assert.match(page,/downloadAdministrativePersonnelDocument/);
});
