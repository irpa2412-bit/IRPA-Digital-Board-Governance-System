import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("Board Members Portal displays a current Employee Register-resolved ED supervision profile",async()=>{
 const [page,component]=await Promise.all([read("src/pages/BoardMembers.jsx"),read("src/components/ExecutiveDirectorSupervisionLink.jsx")]);
 assert.match(page,/ExecutiveDirectorSupervisionLink/);
 assert.match(component,/getRecords\(COLLECTIONS\.employees\)/);
 assert.match(component,/norm\(currentAppointment\(row\)\.title\)==="executivedirector"/);
 assert.match(component,/currentAppointment\(row\)\.current/);
 assert.match(component,/Supervised by:/);
 assert.match(component,/profile details are unavailable/);
 assert.match(component,/state==="ambiguous"/);
});
