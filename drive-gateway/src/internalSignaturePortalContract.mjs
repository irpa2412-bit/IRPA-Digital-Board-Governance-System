const clean=value=>String(value??"").trim();
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};

export const INTERNAL_SIGNATURE_STATES=Object.freeze([
 "Draft","Prepared","Sent","In Progress","Completed","Voided","Declined","Cancelled"
]);

export function assertRequiredSigningFieldsComplete(requiredFields=[],fieldValues={}) {
 const missing=(Array.isArray(requiredFields)?requiredFields:[])
  .filter(field=>field?.required===true)
  .filter(field=>{
   const value=fieldValues?.[field.fieldId];
   return value===undefined||value===null||String(value).trim()==="";
  });
 if(missing.length)fail(422,"SIGNATURE_FIELDS_INCOMPLETE","Complete every required signing field before submitting.");
 return true;
}

export function assertSigningAuthority({authenticatedUid,activeAccessProfile,verifiedAuthoritySession,expectedAuthorityRole}) {
 if(!clean(authenticatedUid)||!activeAccessProfile||activeAccessProfile.active!==true) {
  fail(403,"SIGNER_PROFILE_INACTIVE","An active access profile is required.");
 }
 if(!verifiedAuthoritySession||verifiedAuthoritySession.verified!==true||
    clean(verifiedAuthoritySession.uid)!==clean(authenticatedUid)||
    clean(verifiedAuthoritySession.authorityRole)!==clean(expectedAuthorityRole)) {
  fail(403,"SIGNING_AUTHORITY_NOT_VERIFIED","The signer must be identified by the current Gateway-verified access authority.");
 }
 const name=clean(verifiedAuthoritySession.authorisedDisplayName||activeAccessProfile.authorisedDisplayName);
 const title=clean(verifiedAuthoritySession.authorisedAppointmentTitle||activeAccessProfile.authorisedAppointmentTitle);
 if(!name||!title)fail(409,"SIGNER_AUTHORITY_IDENTITY_MISSING","The Gate-verified signer name and appointment title are required.");
 return Object.freeze({
  uid:clean(authenticatedUid),
  displayName:name,
  appointmentTitle:title,
  authorityRole:clean(expectedAuthorityRole),
  authoritySessionId:clean(verifiedAuthoritySession.sessionId)
 });
}

export function buildImmutableSigningTimestamp({signer,now=new Date(),source="GATEWAY_AUTHORITY_SESSION"}) {
 if(!signer?.uid||!signer?.displayName||!signer?.appointmentTitle) {
  fail(409,"SIGNATURE_STAMP_IDENTITY_REQUIRED","A verified signer identity and appointment title are required.");
 }
 const timestamp=now instanceof Date?now:new Date(now);
 if(Number.isNaN(timestamp.getTime()))fail(400,"SIGNATURE_TIMESTAMP_INVALID","A valid timestamp is required.");
 return Object.freeze({
  signedAt:timestamp.toISOString(),
  signerUid:clean(signer.uid),
  signerName:clean(signer.displayName),
  signerTitle:clean(signer.appointmentTitle),
  authorityRole:clean(signer.authorityRole),
  authoritySessionId:clean(signer.authoritySessionId),
  timestampSource:source,
  immutable:true
 });
}

export function mayResendInternalSigningLink({envelopeStatus,signerStatus}) {
 const envelope=clean(envelopeStatus).toLowerCase();
 const signer=clean(signerStatus).toLowerCase();
 return !["completed","voided","declined","cancelled","canceled"].includes(envelope)&&
  !["signed","completed","declined","revoked"].includes(signer);
}

export function assertCanRevokeInternalSigningLink({envelopeStatus,signerStatus}) {
 if(!mayResendInternalSigningLink({envelopeStatus,signerStatus})) {
  fail(409,"SIGNING_LINK_NOT_REVOCABLE","A completed or terminal signer link cannot be revoked or replaced.");
 }
 return true;
}

export function buildCompletedMyDocumentsDelivery({envelopeId,ownerUid,driveFileId,sha256,completedAt,auditTrailId}) {
 if(!clean(envelopeId)||!clean(ownerUid)||!clean(driveFileId)||! /^[a-f0-9]{64}$/i.test(clean(sha256))||
    !clean(completedAt)||!clean(auditTrailId)) {
  fail(422,"COMPLETED_DOCUMENT_DELIVERY_FIELDS_REQUIRED","A completed envelope, owner, Drive file, SHA-256 and audit trail are required.");
 }
 return Object.freeze({
  envelopeId:clean(envelopeId),
  ownerUid:clean(ownerUid),
  driveFileId:clean(driveFileId),
  sha256:clean(sha256).toLowerCase(),
  completedAt:clean(completedAt),
  auditTrailId:clean(auditTrailId),
  destination:"OWNER_MY_DOCUMENTS",
  archiveStatus:"COMPLETED"
 });
}

export function assertInternalSignatureSubmission({requiredFields,fieldValues,reviewRequired=false}) {
 assertRequiredSigningFieldsComplete(requiredFields,fieldValues);
 if(reviewRequired===true) {
  return {allowed:true,reviewGateApplied:false,reason:"A separate mandatory review gate is not part of the signing submission contract."};
 }
 return {allowed:true,reviewGateApplied:false};
}

export function buildInternalSignatureLifecycleTransition({from,to,requiredFields,fieldValues}) {
 const allowed = {
  Draft:["Prepared","Voided"],
  Prepared:["Sent","Voided"],
  Sent:["In Progress","Voided","Cancelled"],
  "In Progress":["Completed","Declined","Voided"]
 };
 if(!INTERNAL_SIGNATURE_STATES.includes(from)||!INTERNAL_SIGNATURE_STATES.includes(to)||
    !(allowed[from]||[]).includes(to)) {
  fail(409,"INVALID_SIGNATURE_LIFECYCLE_TRANSITION","The requested signing lifecycle transition is not permitted.");
 }
 if(to==="Completed")assertRequiredSigningFieldsComplete(requiredFields,fieldValues);
 return Object.freeze({from,to,updatedAt:new Date().toISOString()});
}
