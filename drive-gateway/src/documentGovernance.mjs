import { IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE, IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES, documentGovernanceTier } from "../../src/documents/irpaDocumentTypes.mjs";

export const WITHDRAWAL_DELAY_MS=14*24*60*60*1000;
export const CASH_RECEIPT_DIRECTORATE_ROLES=Object.freeze(["Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]);
const normalRole=value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"");
export function canAccessOfficialDocumentStamp(actor){
  const role=normalRole(actor?.authorityRole||actor?.role);
  return Boolean(uid(actor?.uid))&&["executivedirector","administrativesecretary"].includes(role)&&actor?.active!==false;
}
export function assertCashReceiptIssueAllowed({actor,signature,officialStamp}={}){
  const role=String(actor?.authorityRole||actor?.role||"").trim();
  if(!uid(actor?.uid)||!CASH_RECEIPT_DIRECTORATE_ROLES.some(value=>normalRole(value)===normalRole(role))||actor?.active===false)
    throw Object.assign(new Error("Cash Receipts may be issued only by the Executive Director, Director of Finance and Administration, or Director of Internal Oversight."),{status:403,code:"CASH_RECEIPT_DIRECTORATE_REQUIRED"});
  if(signature?.verified!==true||signature?.signerUid!==uid(actor.uid))
    throw Object.assign(new Error("A verified signature from the issuing director is required."),{status:409,code:"CASH_RECEIPT_DIRECTOR_SIGNATURE_REQUIRED"});
  if(officialStamp?.verified!==true||!uid(officialStamp.stampId))
    throw Object.assign(new Error("The official IRPA stamp must be applied and verified before issuing a Cash Receipt."),{status:409,code:"CASH_RECEIPT_OFFICIAL_STAMP_REQUIRED"});
  return true;
}
const forbiddenRole=value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"")==="boardsecretary";
const isED=value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector";
const uid=value=>String(value||"").trim();
const stamp=clock=>new Date(clock()).toISOString();
function event(record,actorUid,action,details,clock){
  return {id:crypto.randomUUID(),requestId:record.id,actorUid:uid(actorUid),action,details:structuredClone(details||{}),createdAt:stamp(clock)};
}
function assertActor(actor){
  if(!uid(actor?.uid)||forbiddenRole(actor?.authorityRole||actor?.role))throw Object.assign(new Error("Board Secretary has read-only board-report access."),{status:403,code:"DOCUMENT_GOVERNANCE_FORBIDDEN"});
}
function append(record,actor,action,details,clock){
  const item=event(record,actor.uid,action,details,clock);
  return {...record,audit:[...(record.audit||[]),item],updatedAt:item.createdAt};
}
export function employeeCanRequest(profile,type){
  return Boolean(profile?.active!==false&&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type)&&profile?.documentRequestRights?.[type]===true&&documentGovernanceTier(type)&&documentGovernanceTier(type)!=="readOnly");
}
export function createDocumentRequest({id,type,requester,profile,details={},clock=Date.now}){
  assertActor(requester);
  if(!id||!IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE[type]||IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type)||!employeeCanRequest(profile,type))throw Object.assign(new Error("This employee is not authorised to request this document type."),{status:403,code:"DOCUMENT_REQUEST_FORBIDDEN"});
  const createdAt=stamp(clock),record={id,type,tier:documentGovernanceTier(type),requesterUid:uid(requester.uid),requesterRole:requester.authorityRole||requester.role||"",details:structuredClone(details),status:"REQUESTED",assignments:[],audit:[],createdAt,updatedAt:createdAt};
  return append(record,requester,"REQUESTED",{type,tier:record.tier},clock);
}
export function selectDocumentAuthoriser({requester,candidates=[]}){
  assertActor(requester);
  const requesterIsEd=isED(requester.authorityRole||requester.role);
  const eligible=candidates.filter(c=>{
    const role=String(c.authorityRole||c.role||"");
    const rank=Number(c.seniorityRank);
    return uid(c.uid)&&c.active===true&&c.availableForDocumentApproval!==false&&
      !forbiddenRole(role)&&uid(c.uid)!==uid(requester.uid)&&c.authorised===true&&
      Number.isSafeInteger(rank)&&rank>0&&(!requesterIsEd||(/director/i.test(role)&&!isED(role)));
  }).sort((a,b)=>
    Number(a.seniorityRank)-Number(b.seniorityRank)||
    String(a.authorityRole||a.role||"").localeCompare(String(b.authorityRole||b.role||""))||
    uid(a.uid).localeCompare(uid(b.uid))
  );
  return eligible[0]||null;
}
export function assignDocumentRequest(record,{actor,assignee,clock=Date.now}){
  assertActor(actor);assertActor(assignee);
  if(record.status!=="REQUESTED"&&record.status!=="ASSIGNED")throw new Error("Only an open request can be assigned.");
  if(uid(actor.uid)!==uid(record.requesterUid)&&!actor.canAssign)throw Object.assign(new Error("Only the requester or an authorised coordinator may assign this request."),{status:403});
  if(!assignee.authorised||uid(assignee.uid)===uid(record.requesterUid))throw Object.assign(new Error("A request cannot be assigned to its requester or an unauthorised user."),{status:403,code:"INVALID_DOCUMENT_ASSIGNEE"});
  const assignedAt=stamp(clock),assignment={id:crypto.randomUUID(),assigneeUid:uid(assignee.uid),assigneeRole:assignee.authorityRole||assignee.role||"",assignedAt,status:"ASSIGNED"};
  const next={...record,status:"ASSIGNED",assigneeUid:assignment.assigneeUid,assigneeRole:assignment.assigneeRole,assignments:[...(record.assignments||[]),assignment]};
  return append(next,actor,"ASSIGNED",{assignmentId:assignment.id,assigneeUid:assignment.assigneeUid},clock);
}
export function decideDocumentRequest(record,{actor,decision,reason="",clock=Date.now}={}){
  assertActor(actor);
  if(record.status!=="ASSIGNED"||uid(actor.uid)!==uid(record.assigneeUid))throw Object.assign(new Error("Only the current assignee may finalise this request."),{status:403,code:"DOCUMENT_TASK_FORBIDDEN"});
  if(uid(actor.uid)===uid(record.requesterUid))throw Object.assign(new Error("Self-authorisation is prohibited."),{status:403,code:"DOCUMENT_SELF_AUTHORISATION"});
  if(["REJECTED","RETURNED"].includes(decision)&&!String(reason).trim())throw Object.assign(new Error("A reason is required for rejection or return."),{status:400,code:"DOCUMENT_DECISION_REASON_REQUIRED"});
  if(!["APPROVED","REJECTED"].includes(decision))throw new Error("Decision must be APPROVED or REJECTED.");
  const next={...record,status:decision,decisionByUid:uid(actor.uid),decisionReason:decision==="REJECTED"?String(reason).trim():null,decidedAt:stamp(clock)};
  const assignment=[...next.assignments];assignment[assignment.length-1]={...assignment.at(-1),status:decision};
  next.assignments=assignment;
  return append(next,actor,decision,{reason:next.decisionReason},clock);
}
export function returnDocumentRequest(record,{actor,reason,clock=Date.now}={}){
  assertActor(actor);
  if(record.status!=="ASSIGNED"||uid(actor.uid)!==uid(record.assigneeUid))throw Object.assign(new Error("Only the current assignee may return this request."),{status:403,code:"DOCUMENT_TASK_FORBIDDEN"});
  if(uid(actor.uid)===uid(record.requesterUid))throw Object.assign(new Error("Self-authorisation is prohibited."),{status:403,code:"DOCUMENT_SELF_AUTHORISATION"});
  const note=String(reason||"").trim();
  if(!note)throw Object.assign(new Error("A reason is required to return a request."),{status:400,code:"DOCUMENT_RETURN_REASON_REQUIRED"});
  const assignments=[...(record.assignments||[])],last=assignments.length-1;
  if(last>=0)assignments[last]={...assignments[last],status:"RETURNED",returnedAt:stamp(clock)};
  return append({...record,status:"RETURNED",assigneeUid:null,assigneeRole:null,assignments,decisionByUid:uid(actor.uid),decisionReason:note,decidedAt:stamp(clock)},actor,"RETURNED",{reason:note},clock);
}
export function resubmitReturnedDocumentRequest(record,{actor,details,clock=Date.now}={}){
  assertActor(actor);
  if(uid(actor.uid)!==uid(record.requesterUid))throw Object.assign(new Error("Only the requester may resubmit a returned request."),{status:403,code:"DOCUMENT_REQUEST_FORBIDDEN"});
  if(record.status!=="RETURNED")throw Object.assign(new Error("Only a returned request can be resubmitted."),{status:409,code:"DOCUMENT_REQUEST_NOT_RETURNED"});
  const next={...record,details:structuredClone(details||record.details||{}),status:"REQUESTED",assigneeUid:null,decisionByUid:null,decisionReason:null,decidedAt:null};
  return append(next,actor,"RESUBMITTED",{type:record.type},clock);
}

export function recordDocumentReminder(record,{actor,clock=Date.now}){
  assertActor(actor);if(uid(actor.uid)!==uid(record.requesterUid))throw Object.assign(new Error("Only the requester may send reminders."),{status:403});
  if(!["ASSIGNED"].includes(record.status))throw new Error("Reminders are available only while assigned.");
  return append(record,actor,"REMINDER_SENT",{assigneeUid:record.assigneeUid},clock);
}
export function recordDocumentEmergencyAppeal(record,{actor,authority,reason,clock=Date.now}){
  assertActor(actor);assertActor(authority);
  if(uid(actor.uid)!==uid(record.requesterUid))throw Object.assign(new Error("Only the requester may appeal."),{status:403});
  if(record.status!=="ASSIGNED")throw new Error("Only an assigned request can be appealed.");
  if(!String(reason||"").trim())throw new Error("An emergency appeal reason is required.");
  if(!authority.authorised||uid(authority.uid)===uid(record.requesterUid))throw Object.assign(new Error("Choose another authorised user for the appeal."),{status:403});
  return append({...record,appeals:[...(record.appeals||[]),{authorityUid:uid(authority.uid),reason:String(reason).trim(),createdAt:stamp(clock),originalAssigneeUid:record.assigneeUid}]},actor,"EMERGENCY_APPEAL",{authorityUid:uid(authority.uid),reason:String(reason).trim(),originalAssigneeUid:record.assigneeUid},clock);
}
export function withdrawAndReassignDocumentRequest(record,{actor,nextAssignee,clock=Date.now}){
  assertActor(actor);if(uid(actor.uid)!==uid(record.requesterUid))throw Object.assign(new Error("Only the requester may withdraw and reassign."),{status:403});
  if(record.status!=="ASSIGNED")throw new Error("Only an assigned request can be withdrawn.");
  const assignedAt=Date.parse(record.assignments.at(-1)?.assignedAt||"");
  if(!Number.isFinite(assignedAt)||Number(clock())-assignedAt<WITHDRAWAL_DELAY_MS)throw Object.assign(new Error("Withdrawal is unavailable until 14 days after assignment."),{status:409,code:"WITHDRAWAL_TOO_EARLY"});
  assertActor(nextAssignee);
  if(!nextAssignee.authorised||uid(nextAssignee.uid)===uid(record.requesterUid)||uid(nextAssignee.uid)===uid(record.assigneeUid))throw new Error("A different authorised officer is required for reassignment.");
  const assignments=[...record.assignments],last=assignments.length-1;
  assignments[last]={...assignments[last],status:"WITHDRAWN_NO_RESPONSE",withdrawnAt:stamp(clock)};
  const next={...record,assignments,status:"REQUESTED",assigneeUid:null};
  const withdrawn=append(next,actor,"WITHDRAWN_NO_RESPONSE",{assignmentId:assignments[last].id,previousAssigneeUid:assignments[last].assigneeUid},clock);
  return assignDocumentRequest(withdrawn,{actor,assignee:nextAssignee,clock});
}
export function assertDocumentIssueAllowed(type,request,context={}){
  if(IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type))return assertCashReceiptIssueAllowed(context);
  const tier=documentGovernanceTier(type);
  if(!tier||tier==="readOnly")throw Object.assign(new Error("Document Register is read-only and cannot be issued."),{status:400,code:"DOCUMENT_REGISTER_NOT_ISSUABLE"});
  if(tier==="tier3")return true;
  if(request?.type!==type||request?.status!=="APPROVED"||!request?.decisionByUid||request.decisionByUid===request.requesterUid)throw Object.assign(new Error("Tier 1 and Tier 2 documents require an approved, non-self-authorised request before issue."),{status:409,code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
  return true;
}
export function markDocumentRequestIssued(record,{actor,documentId,reference,clock=Date.now}){
  assertActor(actor);if(record.status!=="APPROVED")throw new Error("Only an approved request can be issued.");
  return append({...record,status:"ISSUED",documentId,reference,issuedAt:stamp(clock)},actor,"ISSUED",{documentId,reference},clock);
}
