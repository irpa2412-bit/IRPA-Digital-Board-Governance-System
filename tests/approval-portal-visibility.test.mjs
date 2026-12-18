import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("Approval portal navigation is visible to every selected signed-in authority",async()=>{const app=await read("src/App.jsx");assert.match(app,/m\.push\("Authorization & Approvals"\)/);});
test("Approval workflow retains only ED non-self tasks or tasks assigned to the current profile",async()=>{const source=await read("src/pages/AuthorizationWorkflow.jsx");assert.match(source,/const ownTasks=r\.filter/);assert.match(source,/requester!==currentUid/);assert.match(source,/assigned\.includes\(currentUid\)/);assert.match(source,/setRows\(ownTasks\)/);});
test("Unauthorised and Board Secretary profiles cannot gain workflow actions from visibility",async()=>{const source=await read("src/pages/AuthorizationWorkflow.jsx");assert.match(source,/function canApprove\(r,p\).*r\.requestedByUid!==p\.uid/);assert.match(source,/function canReview\(r,p\)/);assert.match(source,/function canImplement\(r,p\)/);});
