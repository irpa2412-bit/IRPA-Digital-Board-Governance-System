import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("Board Members Portal assigns supervision to the current Board Secretary",async()=>{
 const page=await read("src/pages/BoardMembers.jsx");
 assert.match(page,/BoardSecretarySupervisionLink records=\{records\}/);
 assert.match(page,/norm\(row\?\.boardPosition\|\|row\?\.position\)==="boardsecretary"/);
 assert.match(page,/isCurrentBoardSecretary\(row\)/);\n assert.match(page,/T23:59:59\\.999/);
 assert.match(page,/Supervised by:/);
 assert.match(page,/Board Secretary — Board Member Register profile/);
 assert.match(page,/More than one active Board Secretary appointment/);
 assert.match(page,/Current Board Secretary profile details are unavailable/);
 assert.doesNotMatch(page,/ExecutiveDirectorSupervisionLink|Supervised by:\s*Executive Director/);
});
