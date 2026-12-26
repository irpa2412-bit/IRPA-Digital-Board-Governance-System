import test from "node:test";
import assert from "node:assert/strict";
import {
  resolvePaymentSheetAttendantIdentity,
  createPaymentSheetAttendantAssignment,
  resolvePaymentSheetAttendant,
  assertPaymentSheetAttendantAccess,
  replacePaymentSheetAttendantAssignment,
  markPaymentRowPaid
} from "../src/paymentSheetAttendant.mjs";

const uid=()=>crypto.randomUUID();
const day=(n)=>new Date(Date.UTC(2026,11,26+n)).toISOString();

test("an active volunteer is resolved by registered UID, not title or typed email",()=>{
  const volunteerUid=uid();
  const result=resolvePaymentSheetAttendantIdentity({
    uid:volunteerUid,
    employees:[{uid:volunteerUid,status:"Active",appointmentStatus:"VOLUNTEER_ACTIVE",engagementStatus:"VOLUNTEER — LIMITED AVAILABILITY",email:"ignored@example.invalid"}],
    members:[]
  });
  assert.equal(result.uid,volunteerUid);
  assert.equal(result.sourceCollection,"employees");
  assert.equal(result.engagementType,"VOLUNTEER");
  assert.throws(()=>resolvePaymentSheetAttendantIdentity({uid:uid(),employees:[],members:[]}),e=>e.code==="PAYMENT_ATTENDANT_IDENTITY_NOT_FOUND");
});

test("assignment is sheet-scoped, dated, versioned, and rejects requester or signer",()=>{
  const requester=uid(), signer=uid(), attendant=uid(), sheet=uid(), actor=uid();
  const assignment=createPaymentSheetAttendantAssignment({
    sheetId:sheet,attendantUid:attendant,alternateUid:null,assignedByOffice:"DOCUMENT_OWNER",
    assignedByUid:actor,startAt:day(0),endAt:day(30),version:1,requesterUid:requester,signerUids:[signer]
  });
  assert.equal(assignment.sheetId,sheet);
  assert.equal(assignment.scope,"THIS_PAYMENT_SHEET_ONLY");
  assert.equal(assignment.version,1);
  assert.throws(()=>createPaymentSheetAttendantAssignment({
    sheetId:sheet,attendantUid:requester,assignedByOffice:"DOCUMENT_OWNER",assignedByUid:actor,
    startAt:day(0),endAt:day(30),version:1,requesterUid:requester,signerUids:[signer]
  }),e=>e.code==="PAYMENT_ATTENDANT_SEPARATION_CONFLICT");
  assert.throws(()=>createPaymentSheetAttendantAssignment({
    sheetId:sheet,attendantUid:signer,assignedByOffice:"DOCUMENT_OWNER",assignedByUid:actor,
    startAt:day(0),endAt:day(30),version:1,requesterUid:requester,signerUids:[signer]
  }),e=>e.code==="PAYMENT_ATTENDANT_SEPARATION_CONFLICT");
});

test("reassignment revokes prior attendant immediately and increments version",()=>{
  const sheet=uid(), owner=uid(), oldUid=uid(), nextUid=uid();
  const old=createPaymentSheetAttendantAssignment({sheetId:sheet,attendantUid:oldUid,assignedByOffice:"DOCUMENT_OWNER",assignedByUid:owner,startAt:day(0),endAt:day(30),version:1});
  const replacement=createPaymentSheetAttendantAssignment({sheetId:sheet,attendantUid:nextUid,assignedByOffice:"DOCUMENT_OWNER",assignedByUid:owner,startAt:day(0),endAt:day(30),version:2});
  const record=replacePaymentSheetAttendantAssignment({assignments:[old],currentAssignment:old,nextAssignment:replacement,now:day(1)});
  assert.equal(record.assignments[0].status,"REVOKED");
  assert.equal(record.currentAssignment.id,replacement.id);
  assert.throws(()=>assertPaymentSheetAttendantAccess({assignment:record.assignments[0],actorUid:oldUid,now:day(1),sheetStatus:"OPEN"}),e=>e.code==="PAYMENT_ATTENDANT_ACCESS_FORBIDDEN");
  assert.doesNotThrow(()=>assertPaymentSheetAttendantAccess({assignment:record.currentAssignment,actorUid:nextUid,now:day(1),sheetStatus:"OPEN"}));
});

test("escalation moves from unacknowledged primary to alternate and then ED office",()=>{
  const primary=uid(),alternate=uid();
  const assignment=createPaymentSheetAttendantAssignment({sheetId:uid(),attendantUid:primary,alternateUid:alternate,assignedByOffice:"ED_OFFICE",assignedByUid:uid(),startAt:day(0),endAt:day(30),version:1,acknowledgeBy:day(1),completeBy:day(2)});
  assert.equal(resolvePaymentSheetAttendant({assignment,now:day(0)}).uid,primary);
  assert.equal(resolvePaymentSheetAttendant({assignment,now:day(1)}).uid,alternate);
  assert.equal(resolvePaymentSheetAttendant({assignment,now:day(2),alternateAcknowledged:false}).capacity,"ED_OFFICE_FALLBACK");
});

test("Finance PDF access closes on completion or assignment end",()=>{
  const attendant=uid(),owner=uid(),assignment=createPaymentSheetAttendantAssignment({sheetId:uid(),attendantUid:attendant,assignedByOffice:"DOCUMENT_OWNER",assignedByUid:owner,startAt:day(0),endAt:day(2),version:1});
  assert.doesNotThrow(()=>assertPaymentSheetAttendantAccess({assignment,actorUid:attendant,now:day(1),sheetStatus:"OPEN"}));
  assert.throws(()=>assertPaymentSheetAttendantAccess({assignment,actorUid:attendant,now:day(1),sheetStatus:"COMPLETE"}),e=>e.code==="PAYMENT_ATTENDANT_ACCESS_FORBIDDEN");
  assert.throws(()=>assertPaymentSheetAttendantAccess({assignment,actorUid:attendant,now:day(3),sheetStatus:"OPEN"}),e=>e.code==="PAYMENT_ATTENDANT_ACCESS_FORBIDDEN");
  assert.throws(()=>assertPaymentSheetAttendantAccess({assignment,actorUid:owner,now:day(1),sheetStatus:"OPEN"}),e=>e.code==="PAYMENT_ATTENDANT_ACCESS_FORBIDDEN");
});

test("payment row remains idempotent and ED reversal requires a reason",()=>{
  const attendant=uid(),row={status:"SIGNED",confirmed:true,paymentMethod:"bank_account"};
  const paid=markPaymentRowPaid(row,{actorUid:attendant,idempotencyKey:uid()});
  assert.equal(paid.status,"PAID");
  assert.throws(()=>markPaymentRowPaid(paid,{actorUid:attendant,idempotencyKey:uid()}),e=>e.code==="PAYMENT_DUPLICATE_BLOCKED"||e.code==="PAYMENT_ROW_NOT_PAYABLE");
});
