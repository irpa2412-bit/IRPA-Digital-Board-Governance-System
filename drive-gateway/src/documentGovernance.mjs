import { IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE, IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES, documentGovernanceTier } from "../../src/documents/irpaDocumentTypes.mjs";

export const WITHDRAWAL_DELAY_MS=14*24*60*60*1000;
export const CASH_RECEIPT_DIRECTORATE_ROLES=Object.freeze(["Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration","Director Internal Oversight","Director of Internal Oversight","Internal Oversight Director"]);
const normalRole=value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"");
export function canAccessOfficialDocumentStamp(actor){
  const role=normalRole(actor?.authorityRole||actor?.role);
  return Boolean(uid(actor?.uid))&&["executivedirector","administrativesecretary"].includes(role)&&actor?.active!==false;
}
export function assertCashReceiptIssueAllowed({actor,signature}={}){
  const role=String(actor?.authorityRole||actor?.role||"").trim();
  if(!uid(actor?.uid)||!CASH_RECEIPT_DIRECTORATE_ROLES.some(value=>normalRole(value)===normalRole(role))||actor?.active===false)
    throw Object.assign(new Error("Cash Receipts may be issued only by the Executive Director, Director of Finance and Administration, or Director of Internal Oversight."),{status:403,code:"CASH_RECEIPT_DIRECTORATE_REQUIRED"});
  if(signature?.verified!==true||signature?.signerUid!==uid(actor.uid))
    throw Object.assign(new Error("A verified signature from the issuing director is required."),{status:409,code:"CASH_RECEIPT_DIRECTOR_SIGNATURE_REQUIRED"});
  return true;
}
const forbiddenRole=value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"")==="boardsecretary";
const isED=value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector";
const documentAuthoriserRoleKey=(type,role)=>{
  const normalized=normalRole(role);
  if(type==="PURCHASE_ORDER"){
    if(normalized==="procurementofficer")return "procurementofficer";
    if(normalized==="financeofficer")return "financeofficer";
    if(["directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(normalized))return "directorinternaloversight";
    return "";
  }
  if(normalized==="executivedirector")return "executivedirector";
  return normalized.includes("director")&&normalized!=="boardsecretary"?"director":"";
};
const documentAuthoriserRoleAllowed=(type,role)=>Boolean(documentAuthoriserRoleKey(type,role));
const uid=value=>String(value||"").trim();
const stamp=clock=>new Date(clock()).toISOString();
function event(record,actorUid,action,details,clock){
  return {id:crypto.randomUUID(),requestId:record.id,actorUid:uid(actorUid),action,details:structuredClone(details||{}),createdAt:stamp(clock)};
}
function assertActor(actor){
  if(!uid(actor?.uid)||forbiddenRole(actor?.authorityRole||actor?.role))throw Object.assign(new Error("Board Secretary has read-only board-report access."),{status:403,code:"DOCUMENT_GOVERNANCE_FORBIDDEN"});
}
export function documentRequestProgress(record={}){
  const status=String(record.status||"REQUESTED").toUpperCase();
  const archiveStatus=String(record.archiveStatus||"").toUpperCase();
  const lifecycleStage=String(record.documentLifecycleStage||"WORKING").toUpperCase();
  const ownerUid=uid(record.ownerUid||record.requesterUid);
  let progressStage="REQUEST_SUBMITTED",progressLabel="Request dispatched",pendingWithUid="",pendingWithLabel="Awaiting assignment to an authorised officer",pendingWithRole="";
  if(status==="ASSIGNED"){
    progressStage="AWAITING_AUTHORISATION";
    pendingWithUid=uid(record.assigneeUid);
    pendingWithRole=String(record.assigneeRole||"");
    pendingWithLabel=[String(record.assigneeName||"").trim(),pendingWithRole].filter(Boolean).join(" — ")||"Assigned authorising officer";
    progressLabel="Awaiting authorisation";
  }else if(status==="APPROVED"){
    progressStage="AWAITING_DOCUMENT_ISSUE";
    pendingWithUid=ownerUid;
    pendingWithLabel="Document owner — issue the authorised document";
    progressLabel="Approved — awaiting document issue";
  }else if(status==="ISSUED"&&archiveStatus!=="PDF_ARCHIVED"&&archiveStatus!=="FINAL_ARCHIVED"){
    progressStage="PDF_ARCHIVE_PENDING";
    pendingWithUid=ownerUid;
    pendingWithLabel="Document owner — complete the issued PDF archive step";
    progressLabel="Document issued — PDF archive pending";
  }else if(status==="ISSUED"&&archiveStatus==="PDF_ARCHIVED"&&lifecycleStage==="WORKING"){
    progressStage="READY_FOR_SIGNATURE";
    pendingWithUid=ownerUid;
    pendingWithLabel="Document owner — send the archived document to signature";
    progressLabel="Issued PDF archived — ready for signature";
  }else if(status==="ISSUED"&&archiveStatus==="PDF_ARCHIVED"&&lifecycleStage==="PENDING_SIGNATURE"){
    progressStage="AWAITING_SIGNATURES";
    pendingWithLabel=String(record.pendingSignerLabel||"Assigned signer(s) — signature pending");
    pendingWithUid=uid(record.pendingSignerUid);
    progressLabel="Awaiting assigned signer(s)";
  }else if(status==="ISSUED"&&archiveStatus==="PDF_ARCHIVED"&&lifecycleStage==="SIGNED"){
    progressStage="POST_SIGNATURE_PENDING";
    pendingWithUid=ownerUid;
    pendingWithLabel="Document owner — move the signed document to post-signature work";
    progressLabel="Signature completed — awaiting post-signature work";
  }else if(status==="ISSUED"&&archiveStatus==="PDF_ARCHIVED"&&lifecycleStage==="POST_SIGNATURE"){
    progressStage="FINAL_ARCHIVE_PENDING";
    pendingWithUid=ownerUid;
    pendingWithLabel="Document owner — move the completed document to 05-Final Archive";
    progressLabel="Post-signature work complete — awaiting final archive";
  }else if(status==="COMPLETED"||archiveStatus==="FINAL_ARCHIVED"){
    progressStage="FINAL_ARCHIVED";
    pendingWithLabel="No pending action";
    progressLabel="Completed — filed in 05-Final Archive";
  }else if(status==="REJECTED"){
    progressStage="REJECTED";
    pendingWithLabel="No pending action";
    progressLabel="Rejected";
  }else{
    progressStage="REQUEST_SUBMITTED";
    pendingWithLabel=record.authorisingOffice?String(record.authorisingOffice):"Awaiting authorised officer assignment";
    progressLabel="Request dispatched";
  }
  return {ownerUid,progressStage,progressLabel,pendingWithUid,pendingWithRole,pendingWithLabel,lastActivityAt:record.updatedAt||record.createdAt||null};
}
function append(record,actor,action,details,clock){
  const item=event(record,actor.uid,action,details,clock);
  const next={...record,audit:[...(record.audit||[]),item],updatedAt:item.createdAt,lastActivityAt:item.createdAt};
  return {...next,...documentRequestProgress(next)};
}
export function documentGovernanceRequiredForIssue(env,type,initiatorAuthority={}){
  const tier=documentGovernanceTier(type);
  return (String(env?.DOCUMENT_GOVERNANCE_ENFORCED||"").toLowerCase()==="true"||initiatorAuthority?.allowed===true)
    &&(tier==="tier1"||tier==="tier2")
    &&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type);
}
export function employeeCanRequest(profile,type){
  return Boolean(profile?.active!==false&&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type)&&profile?.documentRequestRights?.[type]===true&&documentGovernanceTier(type)&&documentGovernanceTier(type)!=="readOnly");
}
export function createDocumentRequest({id,type,requester,profile,details={},clock=Date.now}){
  assertActor(requester);
  if(!id||!IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE[type]||IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type)||!employeeCanRequest(profile,type))throw Object.assign(new Error("This employee is not authorised to request this document type."),{status:403,code:"DOCUMENT_REQUEST_FORBIDDEN"});
  const createdAt=stamp(clock),record={id,type,tier:documentGovernanceTier(type),requesterUid:uid(requester.uid),ownerUid:uid(requester.uid),requesterRole:requester.authorityRole||requester.role||"",details:structuredClone(details),status:"REQUESTED",archiveStatus:"NOT_ARCHIVED",assignments:[],audit:[],createdAt,updatedAt:createdAt,lastActivityAt:createdAt};
  return append(record,requester,"REQUESTED",{type,tier:record.tier,ownerUid:record.ownerUid},clock);
}
export function selectDocumentAuthoriser({requester,candidates=[]}){
  assertActor(requester);
  const rank=value=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:9999;};
  const name=value=>String(value?.displayName||value?.profile?.fullName||value?.profile?.name||value?.authorityRole||value?.role||"").trim().toLowerCase();
  const eligible=candidates.filter(c=>{
    const role=String(c.authorityRole||c.role||"").toLowerCase();
    return uid(c.uid)&&c.active===true&&c.availableForDocumentApproval!==false&&
      role.includes("director")&&!forbiddenRole(c.authorityRole||c.role)&&
      uid(c.uid)!==uid(requester.uid)&&c.authorised===true;
  }).sort((a,b)=>rank(a.seniorityRank)-rank(b.seniorityRank)||
    name(a).localeCompare(name(b))||uid(a.uid).localeCompare(uid(b.uid)));
  return eligible[0]||null;
}
export function assignDocumentRequest(record,{actor,assignee,clock=Date.now}){
  assertActor(actor);assertActor(assignee);
  if(record.status!=="REQUESTED"&&record.status!=="ASSIGNED")throw new Error("Only an open request can be assigned.");
  if(uid(actor.uid)!==uid(record.requesterUid)&&!actor.canAssign)throw Object.assign(new Error("Only the requester or an authorised coordinator may assign this request."),{status:403});
  if(!assignee.authorised||uid(assignee.uid)===uid(record.requesterUid)||uid(assignee.uid)===uid(actor.uid))throw Object.assign(new Error("A request cannot be assigned to its requester, its assigning actor, or an unauthorised user."),{status:403,code:"INVALID_DOCUMENT_ASSIGNEE"});
  const assignedAt=stamp(clock),assigneeName=String(assignee.displayName||assignee.profile?.fullName||assignee.profile?.name||"").trim(),assignment={id:crypto.randomUUID(),assigneeUid:uid(assignee.uid),assigneeRole:assignee.authorityRole||assignee.role||"",assigneeName,assignedAt,status:"ASSIGNED"};
  const next={...record,status:"ASSIGNED",assigneeUid:assignment.assigneeUid,assigneeRole:assignment.assigneeRole,assigneeName,assignments:[...(record.assignments||[]),assignment]};
  return append(next,actor,"ASSIGNED",{assignmentId:assignment.id,assigneeUid:assignment.assigneeUid},clock);
}
export function decideDocumentRequest(record,{actor,decision,reason="",clock=Date.now}){
  assertActor(actor);
  const executiveDirector=String(actor.authorityRole||actor.role||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector";
  if(record.status!=="ASSIGNED"||(!executiveDirector&&uid(actor.uid)!==uid(record.assigneeUid)))throw Object.assign(new Error("Only the current assignee or Executive Director may finalise this management request."),{status:403,code:"DOCUMENT_TASK_FORBIDDEN"});
  if(!executiveDirector&&documentAuthoriserRoleKey(record.type,actor.authorityRole||actor.role)!==documentAuthoriserRoleKey(record.type,record.assigneeRole))throw Object.assign(new Error("The active authority does not match the officer role assigned to this request."),{status:403,code:"DOCUMENT_ASSIGNEE_ROLE_MISMATCH"});
  if(!documentAuthoriserRoleAllowed(record.type,record.assigneeRole))throw Object.assign(new Error("The assigned role is not authorised to approve this document type."),{status:403,code:"DOCUMENT_ASSIGNEE_ROLE_INELIGIBLE"});
  if(uid(actor.uid)===uid(record.requesterUid))throw Object.assign(new Error("Self-authorisation is prohibited."),{status:403,code:"DOCUMENT_SELF_AUTHORISATION"});
  if(decision==="REJECTED"&&!String(reason).trim())throw new Error("A rejection reason is required.");
  if(!["APPROVED","REJECTED"].includes(decision))throw new Error("Decision must be APPROVED or REJECTED.");
  const next={...record,status:decision,decisionByUid:uid(actor.uid),decisionReason:decision==="REJECTED"?String(reason).trim():null,decidedAt:stamp(clock)};
  const assignment=[...next.assignments];assignment[assignment.length-1]={...assignment.at(-1),status:decision};
  next.assignments=assignment;
  return append(next,actor,decision,{reason:next.decisionReason},clock);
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
export function assertDocumentIssueAllowed(type,request){
  const tier=documentGovernanceTier(type);
  if(!tier||tier==="readOnly")throw Object.assign(new Error("Document Register is read-only and cannot be issued."),{status:400,code:"DOCUMENT_REGISTER_NOT_ISSUABLE"});
  if(tier==="tier3"||IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type))return true;
  if(request?.type!==type||request?.status!=="APPROVED"||!request?.decisionByUid||request.decisionByUid===request.requesterUid||!request?.assigneeUid||request.decisionByUid!==request.assigneeUid||!documentAuthoriserRoleAllowed(type,request.assigneeRole))throw Object.assign(new Error("Tier 1 and Tier 2 documents require approval from the assigned, eligible, non-requesting authorising officer before issue."),{status:409,code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
  return true;
}
export function markDocumentRequestIssued(record,{actor,documentId,reference,clock=Date.now}){
  assertActor(actor);if(record.status!=="APPROVED")throw new Error("Only an approved request can be issued.");
  const ownerUid=uid(record.ownerUid||record.requesterUid);
  return append({...record,ownerUid,status:"ISSUED",archiveStatus:"PENDING_PDF_ARCHIVE",documentId,reference,issuedAt:stamp(clock)},actor,"ISSUED",{documentId,reference,archiveStatus:"PENDING_PDF_ARCHIVE"},clock);
}
export function markDocumentRequestPdfArchived(record,{actor,document,clock=Date.now}={}){
  assertActor(actor);
  if(record?.archiveStatus==="PDF_ARCHIVED"||record?.archiveStatus==="FINAL_ARCHIVED")return record;
  const ownerUid=uid(record?.ownerUid||record?.requesterUid);
  if(!record||record.status!=="ISSUED"||!ownerUid||ownerUid!==uid(document?.ownerUid)||ownerUid!==uid(record.documentOwnerUid||document?.ownerUid))
    throw Object.assign(new Error("The issued document must belong to this authorization request's owner profile."),{status:403,code:"DOCUMENT_REQUEST_OWNER_MISMATCH"});
  if(uid(record.documentId)!==uid(document?.documentId)||document?.issuanceStatus!=="ISSUED"||!uid(document?.fileId)||!uid(document?.archiveFolderId)||!uid(document?.archivePath)||!uid(document?.sha256))
    throw Object.assign(new Error("A registered, integrity-checked issued PDF in its dedicated document archive is required."),{status:409,code:"DOCUMENT_REQUEST_ARCHIVE_NOT_VERIFIED"});
  const next={...record,ownerUid,archiveStatus:"PDF_ARCHIVED",documentLifecycleStage:uid(document.status)||"WORKING",archiveFileId:uid(document.fileId),archiveFileName:uid(document.fileName),archiveFolderId:uid(document.archiveFolderId),archivePath:uid(document.archivePath),archiveFileWebViewLink:uid(document.archiveFileWebViewLink||document.webViewLink)||null,archiveSha256:uid(document.sha256),pdfArchivedAt:document.pdfAttachedAt||stamp(clock)};
  return append(next,actor,"PDF_ARCHIVED",{documentId:document.documentId,reference:document.reference,archiveFolderId:next.archiveFolderId,archivePath:next.archivePath,fileId:next.archiveFileId,sha256:next.archiveSha256},clock);
}
export function markDocumentRequestLifecycleProgress(record,{actor,document,clock=Date.now}={}){
  assertActor(actor);
  const ownerUid=uid(record?.ownerUid||record?.requesterUid);
  if(!record||record.status!=="ISSUED"||record.archiveStatus!=="PDF_ARCHIVED"||!ownerUid||ownerUid!==uid(document?.ownerUid)||uid(record.documentId)!==uid(document?.documentId))
    throw Object.assign(new Error("Only the owner-linked issued document already stored in its dedicated archive can advance its lifecycle tracker."),{status:409,code:"DOCUMENT_REQUEST_ARCHIVE_NOT_VERIFIED"});
  const stage=uid(document.status).toUpperCase();
  if(!["PENDING_SIGNATURE","SIGNED","POST_SIGNATURE"].includes(stage))
    throw Object.assign(new Error("The document lifecycle stage is not a trackable post-issue stage."),{status:409,code:"DOCUMENT_LIFECYCLE_STAGE_INVALID"});
  if(uid(record.documentLifecycleStage).toUpperCase()===stage)return record;
  const pendingSignerUid=uid(document.pendingSignerUid||document.currentSignerUid);
  const pendingSignerLabel=uid(document.pendingSignerLabel||document.currentSignerName||document.currentSignerEmail||"Assigned signer(s) — signature pending");
  const next={...record,documentLifecycleStage:stage,pendingSignerUid,pendingSignerLabel,signatureEnvelopeId:uid(document.signatureEnvelopeId)||record.signatureEnvelopeId||null,lifecycleArchiveFolderId:uid(document.archiveFolderId)||record.lifecycleArchiveFolderId||null,lifecycleArchivePath:uid(document.archivePath)||record.lifecycleArchivePath||null,lifecycleArchiveFileId:uid(document.signedArchiveFileId||document.fileId)||record.lifecycleArchiveFileId||null,lifecycleStageUpdatedAt:stamp(clock)};
  return append(next,actor,"DOCUMENT_STAGE_UPDATED",{documentId:document.documentId,stage,signatureEnvelopeId:next.signatureEnvelopeId,pendingSignerUid:next.pendingSignerUid||null,pendingSignerLabel:next.pendingSignerLabel},clock);
}
export function markDocumentRequestFinalArchived(record,{actor,document,clock=Date.now}={}){
  assertActor(actor);
  const ownerUid=uid(record?.ownerUid||record?.requesterUid);
  if(!record||!ownerUid||ownerUid!==uid(document?.ownerUid)||uid(record.documentId)!==uid(document?.documentId))
    throw Object.assign(new Error("The final archive must remain linked to the original document owner's request."),{status:403,code:"DOCUMENT_REQUEST_OWNER_MISMATCH"});
  if(document?.status!=="FINAL_ARCHIVE"||document?.finalArchiveStatus!=="ARCHIVED"||!uid(document?.finalArchiveFileId)||!uid(document?.archiveFolderId)||!uid(document?.archivePath))
    throw Object.assign(new Error("The document has not reached the verified 05-Final Archive stage."),{status:409,code:"DOCUMENT_FINAL_ARCHIVE_NOT_VERIFIED"});
  if(record.status==="COMPLETED"&&record.archiveStatus==="FINAL_ARCHIVED")return record;
  if(record.status!=="ISSUED"||record.archiveStatus!=="PDF_ARCHIVED")
    throw Object.assign(new Error("The request must first have its issued PDF recorded before final archive completion."),{status:409,code:"DOCUMENT_REQUEST_PDF_ARCHIVE_REQUIRED"});
  const completedAt=document.finalArchivedAt||stamp(clock);
  const finalArchiveFileId=uid(document.finalArchiveFileId);
  const next={...record,ownerUid,status:"COMPLETED",archiveStatus:"FINAL_ARCHIVED",finalArchiveFileId,finalArchiveFileWebViewLink:uid(document.finalArchiveFileWebViewLink)||"https://drive.google.com/file/d/"+encodeURIComponent(finalArchiveFileId)+"/view",finalArchiveFolderId:uid(document.archiveFolderId),finalArchivePath:uid(document.archivePath),finalArchivedAt:completedAt,completedAt};
  return append(next,actor,"FINAL_ARCHIVED",{documentId:document.documentId,reference:document.reference,archiveFolderId:next.finalArchiveFolderId,archivePath:next.finalArchivePath,fileId:next.finalArchiveFileId},clock);
}

