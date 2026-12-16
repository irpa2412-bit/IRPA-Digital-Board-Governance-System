import test from "node:test";
import assert from "node:assert/strict";
import {resolveIdentity,canUpload,canRead,canTransition,buildDocumentRecord} from "../src/documentPolicy.mjs";
const employee=resolveIdentity({uid:"emp-1",email:"e@irpa.or.tz",employee:{status:"Active",department:"Finance",roles:["Finance Officer"]}});
const research=resolveIdentity({uid:"research-1",email:"r@irpa.or.tz",employee:{status:"Active",department:"Research, Statistics and Knowledge",roles:["Research Officer"]}});
const hr=resolveIdentity({uid:"hr-1",email:"h@irpa.or.tz",employee:{status:"Active",department:"HR",roles:["HR Officer"]}});
const admin=resolveIdentity({uid:"adm-1",email:"a@irpa.or.tz",admin:{active:true}});
const executiveDirector=resolveIdentity({uid:"ed-1",email:"ed@irpa.or.tz",employee:{status:"Active",department:"Executive",roles:["Executive Director"]}});
const internalOversightDirector=resolveIdentity({uid:"oversight-1",email:"oversight@irpa.or.tz",employee:{status:"Active",department:"Internal Oversight",roles:["Director Internal Oversight"]}});
const financeAdministrationDirector=resolveIdentity({uid:"finance-director-1",email:"finance-director@irpa.or.tz",employee:{status:"Active",department:"Finance",roles:["Director Finance & Administration"]}});

test("active employee may upload internal finance document within department",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Finance",archiveCategory:"Finance Documents"}).allowed,true));
test("Cash Receipt evidence upload accepts only designated director signatory roles under Finance Documents",()=>{
 const input={classification:"Confidential",documentType:"CASH_RECEIPT_EVIDENCE",archiveCategory:"Finance Documents",contentType:"application/pdf"};
 for(const identity of [executiveDirector,internalOversightDirector,financeAdministrationDirector])assert.equal(canUpload(identity,input).allowed,true);
});
test("Cash Receipt evidence authority does not grant directors general Finance document upload access",()=>{
 assert.equal(canUpload(executiveDirector,{classification:"Confidential",documentType:"Finance",archiveCategory:"Finance Documents",contentType:"application/pdf"}).allowed,false);
 assert.equal(canUpload(internalOversightDirector,{classification:"Confidential",documentType:"Finance",archiveCategory:"Finance Documents",contentType:"application/pdf"}).allowed,false);
});

test("finance employee cannot upload restricted document without explicit permission",()=>assert.equal(canUpload(employee,{classification:"Restricted",documentType:"Finance",archiveCategory:"Finance Documents"}).allowed,false));
test("administrator may upload restricted administrator document",()=>assert.equal(canUpload(admin,{classification:"Restricted",documentType:"Administrator",archiveCategory:"Administrator Documents"}).allowed,true));
test("confidential document is readable by owner",()=>{const d=buildDocumentRecord(employee,{reference:"IRPA-DOC-1",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Confidential"},{fileId:"f1",fileName:"a.pdf",fileSize:10,sha256:"x"});assert.equal(canRead(employee,d).allowed,true)});
test("confidential document is denied to unrelated department",()=>{const d=buildDocumentRecord(employee,{reference:"IRPA-DOC-1",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Confidential"},{fileId:"f1",fileName:"a.pdf",fileSize:10,sha256:"x"});assert.equal(canRead(hr,d).allowed,false)});
test("administrator can read controlled document",()=>{const d=buildDocumentRecord(employee,{reference:"IRPA-DOC-1",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Restricted"},{fileId:"f1"});assert.equal(canRead(admin,d).allowed,true)});
test("workflow follows working -> pending signature -> signed -> post signature -> final archive",()=>{const d=buildDocumentRecord(employee,{reference:"IRPA-DOC-1",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Internal"},{fileId:"f1"});for(const stage of ["PENDING_SIGNATURE","SIGNED","POST_SIGNATURE","FINAL_ARCHIVE"]){assert.equal(canTransition(stage==="FINAL_ARCHIVE"?admin:employee,d,stage).allowed,true);d.status=stage}});
test("invalid workflow transition is denied",()=>{const d=buildDocumentRecord(employee,{reference:"IRPA-DOC-1",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Internal"},{fileId:"f1"});assert.equal(canTransition(employee,d,"POST_SIGNATURE").allowed,false)});
test("document record contains owner and integrity fields",()=>{const d=buildDocumentRecord(employee,{reference:"IRPA-DOC-2",title:"Budget",documentType:"Finance",archiveCategory:"Finance Documents",classification:"Internal",version:"2.0"},{fileId:"f2",fileName:"budget.xlsx",fileSize:42,sha256:"abc"});assert.equal(d.status,"WORKING");assert.equal(d.ownerUid,"emp-1");assert.equal(d.sha256,"abc");assert.deepEqual(d.authorizedUids,["emp-1"])});

test("finance document accepts spreadsheet format required for financial schedules",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Finance",archiveCategory:"Finance Documents",contentType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}).allowed,true));
test("finance document accepts PDF format",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Finance",archiveCategory:"Finance Documents",contentType:"application/pdf"}).allowed,true));
test("finance document rejects presentation format",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Finance",archiveCategory:"Finance Documents",contentType:"application/vnd.openxmlformats-officedocument.presentationml.presentation"}).allowed,false));
test("research document accepts presentation format",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Research",archiveCategory:"Administrative Documents",contentType:"application/vnd.openxmlformats-officedocument.presentationml.presentation"}).allowed,true));
test("Research Archive type accepts research file formats for Research personnel",()=>{const research=resolveIdentity({uid:"research-1",email:"r@irpa.or.tz",employee:{status:"Active",department:"Research, Statistics and Knowledge",roles:["Research Officer"]}});assert.equal(canUpload(research,{classification:"Internal",documentType:"Research Archive",archiveCategory:"Research Documents",contentType:"application/pdf"}).allowed,true)});
test("Research Archive upload is denied to non-Research personnel",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Research Archive",archiveCategory:"Research Documents",contentType:"application/pdf"}).allowed,false));
test("Research Archive cannot be uploaded with Public classification",()=>assert.equal(canUpload(research,{classification:"Public",documentType:"Research Archive",archiveCategory:"Research Documents",contentType:"application/pdf"}).reason,"Research Archive documents cannot be classified as Public."));
test("other document type supports broader formats",()=>assert.equal(canUpload(employee,{classification:"Internal",documentType:"Other",archiveCategory:"Administrative Documents",contentType:"application/json"}).allowed,true));
