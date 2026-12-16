export const CLASSIFICATIONS = ["Public","Internal","Confidential","Restricted"];
export const WORKFLOW_STAGES = ["WORKING","PENDING_SIGNATURE","SIGNED","POST_SIGNATURE","FINAL_ARCHIVE"];

export const DOCUMENT_FORMAT_REQUIREMENTS = {
  Governance: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation","text/plain","image/png","image/jpeg"],
  CASH_RECEIPT_EVIDENCE: ["application/pdf","image/png","image/jpeg"],
  Finance: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","text/plain","image/png","image/jpeg"],
  Procurement: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","text/plain","image/png","image/jpeg"],
  Administrative: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation","text/plain","text/csv","image/png","image/jpeg","image/webp"],
  HR: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","text/plain","image/png","image/jpeg"],
  Research: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation","text/csv","text/plain","image/png","image/jpeg","image/webp"],
  "Research Archive": ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation","text/csv","text/plain","image/png","image/jpeg","image/webp"],
  Project: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation","text/csv","text/plain","image/png","image/jpeg","image/webp"],
  Other: ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation","application/vnd.oasis.opendocument.text","application/vnd.oasis.opendocument.spreadsheet","application/vnd.oasis.opendocument.presentation","application/rtf","text/plain","text/csv","text/tab-separated-values","text/markdown","text/html","application/xhtml+xml","application/epub+zip","application/json","application/xml","text/xml","image/png","image/jpeg","image/webp","image/svg+xml"]
};
const normalize = v => String(v ?? "").trim();
const unwrapFirestoreValue = value => value && typeof value === "object"
  ? value.stringValue ?? value.integerValue ?? value.doubleValue ?? value.booleanValue ?? value
  : value;
const list = v => Array.isArray(v) ? v.map(item => normalize(unwrapFirestoreValue(item))).filter(Boolean) : [];
export function resolveIdentity({uid,email,member,employee,admin,signatureProfile}={}) {
  if (!normalize(uid)) throw new Error("Authenticated user UID is required.");
  const activeAdmin = Boolean(admin?.active === true);
  const activeMember = [member?.status,member?.registrationStatus].some(v => ["active","activated"].includes(String(v||"").toLowerCase()));
  const activeEmployee = [employee?.status,employee?.employmentStatus,employee?.registrationStatus].some(v => ["active","activated"].includes(String(v||"").toLowerCase()));
  const activePersonal = Boolean(signatureProfile && (
    [signatureProfile.status,signatureProfile.registrationStatus].some(v => ["active","activated"].includes(String(v||"").toLowerCase())) ||
    signatureProfile.active === true || signatureProfile.accountActivated === true
  ) && signatureProfile.accountActivated !== false);
  if (!activeAdmin && !activeMember && !activeEmployee && !activePersonal) throw new Error("An active IRPA member, employee, personal signature, or administrator profile is required.");
  const roles = [...list(member?.roles),...list(member?.assignedRoles),...list(member?.selectedRoles),member?.role,...list(employee?.roles),...list(employee?.assignedRoles),...list(employee?.selectedRoles),employee?.role].map(normalize).filter(Boolean);
  const actorType = activeAdmin ? "ADMINISTRATOR" : activeEmployee ? "EMPLOYEE" : activeMember ? "MEMBER" : "PERSONAL_PROFILE";
  return {uid:normalize(uid),email:normalize(email).toLowerCase(),actorType,roles:[...new Set(roles)],department:normalize(employee?.department||member?.department),unit:normalize(employee?.unit||member?.unit)};
}
export function canUpload(identity,{classification="Internal",documentType="Administrative",archiveCategory="Administrative Documents",contentType=""}={}) {
  const c=normalize(classification),t=normalize(documentType),a=normalize(archiveCategory);
  const requiredFormats=DOCUMENT_FORMAT_REQUIREMENTS[t]||DOCUMENT_FORMAT_REQUIREMENTS.Other;
  if(contentType&&!requiredFormats.includes(normalize(contentType)))return{allowed:false,reason:"The selected file format does not meet the requirements for this document type."};
  if(!CLASSIFICATIONS.includes(c))return{allowed:false,reason:"Invalid classification."};
  if(!t||!a)return{allowed:false,reason:"Document type and archive category are required."};
  if((t==="Research Archive"||a==="Research Documents")&&c==="Public")return{allowed:false,reason:"Research Archive documents cannot be classified as Public."};
  const roleSet=new Set((Array.isArray(identity?.roles)?identity.roles:[]).map(role=>normalize(role).toLowerCase()));
  if(identity?.actorType==="ADMINISTRATOR")roleSet.add("administrator");
  const hasAnyRole=allowed=>allowed.some(role=>roleSet.has(role));
  // Canonical roles work independently. Occupational titles are accepted only
  // with their exact corresponding department; department membership alone never grants access.
  const department=normalize(identity?.department).toLowerCase();
  const hasFinanceAuthority=hasAnyRole(["finance","administrator"])||(roleSet.has("finance officer")&&department==="finance");
  const cashReceiptIssuerRoles=new Set(["executive director","director finance & administration","director of finance and administration","director finance and administration","director internal oversight","director of internal oversight","internal oversight director"]);
  const cashReceiptEvidenceUpload=t==="CASH_RECEIPT_EVIDENCE"&&[...roleSet].some(role=>cashReceiptIssuerRoles.has(role));
  const hasResearchAuthority=hasAnyRole(["research","administrator"])||(roleSet.has("research officer")&&department==="research, statistics and knowledge");
  if(c==="Restricted"&&!hasAnyRole(["administrator","restricted","restricted_document_upload"]))return{allowed:false,code:"CATEGORY_RESTRICTED",reason:"Restricted document upload permission is required."};
  if((t==="Administrator"||a==="Administrator Documents")&&!hasAnyRole(["administrator","administrator_document_upload"]))return{allowed:false,code:"CATEGORY_ADMINISTRATOR",reason:"Administrator document upload permission is required."};
  if(a==="Finance Documents"&&!hasFinanceAuthority&&!cashReceiptEvidenceUpload)return{allowed:false,code:"CATEGORY_FINANCE",reason:"Finance document upload authority is required."};
  if(a==="Procurement Documents"&&!hasAnyRole(["procurement","administrator"]))return{allowed:false,code:"CATEGORY_PROCUREMENT",reason:"Procurement document upload authority is required."};
  if((t==="Research Archive"||a==="Research Documents")&&!hasResearchAuthority)return{allowed:false,code:"CATEGORY_RESEARCH",reason:"Research Archive upload authority is required."};
  return{allowed:true};
}
export function canRead(identity,doc) {
  if(!doc||!normalize(doc.documentId||doc.id))return{allowed:false,reason:"Document registry record is required."};
  if(identity.actorType==="ADMINISTRATOR")return{allowed:true,reason:"Administrator"};
  const c=normalize(doc.classification||"Internal");
  if(c==="Public"||c==="Internal")return{allowed:true,reason:c};
  if(normalize(doc.ownerUid)===identity.uid)return{allowed:true,reason:"Owner"};
  if(list(doc.authorizedUids).includes(identity.uid))return{allowed:true,reason:"Explicit user authorization"};
  if(list(doc.authorizedDepartments).includes(identity.department))return{allowed:true,reason:"Department authorization"};
  if(list(doc.authorizedRoles).some(r=>identity.roles.includes(r)))return{allowed:true,reason:"Role authorization"};
  return{allowed:false,reason:normalize(doc.classification||"Controlled")+" document is not authorized for this user."};
}
export function canTransition(identity,doc,targetStage) {
  const target=normalize(targetStage);
  if(!WORKFLOW_STAGES.includes(target))return{allowed:false,reason:"Invalid workflow stage."};
  if(!canRead(identity,doc).allowed)return{allowed:false,reason:"Document access is required."};
  if(target==="PENDING_SIGNATURE"&&normalize(doc.status)!=="WORKING")return{allowed:false,reason:"Only working documents can be sent for signature."};
  if(target==="SIGNED"&&normalize(doc.status)!=="PENDING_SIGNATURE")return{allowed:false,reason:"Only documents pending signature can be marked signed."};
  if(target==="POST_SIGNATURE"&&normalize(doc.status)!=="SIGNED")return{allowed:false,reason:"Only signed documents can enter post-signature processing."};
  if(target==="FINAL_ARCHIVE"&&normalize(doc.status)!=="POST_SIGNATURE")return{allowed:false,reason:"Only post-signature documents can enter final archive."};
  if((target==="SIGNED"||target==="FINAL_ARCHIVE")&&identity.actorType!=="ADMINISTRATOR"&&normalize(doc.ownerUid)!==identity.uid&&!list(doc.authorizedRoles).some(r=>identity.roles.includes(r)))return{allowed:false,reason:"Workflow authority is required."};
  return{allowed:true};
}
export function buildDocumentRecord(identity,input,{documentId,fileId,fileName,fileSize,sha256,archivePath}={}) {
  const now=new Date().toISOString(),id=normalize(documentId||input.documentId||input.reference);
  if(!id)throw new Error("Document ID/reference is required.");
  const c=normalize(input.classification||"Internal");
  return{documentId:id,reference:normalize(input.reference)||id,title:normalize(input.title)||normalize(fileName)||id,fileName:normalize(fileName),fileId:normalize(fileId),storageProvider:"Google Drive",fileSize:Number(fileSize||0),sha256:normalize(sha256),ownerUid:identity.uid,ownerType:identity.actorType,department:identity.department||null,unit:identity.unit||null,documentType:normalize(input.documentType),archiveCategory:normalize(input.archiveCategory),classification:c,accessPolicy:c==="Public"?"PUBLIC":c==="Internal"?"IRPA_INTERNAL":"CONTROLLED",authorizedUids:[identity.uid],authorizedRoles:list(input.authorizedRoles),authorizedDepartments:list(input.authorizedDepartments),status:"WORKING",authorizationStatus:"AUTHORIZED",signatureStatus:"NOT_SENT",postSignatureStatus:"NOT_STARTED",finalArchiveStatus:"NOT_ARCHIVED",version:normalize(input.version)||"1.0",parentDocumentId:normalize(input.parentDocumentId)||null,supersedesDocumentId:normalize(input.supersedesDocumentId)||null,archivePath:normalize(archivePath),uploadedAt:now,uploadedByUid:identity.uid,createdAt:now,updatedAt:now};
}
