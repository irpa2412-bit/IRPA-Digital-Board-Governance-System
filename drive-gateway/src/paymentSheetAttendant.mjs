const clean=value=>String(value??"").trim();
const fail=(message,status=403,code="PAYMENT_ATTENDANT_ASSIGNMENT_INVALID")=>Object.assign(new Error(message),{status,code});
const date=value=>{const parsed=new Date(value);return Number.isFinite(parsed.getTime())?parsed:null;};
const uidOf=row=>clean(row?.uid||row?.firebaseAuthUid||row?.authUid||row?.id);
const norm=value=>clean(value).toUpperCase().replace(/[^A-Z]/g,"");

function isCurrentIdentity(row,now){
  if(!row||row.fixture===true||row.trialData===true||row.isTrial===true)return false;
  if(String(row.recordOrigin||"PRODUCTION").toUpperCase()==="TRIAL")return false;
  const states=[row.status,row.employmentStatus,row.registrationStatus,row.appointmentStatus]
    .map(value=>norm(value)).filter(Boolean);
  if(states.some(value=>["INACTIVE","SUSPENDED","FORMER","TERMINATED","ARCHIVED","REVOKED"].includes(value)))return false;
  const active=states.some(value=>["ACTIVE","ACTIVATED","REGISTERED","VOLUNTEERACTIVE","VOLUNTEERACTIVELIMITEDAVAILABILITY"].includes(value));
  if(!active)return false;
  const start=date(row.engagementStartDate||row.appointmentStartDate||row.startDate||row.effectiveFrom);
  const end=date(row.engagementEndDate||row.appointmentEndDate||row.endDate||row.effectiveTo);
  return (!start||start<=now)&&(!end||end>=now);
}

export function resolvePaymentSheetAttendantIdentity({uid,employees=[],members=[],now=new Date()}={}){
  const target=clean(uid);
  if(!target)throw fail("Select an attendant from the registered Employee or Member records.",422,"PAYMENT_ATTENDANT_IDENTITY_REQUIRED");
  const matches=[
    ...(Array.isArray(employees)?employees:[]).map(row=>({row,sourceCollection:"employees"})),
    ...(Array.isArray(members)?members:[]).map(row=>({row,sourceCollection:"members"}))
  ].filter(item=>uidOf(item.row)===target&&isCurrentIdentity(item.row,now));
  if(!matches.length)throw fail("The selected attendant is not an active, verified Employee Register or Member identity.",403,"PAYMENT_ATTENDANT_IDENTITY_NOT_FOUND");
  const uniqueCollections=new Set(matches.map(item=>item.sourceCollection));
  if(uniqueCollections.size>1){
    const [employee,member]=matches;
    const employeeEmail=clean(employee.row.email||employee.row.emailAddress).toLowerCase();
    const memberEmail=clean(member.row.email||member.row.emailAddress).toLowerCase();
    if(employeeEmail&&memberEmail&&employeeEmail!==memberEmail)throw fail("The selected UID has conflicting Employee and Member records.",409,"PAYMENT_ATTENDANT_IDENTITY_AMBIGUOUS");
  }
  const selected=matches.find(item=>item.sourceCollection==="employees")||matches[0];
  const record=selected.row;
  const engagementSignals=[record.engagementStatus,record.appointmentStatus,record.engagementType,record.employmentType,record.memberType,record.personnelType].map(norm);
  const engagementType=engagementSignals.some(value=>value.includes("VOLUNTEER"))?"VOLUNTEER":"EMPLOYEE_OR_MEMBER";
  return Object.freeze({uid:target,sourceCollection:selected.sourceCollection,recordId:clean(record.id||target),engagementType,identityVersion:clean(record.updatedAt||record.version||"REGISTERED_RECORD")});
}

export function createPaymentSheetAttendantAssignment({sheetId,attendantUid,alternateUid=null,assignedByOffice,assignedByUid,startAt,endAt,version,requesterUid="",signerUids=[],acknowledgeBy=null,completeBy=null}={}){
  const sheet=clean(sheetId),primary=clean(attendantUid),alternate=clean(alternateUid),actor=clean(assignedByUid);
  const start=date(startAt),end=date(endAt),revision=Number(version);
  if(!sheet||!primary||!actor||!start||!end||end<=start||!Number.isSafeInteger(revision)||revision<1)
    throw fail("A sheet, registered attendant, assigning actor, valid start/end dates and assignment version are required.",422);
  if(!["DOCUMENT_OWNER","ED_OFFICE"].includes(String(assignedByOffice||"").toUpperCase()))
    throw fail("Only the document owner or ED office may assign a payment-sheet attendant.",403,"PAYMENT_ATTENDANT_ASSIGNER_FORBIDDEN");
  const prohibited=new Set([clean(requesterUid),...(Array.isArray(signerUids)?signerUids.map(clean):[])].filter(Boolean));
  if(prohibited.has(primary)||(alternate&&prohibited.has(alternate)))
    throw fail("The requester and signers cannot be assigned as the payment-sheet attendant or alternate.",422,"PAYMENT_ATTENDANT_SEPARATION_CONFLICT");
  if(alternate&&alternate===primary)throw fail("The alternate attendant must be a different registered person.",422,"PAYMENT_ATTENDANT_ALTERNATE_INVALID");
  const ack=date(acknowledgeBy)||new Date(start.getTime()+24*60*60*1000);
  const completion=date(completeBy)||new Date(start.getTime()+48*60*60*1000);
  if(completion<=ack||ack<start)throw fail("Attendant acknowledgement and completion deadlines are invalid.",422,"PAYMENT_ATTENDANT_DEADLINES_INVALID");
  return Object.freeze({
    id:crypto.randomUUID(),sheetId:sheet,scope:"THIS_PAYMENT_SHEET_ONLY",attendantUid:primary,alternateUid:alternate||null,
    assignedByOffice:String(assignedByOffice).toUpperCase(),assignedByUid:actor,startAt:start.toISOString(),endAt:end.toISOString(),
    acknowledgeBy:ack.toISOString(),completeBy:completion.toISOString(),version:revision,status:"ACTIVE",
    acknowledgedAt:null,alternateAcknowledgedAt:null,completedAt:null,createdAt:new Date().toISOString(),endedAt:null,endedReason:null
  });
}

export function resolvePaymentSheetAttendant({assignment,now=new Date(),alternateAcknowledged=false,primaryAcknowledged=false}={}){
  if(!assignment||assignment.status!=="ACTIVE")return {capacity:"ED_OFFICE_FALLBACK",uid:null,reason:"NO_ACTIVE_ASSIGNMENT"};
  const current=date(now),ack=date(assignment.acknowledgeBy),complete=date(assignment.completeBy);
  if(!current||!date(assignment.startAt)||!date(assignment.endAt))return {capacity:"ED_OFFICE_FALLBACK",uid:null,reason:"INVALID_ASSIGNMENT_DATES"};
  if(current<date(assignment.startAt)||current>date(assignment.endAt))return {capacity:"ED_OFFICE_FALLBACK",uid:null,reason:"ASSIGNMENT_OUT_OF_DATE"};
  if(complete&&current>=complete&&!assignment.completedAt)return {capacity:"ED_OFFICE_FALLBACK",uid:null,reason:"COMPLETION_ESCALATION"};
  if(ack&&current>=ack&&!primaryAcknowledged){
    if(assignment.alternateUid&&!alternateAcknowledged)return {capacity:"ALTERNATE_ATTENDANT",uid:assignment.alternateUid,reason:"PRIMARY_ACKNOWLEDGEMENT_ESCALATION"};
    return {capacity:"ED_OFFICE_FALLBACK",uid:null,reason:"ACKNOWLEDGEMENT_ESCALATION"};
  }
  return {capacity:"ASSIGNED_ATTENDANT",uid:assignment.attendantUid,reason:"CURRENT_ASSIGNMENT"};
}

export function assertPaymentSheetAttendantAccess({assignment,actorUid,now=new Date(),sheetStatus="OPEN",alternateAcknowledged=false,primaryAcknowledged=false}={}){
  const current=date(now),start=date(assignment?.startAt),end=date(assignment?.endAt);
  const resolved=resolvePaymentSheetAttendant({assignment,now,alternateAcknowledged,primaryAcknowledged});
  const active=assignment?.status==="ACTIVE"&&current&&start&&end&&current>=start&&current<=end;
  const completed=["COMPLETE","COMPLETED","CLOSED","ARCHIVED"].includes(norm(sheetStatus));
  if(!active||completed||resolved.capacity==="ED_OFFICE_FALLBACK"||resolved.uid!==clean(actorUid))
    throw fail("Finance PDF access is restricted to the currently assigned attendant for this open payment sheet.",403,"PAYMENT_ATTENDANT_ACCESS_FORBIDDEN");
  return {assignmentId:assignment.id,actorUid:clean(actorUid),capacity:resolved.capacity};
}

export function replacePaymentSheetAttendantAssignment({assignments=[],currentAssignment,nextAssignment,now=new Date()}={}){
  if(!nextAssignment||nextAssignment.status!=="ACTIVE")throw fail("A valid replacement assignment is required.",422);
  const endedAt=(date(now)||new Date()).toISOString();
  const history=(Array.isArray(assignments)?assignments:[]).map(item=>item.id===currentAssignment?.id
    ? {...item,status:"REVOKED",endedAt,endedReason:"REASSIGNED"}:item);
  if(currentAssignment&&!history.some(item=>item.id===currentAssignment.id))history.push({...currentAssignment,status:"REVOKED",endedAt,endedReason:"REASSIGNED"});
  history.push(nextAssignment);
  return {assignments:history,currentAssignment:nextAssignment};
}

export function markPaymentRowPaid(row,{actorUid,idempotencyKey,now=new Date()}={}){
  if(String(row?.status||"")!=="SIGNED"||row?.confirmed!==true||row?.flagged===true)
    throw fail("Only a confirmed, signed and unflagged payment row can be marked paid.",409,"PAYMENT_ROW_NOT_PAYABLE");
  if(row.status==="PAID"||row.paymentIdempotencyKey)throw fail("This payment row has already been marked paid.",409,"PAYMENT_DUPLICATE_BLOCKED");
  if(!clean(idempotencyKey))throw fail("A unique payment idempotency key is required.",422,"PAYMENT_IDEMPOTENCY_KEY_REQUIRED");
  return {...row,status:"PAID",paidAt:(date(now)||new Date()).toISOString(),paidByUid:clean(actorUid),paymentIdempotencyKey:clean(idempotencyKey)};
}
