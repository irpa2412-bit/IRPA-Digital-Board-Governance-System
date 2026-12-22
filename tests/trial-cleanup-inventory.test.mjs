import test from "node:test";
import assert from "node:assert/strict";
import {classifyInventoryItem,normaliseInventoryItem,renderTrialCleanupInventory} from "../scripts/build-trial-cleanup-inventory.mjs";

test("only positively evidenced, unreferenced, unsigned, unauthorised and unheld TRIAL documents are safe",()=>{
 assert.equal(classifyInventoryItem({type:"document",recordOrigin:"TRIAL"}).safetyClass,"SAFE-TO-DELETE");
 assert.equal(classifyInventoryItem({type:"document"}).safetyClass,"REVIEW");
 assert.equal(classifyInventoryItem({type:"document",recordOrigin:"ACTUAL"}).safetyClass,"PROTECTED");
 assert.equal(classifyInventoryItem({type:"document",recordOrigin:"TRIAL",hasActualReference:true}).safetyClass,"PROTECTED");
 assert.equal(classifyInventoryItem({type:"document",recordOrigin:"TRIAL",hasAnyReference:true}).safetyClass,"PROTECTED");
 assert.equal(classifyInventoryItem({type:"signed copy",recordOrigin:"TRIAL",signed:true}).safetyClass,"PROTECTED");
 assert.equal(classifyInventoryItem({type:"document",recordOrigin:"TRIAL",authorised:true}).safetyClass,"PROTECTED");
 assert.equal(classifyInventoryItem({type:"document",recordOrigin:"TRIAL",retentionHold:true}).safetyClass,"PROTECTED");
});

test("folders are SAFE only when every descendant is proven TRIAL and safe",()=>{
 assert.equal(classifyInventoryItem({type:"folder",recordOrigin:"TRIAL"},[{type:"document",recordOrigin:"TRIAL"}]).safetyClass,"SAFE-TO-DELETE");
 assert.equal(classifyInventoryItem({type:"folder",recordOrigin:"TRIAL"},[{type:"document"}]).safetyClass,"REVIEW");
 assert.equal(classifyInventoryItem({type:"folder"},[]).safetyClass,"REVIEW");
});

test("register entries remain REVIEW and propose a retained deletion note",()=>{
 const result=classifyInventoryItem({type:"other",recordOrigin:"TRIAL",registerEntry:true});
 assert.equal(result.safetyClass,"REVIEW");
 assert.equal(result.selectable,false);
 assert.match(result.reason,/never erased|retained/i);
 assert.equal(normaliseInventoryItem({id:"reg1",name:"Register",type:"other",recordOrigin:"TRIAL",registerEntry:true}).action,"RETAIN_REGISTER_ENTRY_AND_ADD_DELETION_NOTE");
});

test("HTML is self-contained, searchable, filterable, phone-friendly and copies only checked safe IDs",()=>{
 const report=renderTrialCleanupInventory({snapshotStatus:"READY",items:[
  {id:"trial-1",name:"TRIAL document",type:"document",recordOrigin:"TRIAL",driveLink:"https://drive.google.com/file/d/trial-1/view",createdDate:"2026-12-22",creatorOffice:"Finance",referenceNumber:"REF-1",linkedFirestoreRecord:"documents/trial-1",hasAnyReference:false,hasActualReference:false,signed:false,authorised:false,archived:false,retentionHold:false,donorHold:false},
  {id:"review-1",name:"Uncertain document",type:"document"},
  {id:"actual-1",name:"ACTUAL document",type:"document",recordOrigin:"ACTUAL"}
 ]});
 assert.equal(report.items.length,3);
 assert.match(report.html,/id="search"/);
 assert.match(report.html,/id="class"/);
 assert.match(report.html,/id="type"/);
 assert.match(report.html,/id="copy"/);
 assert.match(report.html,/Copy checked IDs/);
 for(const field of ["Drive link","Created date","Creator office","Reference number","Linked Firestore/register record","Any record reference","ACTUAL record reference","Signed","Authorised","Archived","Retention hold","Donor hold","Reason / review basis"])assert.ok(report.html.includes(field),field);
 assert.match(report.html,/min-height:38px/);
 assert.match(report.html,/font-size:12px/);
 assert.doesNotMatch(report.html,/<script\s+src=/i);
 assert.doesNotMatch(report.html,/<link\b/i);
 assert.equal((report.html.match(/type="checkbox"/g)||[]).length,1);
 assert.doesNotMatch(report.html,/\bchecked\s*=/i);
 assert.match(report.html,/Uncertain document/);
 assert.match(report.html,/ACTUAL document/);
});

test("NOT_RUN output stays explicitly ungenerated and CSV includes the required metadata columns",()=>{
 const report=renderTrialCleanupInventory({snapshotStatus:"NOT_RUN",items:[]});
 assert.equal(report.state,"NOT_RUN");
 assert.match(report.html,/NOT GENERATED/);
 assert.match(report.html,/does not mean there are no TRIAL items/);
 const header=report.csv.split("\r\n")[0];
 for(const field of ["id","name","driveLink","type","currentFolderPath","folderDepth","createdDate","creatorOffice","trialEvidence","linkedFirestoreRecord","hasActualReference","signed","authorised","archived","retentionHold","donorHold","safetyClass","reason"])assert.ok(header.split(",").includes(field),field);
 assert.equal(report.csv.trim().split("\r\n").length,1);
});
