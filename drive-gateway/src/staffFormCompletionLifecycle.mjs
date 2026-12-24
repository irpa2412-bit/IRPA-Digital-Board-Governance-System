const clean=value=>String(value??"").trim();
const HASH=/^[a-f0-9]{64}$/i;
const fail=(code,message)=>{throw Object.assign(new Error(message),{code});};

/**
 * Runs the irreversible staff-form completion chain only after canonical
 * Signature Gateway verification. Each side effect receives a stable
 * idempotency key and its confirmed result is persisted before the next step.
 *
 * Adapters are supplied by the Gateway route; this module never sends email,
 * creates Drive files, or issues documents by itself.
 */
export async function completeStaffFormAfterVerifiedSignature({
  request,
  envelopeId,
  verifyCanonicalSignatureEnvelope,
  resolveRequesterMyDocumentsDestination,
  issueStaffApplicationDocument,
  fileIssuedStaffFormInMyDocuments,
  notifyStaffFormRequester,
  persistRequest,
  appendAudit,
  now=()=>new Date().toISOString()
}={}){
  if(!request?.id||!request?.requesterUid)fail("STAFF_REQUEST_IDENTITY_REQUIRED","A persisted staff request and requester identity are required.");
  if(!clean(envelopeId)||clean(request.signatureEnvelopeId)!==clean(envelopeId))fail("STAFF_SIGNATURE_ENVELOPE_MISMATCH","The completion envelope does not match the request's recorded signature envelope.");
  if(typeof verifyCanonicalSignatureEnvelope!=="function"||
     typeof resolveRequesterMyDocumentsDestination!=="function"||
     typeof issueStaffApplicationDocument!=="function"||
     typeof fileIssuedStaffFormInMyDocuments!=="function"||
     typeof notifyStaffFormRequester!=="function"||
     typeof persistRequest!=="function"||
     typeof appendAudit!=="function")fail("STAFF_COMPLETION_ADAPTER_UNAVAILABLE","The verified-signature issuance and filing adapters are not configured.");
  if(request.status!=="SIGNATURE_PENDING"&&request.status!=="ISSUED_PENDING_ARCHIVE"&&request.status!=="ARCHIVED_PENDING_NOTICE"&&request.status!=="COMPLETED")
    fail("STAFF_REQUEST_NOT_READY_FOR_SIGNATURE_COMPLETION","The staff request has not reached its final authorised signature stage.");

  let current={...request};
  const save=async(event,patch,details={})=>{
    const at=now();
    current={...current,...patch,updatedAt:at};
    await persistRequest(current);
    await appendAudit({requestId:current.id,event,at,...details});
  };

  const verified=await verifyCanonicalSignatureEnvelope(envelopeId);
  const verifiedSigners=Array.isArray(verified?.envelope?.signers)?verified.envelope.signers:[];
  const evidenceIds=Array.isArray(verified?.envelope?.completion?.cryptographicEvidenceIds)
    ?verified.envelope.completion.cryptographicEvidenceIds:[];
  const signerIds=verifiedSigners.map(s=>String(s?.id||"")).filter(Boolean);
  const quorumVerified=verifiedSigners.length>0&&
    verifiedSigners.every(s=>s?.status==="Signed"&&s?.signedAt&&s?.id)&&
    signerIds.length===verifiedSigners.length&&new Set(signerIds).size===signerIds.length;
  const evidenceVerified=evidenceIds.length===verifiedSigners.length&&
    new Set(evidenceIds).size===evidenceIds.length&&evidenceIds.every(id=>clean(id));
  if(!verified?.ok||verified.envelope?.id!==envelopeId||verified.envelope?.status!=="Completed"||
     !verified.envelope?.completion?.primaryStorageId||!HASH.test(String(verified.finalHash||""))||
     !quorumVerified||!evidenceVerified||
     String(verified.envelope.completion.finalHash||"").toLowerCase()!==String(verified.finalHash||"").toLowerCase())
    fail("STAFF_SIGNATURE_NOT_VERIFIED","The canonical Signature Gateway envelope, every required signer, cryptographic evidence, completed PDF reference and matching final PDF SHA-256 must verify before issuance.");
  const verifiedHash=String(verified.finalHash).toLowerCase();
  if(current.signatureVerification&&String(current.signatureVerification.finalHash||"").toLowerCase()!==verifiedHash)
    fail("STAFF_SIGNATURE_VERIFICATION_CHANGED","The canonical completed envelope hash differs from the previously recorded verification; issuance is stopped.");
  if(!current.signatureVerification){
    await save("STAFF_SIGNATURE_VERIFIED",{
      signatureVerification:{envelopeId,finalHash:verifiedHash,verifiedAt:now(),signerIds},
      signatureStatus:"VERIFIED"
    },{envelopeId,finalHash:verifiedHash,evidenceCount:evidenceIds.length});
  }

  if(!current.issuedDocument){
    const issued=await issueStaffApplicationDocument(current,{
      envelopeId,
      finalHash:current.signatureVerification.finalHash,
      idempotencyKey:"staff-form:"+current.id+":issue"
    });
    if(!issued?.issued||!clean(issued.documentId)||!HASH.test(String(issued.sha256||""))||String(issued.sha256).toLowerCase()!==current.signatureVerification.finalHash)
      fail("STAFF_DOCUMENT_ISSUANCE_UNVERIFIED","Official issuance must return an issued document whose SHA-256 matches the verified signed PDF.");
    await save("STAFF_APPLICATION_ISSUED",{
      status:"ISSUED_PENDING_ARCHIVE",
      issuanceStatus:"ISSUED",
      issuedDocument:{documentId:String(issued.documentId),reference:clean(issued.reference),sha256:String(issued.sha256).toLowerCase(),issuedAt:issued.issuedAt||now()}
    },{documentId:String(issued.documentId),sha256:String(issued.sha256).toLowerCase()});
  }

  if(!current.myDocumentsFiling){
    const destination=await resolveRequesterMyDocumentsDestination(current.requesterUid,current);
    if(!destination?.ownerProfileId||!destination?.profileFolderId)
      fail("REQUESTER_MY_DOCUMENTS_DESTINATION_UNVERIFIED","The requester's institutional profile and My Documents folder must be resolved before filing.");
    const filed=await fileIssuedStaffFormInMyDocuments(current.issuedDocument,{
      requesterUid:current.requesterUid,
      destination,
      idempotencyKey:"staff-form:"+current.id+":my-documents"
    });
    if(!filed?.filed||!clean(filed.fileId)||String(filed.sha256||"").toLowerCase()!==current.issuedDocument.sha256||
       String(filed.ownerProfileId||"")!==String(destination.ownerProfileId)||
       String(filed.profileFolderId||"")!==String(destination.profileFolderId))
      fail("REQUESTER_MY_DOCUMENTS_FILING_UNVERIFIED","My Documents filing must confirm requester-profile ownership, destination folder and matching SHA-256.");
    await save("STAFF_APPLICATION_FILED_IN_MY_DOCUMENTS",{
      status:"ARCHIVED_PENDING_NOTICE",
      myDocumentsFiling:{fileId:String(filed.fileId),ownerProfileId:String(filed.ownerProfileId),profileFolderId:String(filed.profileFolderId),sha256:String(filed.sha256).toLowerCase(),filedAt:filed.filedAt||now()}
    },{fileId:String(filed.fileId),ownerProfileId:String(filed.ownerProfileId),profileFolderId:String(filed.profileFolderId)});
  }

  if(!current.requesterNotice){
    const notice=await notifyStaffFormRequester(current.requesterUid,{
      requestId:current.id,
      documentId:current.issuedDocument.documentId,
      reference:current.issuedDocument.reference,
      fileId:current.myDocumentsFiling.fileId,
      idempotencyKey:"staff-form:"+current.id+":completion-notice"
    });
    if(!notice?.sent||!clean(notice.notificationId))
      fail("STAFF_REQUESTER_NOTICE_UNVERIFIED","Requester completion notice must be confirmed before the request is marked complete.");
    await save("STAFF_APPLICATION_COMPLETION_NOTICE_SENT",{
      requesterNotice:{notificationId:String(notice.notificationId),sentAt:notice.sentAt||now(),status:"SENT"},
      status:"COMPLETED",
      applicationStatus:"COMPLETED",
      completedAt:now()
    },{notificationId:String(notice.notificationId),documentId:current.issuedDocument.documentId});
  }

  return {ok:true,request:current,sequence:["SIGNATURE_VERIFIED","DOCUMENT_ISSUED","MY_DOCUMENTS_FILED","REQUESTER_NOTIFIED"]};
}
