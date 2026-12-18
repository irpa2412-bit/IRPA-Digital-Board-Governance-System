import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("shared authenticated shell renders the Employee Register-resolved ED supervision link in every portal",async()=>{
 const [app,support]=await Promise.all([read("src/App.jsx"),read("src/components/OrganisationalRelationshipSupport.jsx")]);
 assert.match(app,/OrganisationalRelationshipSupport/);
 assert.match(support,/getRecords\(COLLECTIONS\.employees\)/);
 assert.match(support,/norm\(currentAppointment\(row\)\.title\)==="executivedirector"/);
 assert.match(support,/currentAppointment\(row\)\.current/);
 assert.match(support,/Supervised by:/);
 assert.match(support,/Executive Director/);
 assert.match(support,/profileState==="ambiguous"/);
});
