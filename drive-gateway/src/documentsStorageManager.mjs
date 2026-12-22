const clean=value=>String(value??"").trim();
const id=value=>clean(value).replace(/[^A-Za-z0-9_-]/g,"");
const norm=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
const bytes=value=>Number.isFinite(Number(value))?Math.max(0,Number(value)):0;
const dateValue=value=>{
  if(value&&typeof value.toDate==="function")return value.toDate();
  if(value&&typeof value==="object"&&Number.isFinite(Number(value.seconds)))return new Date(Number(value.seconds)*1000);
  const date=new Date(value);return Number.isNaN(date.getTime())?null:date;
};
const iso=value=>{const date=dateValue(value);return date?date.toISOString():null;};
const plusTenYears=value=>{const date=dateValue(value);if(!date)return null;const next=new Date(date);next.setUTCFullYear(next.getUTCFullYear()+10);return next;};
const isTrial=record=>{
  const origin=clean(record?.recordOrigin).toUpperCase();
  if(origin==="PRODUCTION"||origin==="REAL"||record?.isTrial===false||record?.trialData===false)return false;
  return origin==="TRIAL"||origin==="TEST"||record?.trialData===true||record?.isTrial===true||clean(record?.environment).toUpperCase()==="TRIAL"||Boolean(record?.testRunId);
};
const meetingLinked=record=>Boolean(
  record?.meetingId||record?.meetingRecordId||record?.sourceMeetingId||record?.meetingReference||record?.meetingDate||record?.proceedingsDate||record?.meetingFinalDate||
  /meeting|proceedings|attendance|minutes|board resolution|meeting resolution|voting record/i.test([record?.documentType,record?.recordType,record?.archiveCategory,record?.title].filter(Boolean).join(" "))
);
const financeOrApprovalLinked=record=>{
  const refs=["approvalRequestId","authorizationRequestId","authorisationRequestId","approvalId","workflowActionId","workflowId","financeRecordId","financeRecordReference","financeTransactionId","paymentVoucherId","invoiceId","cashReceiptId","procurementRequestId","purchaseOrderId","evidenceDocumentId","relatedDocumentId","linkedDocumentId","sourceFinanceRecordId","donorInvoiceId","bankReconciliationId"];
  const authorizationStatus=clean(record?.authorizationStatus||record?.authorisationStatus).toUpperCase();
  const approvalStatus=clean(record?.approvalStatus).toUpperCase();
  return refs.some(key=>record?.[key]!==undefined&&record?.[key]!==null&&clean(record[key])!=="")||
    clean(record?.archiveCategory)==="Finance Documents"||
    (authorizationStatus&&authorizationStatus!=="NOT_REQUIRED")||
    (approvalStatus&&approvalStatus!=="NOT_REQUIRED"&&approvalStatus!=="DRAFT");
};
const governanceRecord=record=>record?.isGovernanceRecord===true||/governance|board|policy|resolution/i.test([record?.archiveCategory,record?.documentType,record?.classification,record?.title].filter(Boolean).join(" "));
const recordDate=record=>record?.proceedingsDate||record?.meetingFinalDate||record?.meetingDate||record?.documentDate||record?.date||record?.issuedAt||record?.createdAt||record?.uploadedAt;
const driveIds=record=>{
  const fields=["fileId","driveFileId","archiveFileId","governanceArchiveFileId","signedArchiveFileId","finalArchiveFileId","workbookFileId"];
  const values=fields.map(key=>({key,fileId:id(record?.[key])})).filter(item=>item.fileId);
  const storageProvider=clean(record?.storageProvider).toLowerCase();
  const driveReference=record?.storageReference?.provider==="drive"||(typeof record?.storageReference==="string"&&record.storageReference.startsWith("drive://"))||(typeof record?.storageUri==="string"&&record.storageUri.startsWith("drive://"));
  if(record?.primaryStorageId&&(storageProvider==="drive"||driveReference))values.push({key:"primaryStorageId",fileId:id(record.primaryStorageId)});
  for(const [key,reference] of [["storageReference",record?.storageReference],["storageUri",record?.storageUri],["fileUrl",record?.fileUrl]]){
    if(reference&&typeof reference==="object"&&reference.provider==="drive"&&id(reference.fileId))values.push({key,fileId:id(reference.fileId)});
    if(typeof reference==="string"&&reference.startsWith("drive://"))values.push({key,fileId:id(reference.slice(8))});
  }
  return [...new Map(values.map(item=>[item.fileId,item])).values()].filter(item=>!(Array.isArray(record?.storageDeletedFileIds)&&record.storageDeletedFileIds.includes(item.fileId)));
};
function parseDescription(value){try{return typeof value==="string"?JSON.parse(value||"{}"):(value||{});}catch{return{};}}
async function firestoreRecord(deps,env,collection,recordId){
  const token=await deps.getFirestoreAdminAccessToken(env);
  const raw=await deps.getFirestoreDocument(env,collection+"/"+id(recordId),token);
  return raw?deps.firestoreDocumentToPlain(raw):null;
}
async function profileRole(deps,env,uid){
  const [member,employee]=await Promise.all([
    firestoreRecord(deps,env,"members",uid).catch(()=>null),
    firestoreRecord(deps,env,"employees",uid).catch(()=>null)
  ]);
  const records=[member,employee].filter(Boolean);
  const active=records.some(record=>[record.status,record.employmentStatus,record.registrationStatus].some(value=>["active","activated","registered"].includes(clean(value).toLowerCase())));
  const roles=records.flatMap(record=>[record.role,record.institutionalDesignation,record.position,...(Array.isArray(record.roles)?record.roles:[])]).filter(Boolean).map(norm);
  return {active,roles};
}
function signedDioEvidence(envelope,reviewerUid,authorizationDocumentId){
  const signers=[...(Array.isArray(envelope?.signers)?envelope.signers:[]),...(Array.isArray(envelope?.recipients)?envelope.recipients:[])];
  const signer=signers.find(item=>clean(item.uid||item.signerUid||item.userUid||item.recipientUid)===reviewerUid&&(
    clean(item.status).toLowerCase()==="signed"||item.signedAt||item.completedAt
  ));
  const finalHash=clean(envelope?.completion?.finalHash||envelope?.finalHash||envelope?.gatewayFinalHash);
  return Boolean(
    signer&&clean(envelope?.documentId)===authorizationDocumentId&&
    clean(envelope?.status).toLowerCase()==="completed"&&
    /^[a-f0-9]{64}$/i.test(finalHash)&&
    (signer.signedAt||signer.completedAt||envelope?.completedAt)
  )?iso(signer.signedAt||signer.completedAt||envelope.completedAt):null;
}
export function classifyStorageDocument(record,{now=new Date(),hasVerifiedKeepCopy=false}={}){
  const trial=isTrial(record);
  if(financeOrApprovalLinked(record))return {allowed:false,reason:"Blocked: this document is linked to an approval, Finance or Procurement record."};
  if(!trial&&meetingLinked(record))return {allowed:false,reason:"Blocked: real meeting and proceedings records are not deletable."};
  if(!trial&&governanceRecord(record)&&!hasVerifiedKeepCopy)return {allowed:false,reason:"Blocked: deletion is allowed only when an independently verified identical copy is retained for this governance record."};
  if(trial)return {allowed:true,reason:"Explicit TRIAL/test record; direct disposal is permitted after ownership and Drive checks."};
  const sourceDate=recordDate(record),date= dateValue(sourceDate);
  if(!date)return {allowed:false,reason:"Blocked: the document/proceedings date is missing, so the ten-year retention period cannot be verified."};
  const retainUntil=plusTenYears(date);
  if(!retainUntil||retainUntil>now)return {allowed:false,reason:"Blocked: the document is still within its ten-year retention period (retain until "+(retainUntil?.toISOString().slice(0,10)||"unknown")+")."};
  return {allowed:true,reason:"Retention period elapsed; ED authorisation and a DIO-signed authorisation document are still required."};
}
export function findStorageDuplicates(items){
  const groups=[],seen=new Set();
  const byHash=new Map(),bySize=new Map();
  for(const item of items){
    if(item.provider!=="drive"||!item.fileId||!item.size)continue;
    if(item.sha256){const key="sha256:"+item.sha256.toLowerCase();byHash.set(key,[...(byHash.get(key)||[]),item]);}
    const key="size:"+item.size;bySize.set(key,[...(bySize.get(key)||[]),item]);
  }
  for(const [key,rows] of byHash)if(rows.length>1){groups.push({id:key,matchType:"SHA256",verified:true,size:rows[0].size,sha256:rows[0].sha256,items:rows.map(x=>({documentId:x.documentId,fileId:x.fileId,title:x.title}))});for(const row of rows)seen.add(row.documentId+":"+row.fileId);}
  for(const [key,rows] of bySize)if(rows.length>1){const remaining=rows.filter(row=>!seen.has(row.documentId+":"+row.fileId));if(remaining.length>1)groups.push({id:key,matchType:"SIZE",verified:false,size:rows[0].size,items:remaining.map(x=>({documentId:x.documentId,fileId:x.fileId,title:x.title}))});}
  return groups;
}
export function createDocumentsStorageManagerRouter(deps){
  const json=(request,body,status=200)=>deps.json(body,status,deps.corsHeaders(request));
  const featureEnabled=env=>String(env?.DOCUMENTS_STORAGE_MANAGER_ENABLED||"").toLowerCase()==="true";
  async function driveMetadata(env,token,fileId){
    return deps.driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true&fields=id,name,mimeType,size,createdTime,modifiedTime,trashed,description");
  }
  async function listItems(env,identity,documents){
    const token=await deps.getDriveAccessToken(env),items=[];
    for(const record of documents.filter(row=>clean(row.ownerUid)===clean(identity.uid))){
      const ids=driveIds(record),deleted=Array.isArray(record.storageDeletedFileIds)?record.storageDeletedFileIds:[];
      for(const entry of ids){
        let metadata=null,description={},error="";
        try{metadata=await driveMetadata(env,token,entry.fileId);description=parseDescription(metadata.description);}catch(e){error=e?.message||"Drive metadata could not be read.";}
        const verified=Boolean(metadata&&clean(metadata.id)===entry.fileId&&description.irpaGovernance===true&&clean(description.documentId)===clean(record.documentId||record.id)&&(!description.ownerUid||clean(description.ownerUid)===clean(record.ownerUid)));
        const size=bytes(metadata?.size||record[entry.key==="workbookFileId"?"workbookFileSize":"fileSize"]);
        items.push({
          key:clean(record.documentId||record.id)+":"+entry.fileId,documentId:clean(record.documentId||record.id),fileId:entry.fileId,
          title:clean(record.title||record.fileName||metadata?.name||"Untitled document"),fileName:clean(metadata?.name||record.fileName||record.title),
          size,createdAt:iso(metadata?.createdTime||record.createdAt||record.uploadedAt),documentDate:iso(recordDate(record)),
          documentType:clean(record.documentType||record.type||"Document"),status:clean(record.status||"WORKING"),
          archiveCategory:clean(record.archiveCategory),recordOrigin:clean(record.recordOrigin||"UNCLASSIFIED"),
          provider:"drive",sha256:clean(description.sha256||record[entry.key==="workbookFileId"?"workbookSha256":"sha256"]),
          verified,trashed:metadata?.trashed===true,available:Boolean(metadata&&!metadata.trashed),alreadyDeleted:deleted.includes(entry.fileId),
          blockReason:verified?"":(error||"Drive object does not match the registered IRPA document."),
          policyReason:classifyStorageDocument(record).reason,isTrial:isTrial(record),ownerUid:clean(record.ownerUid)
        });
      }
      const nonDriveRefs=[
        ["storageReference",record.storageReference],["storageUri",record.storageUri],["storagePath",record.storagePath],
        ["emergencyArchiveRef",record.emergencyArchiveRef],["emergencyStorageUri",record.emergencyStorageUri],
        ["primaryStorageId",record.primaryStorageId&&!driveIds(record).some(item=>item.fileId===id(record.primaryStorageId))?{provider:clean(record.storageProvider).toLowerCase()||"unknown",primaryStorageId:record.primaryStorageId}:null]
      ].filter(([,ref])=>ref);
      const seenNonDrive=new Set();
      for(const [field,ref] of nonDriveRefs){
        const provider=typeof ref==="string"?(ref.startsWith("firestore-emergency://")?"firestore-emergency":ref.startsWith("r2://")?"r2":ref.startsWith("drive://")?"drive":"non-drive"):clean(ref.provider||"non-drive").toLowerCase();
        if(provider==="drive")continue;
        const referenceId=typeof ref==="string"?ref:clean(ref.primaryStorageId||ref.uri||ref.storageUri||"");
        const unique=provider+":"+referenceId;if(seenNonDrive.has(unique))continue;seenNonDrive.add(unique);
        items.push({
          key:clean(record.documentId||record.id)+":"+field+":"+provider,documentId:clean(record.documentId||record.id),fileId:"",title:clean(record.title||record.fileName||"Untitled document"),
          fileName:clean(record.fileName||record.title),size:bytes(record[field+"Size"]||record.fileSize||record.size),createdAt:iso(record.createdAt||record.uploadedAt),
          documentDate:iso(recordDate(record)),documentType:clean(record.documentType||record.type||"Document"),status:clean(record.status||"WORKING"),
          archiveCategory:clean(record.archiveCategory),recordOrigin:clean(record.recordOrigin||"UNCLASSIFIED"),provider,
          sha256:clean(record.sha256),verified:false,available:true,alreadyDeleted:false,policyReason:classifyStorageDocument(record).reason,isTrial:isTrial(record),ownerUid:clean(record.ownerUid),
          blockReason:"This object is not stored as a Google Drive file; permanent Drive deletion cannot release its storage."
        });
      }
    }
    return items;
  }
  async function hasActiveApprovalLink(env,documentId,excludeWorkflowId){
    if(typeof deps.getFirestoreDocumentsByField!=="function")return {blocked:true,reason:"Approval-link verification is unavailable; disposal is blocked."};
    const token=await deps.getFirestoreAdminAccessToken(env);
    for(const field of ["sourceRecordId","supportingDocumentId","documentId","relatedId"]){
      let rawRows=[];
      try{rawRows=await deps.getFirestoreDocumentsByField(env,"workflowActions",field,documentId,token,50);}catch{return {blocked:true,reason:"Approval-link verification failed; disposal is blocked."};}
      for(const raw of rawRows||[]){
        const record=deps.firestoreDocumentToPlain(raw)||{};
        const recordId=id(String(raw?.name||"").split("/").pop()||record.id);
        if(recordId&&recordId===excludeWorkflowId)continue;
        if(!["Rejected","Cancelled","Voided"].includes(clean(record.status)))return {blocked:true,reason:"Blocked: this document is linked to an active authorisation/approval workflow."};
      }
    }
    return {blocked:false};
  }
  async function getWorkflowAuthorization(env,identity,workflowId,target){
    const workflow=await firestoreRecord(deps,env,"workflowActions",workflowId);
    if(!workflow||workflow.workflowType!=="Authorization"||workflow.module!=="Authorization & Approvals"||!["Approved","Completed"].includes(clean(workflow.status)))
      return {ok:false,reason:"An approved Authorization & Approvals workflow is required."};
    if(clean(workflow.requestedByUid)!==clean(identity.uid)||clean(workflow.sourceRecordType)!=="Document"||clean(workflow.sourceRecordId)!==clean(target.documentId)||clean(workflow.sourceRecordReference)!==clean(target.reference))
      return {ok:false,reason:"The authorisation workflow must be requested by this document owner and linked to this exact target document; the DIO-signed authorisation document must be a separate supporting document."};
    if(clean(workflow.requestCategory)!=="Asset / Property"||clean(workflow.applicationDetails?.assetAction)!=="Disposal")
      return {ok:false,reason:"The existing Asset / Property workflow must record the Action Requested as Disposal."};
    const disposalDescription=clean(workflow.applicationDetails?.assetDescription).toLowerCase();
    if(!disposalDescription.includes(clean(target.documentId).toLowerCase())||(clean(target.reference)&&!disposalDescription.includes(clean(target.reference).toLowerCase())))
      return {ok:false,reason:"The authorisation workflow must identify this exact target document ID and reference in its Asset / Property description."};
    const [reviewer,approver]=await Promise.all([profileRole(deps,env,clean(workflow.reviewerUid)),profileRole(deps,env,clean(workflow.approverUid))]);
    if(!reviewer.active||!reviewer.roles.some(role=>["dio","directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(role)))
      return {ok:false,reason:"The assigned Director of Internal Oversight is not an active registered reviewer."};
    if(clean(workflow.requestedByUid)===clean(workflow.approverUid)||!approver.active||!approver.roles.some(role=>["executivedirector","executivedirectored","ed"].includes(role))||(clean(workflow.approverAuthorityRole)&&clean(workflow.approverAuthorityRole)!=="Executive Director")||(clean(workflow.approverEdUid)&&clean(workflow.approverEdUid)!==clean(workflow.approverUid)))return {ok:false,reason:"The assigned Executive Director is not the active, non-self approving authority."};
    const authDocumentId=id(workflow.supportingDocumentId||workflow.documentId);
    if(!authDocumentId||authDocumentId===clean(target.documentId))return {ok:false,reason:"The workflow must link a separate DIO-signed authorisation document."};
    const authDocument=await firestoreRecord(deps,env,"documents",authDocumentId);
    if(!authDocument||![clean(identity.uid),clean(workflow.reviewerUid)].includes(clean(authDocument.ownerUid)))return {ok:false,reason:"The separate supporting authorisation document must be owned by the requesting profile or assigned DIO reviewer."};
    const envelopeId=id(authDocument?.signatureEnvelopeId);
    if(!authDocument||!envelopeId||!["COMPLETED","SIGNED","FINAL_ARCHIVE"].includes(clean(authDocument.signatureStatus||authDocument.status).toUpperCase()))return {ok:false,reason:"The DIO-signed authorisation document or its completed signature envelope is missing."};
    const envelope=await firestoreRecord(deps,env,"signatureEnvelopes",envelopeId);
    const signedAt=signedDioEvidence(envelope,clean(workflow.reviewerUid),authDocumentId);
    const approvedAt=dateValue(workflow.approvedAt)||dateValue((workflow.history||[]).findLast?.(event=>event.status==="Approved"&&clean(event.actorUid)===clean(workflow.approverUid))?.at);
    if(!signedAt||!approvedAt||new Date(signedAt)>=approvedAt)return {ok:false,reason:"The authorisation document must be cryptographically completed by the assigned DIO before the ED approval."};
    const approvedEvent=(workflow.history||[]).some(event=>event.status==="Approved"&&clean(event.actorUid)===clean(workflow.approverUid));
    if(!approvedEvent||clean(workflow.decisionRecord?.recordedByUid)!==clean(workflow.approverUid))return {ok:false,reason:"The Executive Director's approval event is not verifiable in the workflow audit history."};
    return {ok:true,workflowId,authDocumentId,signatureEnvelopeId:envelopeId,dioSignedAt:signedAt,edApprovedAt:approvedAt.toISOString()};
  }
  async function validateItem(env,identity,selection,reason,authorizationWorkflowId,claims,now=new Date()){
    const documentId=id(selection?.documentId),fileId=id(selection?.fileId);
    if(!documentId||!fileId)return {ok:false,reason:"A document ID and Drive file ID are required."};
    const document=await deps.getDocument(env,identity,documentId,claims);
    if(!document)return {ok:false,reason:"The document register record was not found."};
    if(clean(document.ownerUid)!==clean(identity.uid))return {ok:false,reason:"Only the authenticated owner may delete documents in their own profile."};
    if(!clean(reason))return {ok:false,reason:"A disposal reason is required."};
    const deleted=Array.isArray(document.storageDeletedFileIds)?document.storageDeletedFileIds:[];
    if(deleted.includes(fileId))return {ok:false,reason:"This Drive file has already been permanently deleted."};
    const item=(await listItems(env,identity,[document])).find(row=>row.fileId===fileId);
    if(!item||!item.verified)return {ok:false,reason:item?.blockReason||"The Drive file could not be verified as the registered IRPA file."};
    const linkedWorkflow=await hasActiveApprovalLink(env,documentId,id(selection.authorizationWorkflowId||authorizationWorkflowId));
    if(linkedWorkflow.blocked)return {ok:false,reason:linkedWorkflow.reason};
    let keep=null;
    if(selection.keepDocumentId){
      const keepDocument=await deps.getDocument(env,identity,id(selection.keepDocumentId),claims);
      if(!keepDocument||clean(keepDocument.ownerUid)!==clean(identity.uid))return {ok:false,reason:"The retained duplicate must also belong to the authenticated owner."};
      const keepItem=(await listItems(env,identity,[keepDocument])).find(row=>row.fileId===id(selection.keepFileId));
      if(!keepItem?.verified)return {ok:false,reason:"The retained duplicate file could not be verified."};
      const [targetHash,keepHash]=await Promise.all([hashDriveFile(env,item),hashDriveFile(env,keepItem)]);
      if(!targetHash||!keepHash||targetHash!==keepHash)return {ok:false,reason:"Blocked: retained copy hashes differ; an identical copy is required."};
       if(clean(selection.keepDocumentId)===documentId&&clean(selection.keepFileId)===fileId)return {ok:false,reason:"The retained file must be a separate, independently verified identical copy."};
      keep={documentId:keepDocument.documentId||keepDocument.id,fileId:keepItem.fileId,sha256:keepHash};
    }
    const protection=classifyStorageDocument(document,{now,hasVerifiedKeepCopy:Boolean(keep)});
    if(!protection.allowed)return {ok:false,reason:protection.reason};
    let authorization=null;
    if(!isTrial(document)){
      const itemWorkflowId=id(selection.authorizationWorkflowId||authorizationWorkflowId);
      if(!itemWorkflowId)return {ok:false,reason:"Non-TRIAL documents require ED authorisation after the DIO has signed the authorisation document."};
      authorization=await getWorkflowAuthorization(env,identity,itemWorkflowId,document);
      if(!authorization.ok)return authorization;
    }
    return {ok:true,document,item,keep,authorization,trial:isTrial(document)};
  }
  async function hashDriveFile(env,item){
    const token=await deps.getDriveAccessToken(env),fetchImpl=deps.fetch||fetch;
    const response=await fetchImpl("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(item.fileId)+"?alt=media&supportsAllDrives=true",{headers:{Authorization:"Bearer "+token}});
    if(!response.ok)return "";
    const buffer=await response.arrayBuffer(),hash=await crypto.subtle.digest("SHA-256",buffer);
    return Array.from(new Uint8Array(hash)).map(value=>value.toString(16).padStart(2,"0")).join("");
  }
  async function inspectSelection(env,identity,claims,body){
    const items=Array.isArray(body?.items)?body.items:[];
    const reason=clean(body?.reason);
    const authorizationWorkflowId=id(body?.authorizationWorkflowId);
    if(!items.length)return {ok:false,status:400,error:"Select at least one document."};
    if(items.length>100)return {ok:false,status:400,error:"A maximum of 100 files can be reviewed in one deletion request."};
    if(!reason||reason.length>1000)return {ok:false,status:400,error:"Enter a disposal reason of 1 to 1000 characters."};
    const keys=items.map(item=>id(item?.documentId)+":"+id(item?.fileId));
    if(keys.some(key=>key===":" )||new Set(keys).size!==keys.length)return {ok:false,status:400,error:"Each selected document and Drive file must be unique and valid."};
    const rows=[];
    for(const selection of items){
      const checked=await validateItem(env,identity,selection,reason,authorizationWorkflowId,claims);
      rows.push({
        documentId:id(selection?.documentId),fileId:id(selection?.fileId),
        allowed:checked.ok===true,reason:checked.ok?"Eligible for permanent Drive deletion.":checked.reason,
        size:bytes(checked.item?.size),fileName:clean(checked.item?.fileName),
        sha256:clean(checked.item?.sha256),isTrial:checked.trial===true,
        authorization:checked.authorization||null,
        keep:checked.keep||null,
        document:checked.ok?checked.document:null
      });
    }
    const allowed=rows.every(row=>row.allowed);
    return {ok:true,items:rows,canDelete:allowed,totalCount:rows.length,totalBytes:rows.filter(row=>row.allowed).reduce((sum,row)=>sum+row.size,0),blockedCount:rows.filter(row=>!row.allowed).length};
  }
  async function recordDeleteFailure(env,claims,row,reason,details={}){
    try{
      await deps.commitDocumentAndAudit(env,claims,row.documentId,{},"STORAGE_DELETE_FAILED",{
        fileId:row.fileId,reason,driveDeleteAttempted:details.driveDeleteAttempted===true,
        driveDeleteStatus:details.driveDeleteStatus??null,driveAbsenceConfirmed:false,
        reconciliationRequired:details.reconciliationRequired===true
      });
      return true;
    }catch{return false;}
  }
  async function permanentlyDeleteDriveFile(env,fileId){
    const token=await deps.getDriveAccessToken(env),fetchImpl=deps.fetch||fetch;
    const url="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true";
    const deleted=await fetchImpl(url,{method:"DELETE",headers:{Authorization:"Bearer "+token}});
    if(!deleted?.ok)return {ok:false,status:Number(deleted?.status)||0,reason:"Google Drive did not confirm permanent deletion (HTTP "+(Number(deleted?.status)||0)+")."};
    const verified=await fetchImpl(url+"\u0026fields=id,trashed",{headers:{Authorization:"Bearer "+token}});
    if(verified?.status===404||verified?.status===410)return {ok:true,status:Number(deleted.status)||204,absent:true};
    let metadata={};
    try{metadata=await verified.json();}catch{}
    if(metadata?.trashed===true)return {ok:false,status:Number(verified?.status)||200,reason:"Google Drive reports the file is only in Trash; permanent deletion was not confirmed."};
    return {ok:false,status:Number(verified?.status)||0,reason:"Google Drive still reports the file exists; metadata was not tombstoned."};
  }
  async function deleteSelection(request,env,identity,claims,body){
    if(body?.confirmation!=="DELETE PERMANENTLY")return json(request,{ok:false,error:"Exact permanent-deletion confirmation is required.",code:"PERMANENT_DELETE_CONFIRMATION_REQUIRED"},400);
    const preview=await inspectSelection(env,identity,claims,body);
    if(!preview.ok)return json(request,{ok:false,error:preview.error},preview.status);
    if(!preview.canDelete)return json(request,{ok:false,error:"No files were deleted. Resolve every blocked item before retrying.",items:preview.items.map(({documentId,fileId,allowed,reason,size})=>({documentId,fileId,allowed,reason,size})),blockedCount:preview.blockedCount},409);
    const results=[];
    for(const row of preview.items){
      const requestDetails={
        fileId:row.fileId,fileName:row.fileName,size:row.size,sha256:row.sha256,
        reason:clean(body.reason),authorizationWorkflowId:id(body.authorizationWorkflowId)||null,
        retainedCopy:row.keep||null,permanentDriveDelete:true
      };
      try{
        await deps.commitDocumentAndAudit(env,claims,row.documentId,{},"STORAGE_DELETE_REQUESTED",requestDetails);
      }catch(error){
        results.push({documentId:row.documentId,fileId:row.fileId,deleted:false,reason:"Deletion was not started because the immutable request audit could not be recorded."});
        break;
      }
      let driveResult;
      try{driveResult=await permanentlyDeleteDriveFile(env,row.fileId);}
      catch(error){driveResult={ok:false,status:0,reason:"Google Drive permanent deletion could not be confirmed: "+clean(error?.message||error)};}
      if(!driveResult.ok){
        const auditRecorded=await recordDeleteFailure(env,claims,row,driveResult.reason,{driveDeleteAttempted:true,driveDeleteStatus:driveResult.status});
        results.push({documentId:row.documentId,fileId:row.fileId,deleted:false,reason:driveResult.reason,failureAuditRecorded:auditRecorded});
        break;
      }
      const current=await deps.getDocument(env,identity,row.documentId,claims);
      if(!current||clean(current.ownerUid)!==clean(identity.uid)){
        const reason="Drive deletion was confirmed, but owner metadata could not be safely reloaded; the request audit remains for reconciliation.";
        const auditRecorded=await recordDeleteFailure(env,claims,row,reason,{driveDeleteAttempted:true,driveDeleteStatus:driveResult.status,reconciliationRequired:true});
        results.push({documentId:row.documentId,fileId:row.fileId,deleted:false,driveDeleted:true,metadataTombstoned:false,reconciliationRequired:true,failureAuditRecorded:auditRecorded,reason});
        break;
      }
      const deletedIds=[...new Set([...(Array.isArray(current.storageDeletedFileIds)?current.storageDeletedFileIds:[]),row.fileId])];
      const deletedAt=new Date().toISOString();
      const patch={
        storageDeletedFileIds:deletedIds,
        storageDeletionStatus:"PERMANENTLY_DELETED",
        storageDeletionConfirmedAt:deletedAt,
        storageDeletionConfirmedByUid:claims.user_id,
        storageDeletionReason:clean(body.reason),
        storageDeletionAuthorizationWorkflowId:id(body.authorizationWorkflowId)||null
      };
      try{
        await deps.commitDocumentAndAudit(env,claims,row.documentId,patch,"STORAGE_PERMANENTLY_DELETED",{
          ...requestDetails,driveDeleteHttpStatus:driveResult.status,driveAbsenceConfirmed:true,deletedAt,
          authorization:row.authorization||null
        });
      }catch(error){
        const reason="Drive permanently deleted the file, but the final metadata/audit commit failed. The request audit remains; reconciliation is required.";
        let reconciliationAuditRecorded=false;
        try{await deps.commitDocumentAndAudit(env,claims,row.documentId,{},"STORAGE_DELETE_RECONCILIATION_REQUIRED",{fileId:row.fileId,driveAbsenceConfirmed:true,driveDeleteHttpStatus:driveResult.status,reason});reconciliationAuditRecorded=true;}catch{}
        results.push({documentId:row.documentId,fileId:row.fileId,deleted:false,driveDeleted:true,metadataTombstoned:false,reconciliationRequired:true,reconciliationAuditRecorded,reason});
        break;
      }
      results.push({documentId:row.documentId,fileId:row.fileId,deleted:true,sizeFreed:row.size,driveDeleteHttpStatus:driveResult.status,driveAbsenceConfirmed:true,metadataTombstoned:true});
    }
    const deleted=results.filter(row=>row.deleted);
    const failed=results.filter(row=>!row.deleted);
    return json(request,{ok:failed.length===0,deletedCount:deleted.length,failedCount:failed.length,totalBytesFreed:deleted.reduce((sum,row)=>sum+bytes(row.sizeFreed),0),results},failed.length?207:200);
  }
  async function list(request,env,identity,claims){
    const documents=await deps.listDocuments(env,identity,claims),items=await listItems(env,identity,documents);
    let quota=null;
    try{const token=await deps.getDriveAccessToken(env),about=await deps.driveFetch(env,token,"/drive/v3/about?fields=storageQuota");const storage=about.storageQuota||{};quota={used:bytes(storage.usage),total:bytes(storage.limit),usedInDrive:bytes(storage.usageInDrive),available:storage.limit!==undefined&&storage.limit!==null&&Number(storage.limit)>0};}catch{quota={used:null,total:null,usedInDrive:null,available:false};}
    return json(request,{ok:true,items,driveQuota:quota,duplicateGroups:findStorageDuplicates(items),summary:{items:items.length,totalBytes:items.reduce((sum,item)=>sum+bytes(item.size),0),verifiedDriveFiles:items.filter(item=>item.verified&&!item.alreadyDeleted).length}});
  }
  return async function route(request,env,context){
    const pathname=context?.pathname||new URL(request.url).pathname;
    const method=context?.method||request.method;
    if(!pathname.startsWith("/api/document-lifecycle/storage/"))return null;
    const identity=context?.identity,claims=context?.claims;
    if(!identity?.uid||!claims?.user_id)return json(request,{ok:false,error:"Authentication is required.",code:"AUTH_REQUIRED"},401);
    if(pathname==="/api/document-lifecycle/storage/status"&&method==="GET")return json(request,{ok:true,enabled:featureEnabled(env)},200);
    if(!featureEnabled(env))return json(request,{ok:false,error:"Documents Portal storage management is disabled.",code:"DOCUMENTS_STORAGE_MANAGER_DISABLED"},404);
    if(pathname==="/api/document-lifecycle/storage/list"&&method==="POST")return list(request,env,identity,claims);
    if(pathname==="/api/document-lifecycle/storage/preview-delete"&&method==="POST"){
      const body=await request.json().catch(()=>({}));
      const preview=await inspectSelection(env,identity,claims,body);
      if(!preview.ok)return json(request,{ok:false,error:preview.error},preview.status);
      return json(request,{ok:true,canDelete:preview.canDelete,items:preview.items.map(({documentId,fileId,allowed,reason,size,fileName,sha256,isTrial,authorization,keep})=>({documentId,fileId,allowed,reason,size,fileName,sha256,isTrial,authorization,keep})),totalCount:preview.totalCount,totalBytes:preview.totalBytes,blockedCount:preview.blockedCount});
    }
    if(pathname==="/api/document-lifecycle/storage/delete"&&method==="POST"){
      const body=await request.json().catch(()=>({}));
      return deleteSelection(request,env,identity,claims,body);
    }
    return json(request,{ok:false,error:"Storage management route not found."},404);
  };
}
