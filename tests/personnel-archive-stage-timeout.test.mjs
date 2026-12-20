import test from "node:test";
import assert from "node:assert/strict";
import {runPersonnelArchiveStage,PERSONNEL_ARCHIVE_STAGE_TIMEOUT_MS} from "../src/pages/personnelArchiveTimeout.mjs";

test("personnel archive stages have a bounded default timeout and emit pending/completed evidence",async()=>{
 assert.equal(PERSONNEL_ARCHIVE_STAGE_TIMEOUT_MS,20_000);
 const evidence=[];
 const value=await runPersonnelArchiveStage("PROFILE_READ",async()=>"profile",{onStage:item=>evidence.push(item)});
 assert.equal(value,"profile");
 assert.deepEqual(evidence.map(item=>item.status),["PENDING","COMPLETED"]);
 assert.ok(evidence.every(item=>item.stage==="PROFILE_READ"&&Number.isFinite(item.elapsedMs)));
});

test("personnel archive timeout identifies the exact stage and prevents subsequent stages",async()=>{
 const evidence=[];let nextStageCalled=false;
 try{
  await runPersonnelArchiveStage("DRIVE_FILE_UPLOAD",()=>new Promise(resolve=>setTimeout(()=>resolve("late"),40)),{timeoutMs:5,onStage:item=>evidence.push(item)});
  await runPersonnelArchiveStage("DOCUMENT_REGISTER_WRITE",async()=>{nextStageCalled=true;},{timeoutMs:5});
 }catch(error){
  assert.equal(error.code,"PERSONNEL_ARCHIVE_STAGE_TIMEOUT");
  assert.equal(error.stage,"DRIVE_FILE_UPLOAD");
  assert.equal(error.timeoutMs,5);
  assert.match(error.message,/refresh the archive before retrying/);
 }
 assert.deepEqual(evidence.map(item=>item.status),["PENDING","TIMED_OUT"]);
 assert.equal(evidence.at(-1).stage,"DRIVE_FILE_UPLOAD");
 assert.equal(nextStageCalled,false,"a timed-out stage must not advance to the next archive stage");
});

test("personnel archive failures retain the stage name and emit a failed evidence event",async()=>{
 const evidence=[];
 await assert.rejects(runPersonnelArchiveStage("UPLOAD_AUDIT_WRITE",async()=>{throw Object.assign(new Error("audit unavailable"),{code:"AUDIT_UNAVAILABLE"});},{onStage:item=>evidence.push(item)}),/audit unavailable/);
 assert.deepEqual(evidence.map(item=>item.status),["PENDING","FAILED"]);
 assert.equal(evidence.at(-1).stage,"UPLOAD_AUDIT_WRITE");
 assert.equal(evidence.at(-1).errorCode,"AUDIT_UNAVAILABLE");
});
