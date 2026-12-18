import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("Board Members Portal displays a current Employee Register-resolved ED supervision profile",async()=>{
 const page=await read("src/pages/BoardMembers.jsx");
 assert.match(page,/ExecutiveDirectorSupervisionLink/);
 assert.match(page,/getRecords\(COLLECTIONS\.employees\)/);
 assert.match(page,/norm\(currentAppointment\(row\)\.title\)==="executivedirector"/);
 assert.match(page,/currentAppointment\(row\)\.current/);
 assert.match(page,/Supervised by:/);
 assert.match(page,/profile details are unavailable/);
 assert.match(page,/state==="ambiguous"/);
});
