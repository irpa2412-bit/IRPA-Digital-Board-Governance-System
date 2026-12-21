const AUTH_TYPE = "PROFILE_STORAGE_DELETION_AUTHORIZATION";
const TEN_YEARS_MS = 10 * 365.25 * 24 * 60 * 60 * 1000;
const DRIVE_FIELDS = "id,name,mimeType,size,createdTime,modifiedTime,description,trashed,webViewLink";

const clean = value => String(value ?? "").trim();
const normal = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const trialRecord = doc => {
  const origin = clean(doc?.recordOrigin).toUpperCase();
  if (origin === "PRODUCTION" || origin === "REAL" || doc?.isTrial === false || doc?.trialData === false) return false;
  return origin === "TRIAL" || doc?.fixture === true || doc?.isTrial === true || doc?.trialData === true;
};

function descriptionOf(value) {
  if (value && typeof value === "object") return value;
  try { return JSON.parse(String(value || "{}")); } catch { return {}; }
}

function refsOf(doc) {
  return [
    ["fileId","SOURCE_UPLOAD",true,doc.sha256,doc.fileSize,doc.fileName],
    ["workbookFileId","WORKBOOK_UPLOAD",true,doc.workbookSha256,doc.workbookFileSize,doc.workbookFileName],
    ["archiveFileId","ARCHIVE_COPY",false,doc.archiveSha256,doc.archiveFileSize,doc.archiveFileName],
    ["signedArchiveFileId","SIGNED_ARCHIVE",false,doc.signedArchiveSha256,doc.signedArchiveFileSize,doc.signedArchiveFileName],
    ["finalArchiveFileId","FINAL_ARCHIVE",false,doc.finalArchiveSha256,doc.finalArchiveFileSize,doc.finalArchiveFileName],
    ["governanceArchiveFileId","GOVERNANCE_ARCHIVE",false,doc.governanceArchiveSha256,doc.governanceArchiveFileSize,doc.governanceArchiveFileName],
    ["evidenceFileId","EVIDENCE_COPY",false,doc.evidenceSha256,doc.evidenceFileSize,doc.evidenceFileName]
  ].filter(([field]) => clean(doc[field])).map(([field,role,personal,sha,size,name]) => ({
    fileId: clean(doc[field]), fileField: field, copyRole: role, personal,
    sha256: clean(sha), sizeBytes: Number(size) || 0, fileName: clean(name || doc.fileName || doc.title)
  }));
}

function meetingProtected(doc) {
  const type = normal(doc.documentType);
  return Boolean(doc.meetingId || doc.meetingRecordId || doc.meetingDate || doc.meetingMinutesId ||
    type.includes("meeting") || type.includes("minutes") || normal(doc.archiveCategory).includes("meeting"));
}

function financeOrApprovalLinked(doc) {
  const fields = [
    "approvalRequestId","documentGovernanceRequestId","authorisationRequestId","authorizationRequestId",
    "approvalId","approvalReference","financeDocumentId","financeReference","financeTransactionId",
    "transactionId","invoiceId","donorInvoiceId","cashReceiptId","paymentVoucherId","purchaseOrderId",
    "procurementRequestId","goodsReceivedNoteId","supplierInvoiceId","voucherId","grantReference",
    "donorReference","financialRecordId"
  ];
  const approvalStatus = normal(doc.approvalStatus);
  return fields.some(field => clean(doc[field])) ||
    ["approved","pending","assigned","completed"].includes(approvalStatus) ||
    normal(doc.archiveCategory).includes("finance") ||
    ["finance","invoice","paymentvoucher","cashreceipt","purchaseorder"].some(token => normal(doc.documentType).includes(token));
}

function governanceRecord(doc) {
  const type = normal(doc.documentType);
  return doc.governanceRecord === true || normal(doc.archiveCategory).includes("governance") ||
    ["board","resolution","minutes","policy","constitution","bylaw","charter","strategicplan","annualreport"].some(token => type.includes(token));
}

function retentionTimestamp(doc) {
  for (const value of [doc.documentDate,doc.meetingDate,doc.issueDate,doc.issuedAt,doc.createdAt,doc.uploadedAt,doc.date,doc.createdOn]) {
    if (!value) continue;
    const parsed = Date.parse(value?.toDate ? value.toDate().toISOString() : value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function staticBlockReason(doc, item, duplicateHashCount, now = Date.now()) {
  if (!item.personal) return "Institutional archive copy; not an owner-uploaded personal file.";
  if (clean(doc.uploadedByUid) !== clean(doc.ownerUid)) return "Uploaded by another profile; owner-only deletion is not permitted.";
  if (doc.signatureEnvelopeId || clean(doc.signatureStatus) === "COMPLETED" ||
      ["SIGNED","PENDING_SIGNATURE","FINAL_ARCHIVE"].includes(clean(doc.status))) {
    return "Signing or completed-signature record; manage its personal copy in the Signature Portal.";
  }
  const isTrial = trialRecord(doc);
  if (!isTrial && meetingProtected(doc)) return "Real meeting records are protected.";
  if (financeOrApprovalLinked(doc)) return "Linked to an approval, finance, procurement or donor record.";
  if (!isTrial) {
    const date = retentionTimestamp(doc);
    if (!date) return "Document date missing; the ten-year retention period cannot be verified.";
    if (now - date < TEN_YEARS_MS) return "Within the ten-year retention period.";
  }
  if (governanceRecord(doc) && duplicateHashCount < 2) return "Only verified copy of a governance record.";
  return "";
}

async function ownerDocuments(deps, env, ownerUid) {
  const token = await deps.getFirestoreAdminAccessToken(env);
  const project = deps.getFirebaseProjectId(env);
  const fetchImpl = deps.fetch || fetch;
  const response = await fetchImpl(
    "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(project) + "/databases/(default)/documents:runQuery",
    { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "documents" }] } }) }
  );
  if (!response.ok) throw new Error("Unable to read the profile document register.");
  const rows = await response.json();
  return (Array.isArray(rows) ? rows : []).filter(row => row.document).map(row => {
    const data = deps.firestoreDocumentToPlain(row.document) || {};
    const id = String(row.document.name || "").split("/").pop();
    return { ...data, documentId: clean(data.documentId || id), id };
  }).filter(doc => clean(doc.ownerUid) === ownerUid);
}

async function driveMeta(deps, env, token, fileId) {
  return deps.driveFetch(env, token,
    "/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=" + encodeURIComponent(DRIVE_FIELDS) + "&supportsAllDrives=true",
    { method: "GET" });
}

async function quotaOf(deps, env, token) {
  const data = await deps.driveFetch(env, token, "/drive/v3/about?fields=storageQuota", { method: "GET" });
  const quota = data?.storageQuota || {};
  return {
    usedBytes: Number(quota.usage || quota.usageInDrive || 0) || 0,
    usedInDriveBytes: Number(quota.usageInDrive || 0) || 0,
    totalBytes: Number(quota.limit || 0) || 0,
    trashBytes: Number(quota.usageInDriveTrash || 0) || 0
  };
}

async function sha256DriveFile(deps, token, fileId, helpers) {
  const response = await (deps.fetch || fetch)(
    "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media",
    { headers: { Authorization: "Bearer " + token } }
  );
  if (!response.ok) throw new Error("Unable to verify the duplicate file SHA-256.");
  return helpers.sha256(new Uint8Array(await response.arrayBuffer()));
}

async function activeAuthorityRole(deps,env,uid,expectedRole) {
  if(!uid)return false;
  const token=await deps.getFirestoreAdminAccessToken(env);
  const records=await Promise.all([
    deps.getFirestoreDocument(env,"employees/"+uid,token),
    deps.getFirestoreDocument(env,"members/"+uid,token),
    deps.getFirestoreDocument(env,"administrativeProfiles/"+uid,token)
  ]);
  const profiles=records.map(record=>deps.firestoreDocumentToPlain(record)).filter(Boolean);
  const active=profiles.some(profile=>[profile.status,profile.employmentStatus,profile.registrationStatus]
    .some(value=>["active","activated","registered"].includes(clean(value).toLowerCase())));
  const roles=profiles.flatMap(profile=>[
    profile.role,profile.authorityRole,profile.institutionalDesignation,profile.position,profile.directorate,
    ...(Array.isArray(profile.roles)?profile.roles:[]),...(Array.isArray(profile.assignedRoles)?profile.assignedRoles:[])
  ]).filter(Boolean).map(normal);
  return active&&roles.some(role=>expectedRole==="DIO"
    ?role==="dio"||role==="directorofinternaloversight"||role.includes("directorofinternaloversight")
    :role==="executivedirector");
}
async function isActiveDio(deps,env,uid){return activeAuthorityRole(deps,env,uid,"DIO");}
async function isActiveEd(deps,env,uid){return activeAuthorityRole(deps,env,uid,"ED");}

async function authorizationFor(deps, env, ownerUid, document, fileId, authorizationDocumentId, helpers, driveToken) {
  const authId = clean(authorizationDocumentId || document.storageDeletionAuthorizationDocumentId);
  const requestId = clean(document.storageDeletionRequestId);
  if (!authId || !requestId) return { ok: false, reason: "ED approval and a DIO-signed authorization document are required." };
  const authDoc = await helpers.getPlainDocument(deps,env,{user_id:ownerUid},authId);
  if (!authDoc || clean(authDoc.documentType)!==AUTH_TYPE || clean(authDoc.ownerUid)!==ownerUid || clean(authDoc.uploadedByUid)!==ownerUid || clean(authDoc.storageDeletionOwnerUid)!==ownerUid ||
      clean(authDoc.storageDeletionRequestId)!==requestId ||
      clean(authDoc.storageDeletionTargetDocumentId)!==clean(document.documentId) ||
      clean(authDoc.storageDeletionTargetFileId)!==fileId ||
      clean(authDoc.status)!=="SIGNED" || clean(authDoc.signatureAssurance)!=="CRYPTOGRAPHICALLY_VERIFIED" ||
      !clean(authDoc.signatureEnvelopeId) || !clean(authDoc.signedByUid)) {
    return { ok: false, reason: "The linked authorization document is not cryptographically signed for this exact file." };
  }
  const approval = await helpers.createCloudflareGovernanceStore(env).get("documentGovernanceRequests",requestId);
  if (!approval || approval.type!==AUTH_TYPE || approval.status!=="APPROVED" ||
      clean(approval.requesterUid)!==ownerUid || clean(approval.assigneeRole)!=="Executive Director" ||
      clean(approval.decisionByUid)!==clean(approval.assigneeUid) ||
      clean(approval.details?.documentId)!==clean(document.documentId) ||
      clean(approval.details?.fileId)!==fileId ||
      clean(approval.details?.reason)!==clean(authDoc.storageDeletionReason) ||
      !Array.isArray(approval.audit) || !approval.audit.some(event=>event.action==="APPROVED"&&clean(event.actorUid)===clean(approval.assigneeUid)) ||
      !await isActiveEd(deps,env,approval.assigneeUid)) {
    return { ok: false, reason: "The matching ED approval request is missing or does not cover this exact file and reason." };
  }
  const currentFile=await driveMeta(deps,env,driveToken,fileId).catch(()=>null);
  if(!currentFile)return {ok:false,reason:"The approved Drive file is no longer available."};
  const currentHash=await sha256DriveFile(deps,driveToken,fileId,helpers).catch(()=> "");
  if(!currentHash||currentHash!==clean(authDoc.storageDeletionTargetSha256)||
      Number(currentFile.size||0)!==Number(authDoc.storageDeletionTargetSizeBytes||0)||
      (clean(approval.details?.sha256)&&clean(approval.details.sha256)!==currentHash)||
      (Number(approval.details?.sizeBytes||0)&&Number(approval.details.sizeBytes)!==Number(currentFile.size||0))||
      (clean(approval.details?.recordOrigin)&&clean(approval.details.recordOrigin).toUpperCase()!==clean(document.recordOrigin||"PRODUCTION").toUpperCase()))
    return {ok:false,reason:"The Drive file's size or SHA-256 no longer matches the ED-approved and DIO-signed authorization."};
  const adminToken = await deps.getFirestoreAdminAccessToken(env);
  const firebaseEnvelopeRaw = await deps.getFirestoreDocument(env,"signatureEnvelopes/"+authDoc.signatureEnvelopeId,adminToken);
  const firebaseEnvelope = deps.firestoreDocumentToPlain(firebaseEnvelopeRaw);
  const gatewayEnvelopeId = clean(firebaseEnvelope?.gatewayEnvelopeId);
  if (!gatewayEnvelopeId || typeof deps.verifyCanonicalSignatureEnvelope!=="function") {
    return { ok: false, reason: "Canonical DIO signature verification is unavailable." };
  }
  const verification = await deps.verifyCanonicalSignatureEnvelope(env,gatewayEnvelopeId);
  const canonical = verification?.envelope;
  if (!verification?.ok || clean(canonical?.externalReference)!==clean(authDoc.signatureEnvelopeId) ||
      clean(canonical?.documentId)!==clean(authDoc.documentId) || clean(canonical?.status)!=="Completed" ||
      clean(verification.lastSignedByUid)!==clean(authDoc.signedByUid) ||
      !Array.isArray(canonical.signers) || canonical.signers.length!==1 ||
      !canonical.signers.some(s=>clean(s.uid)===clean(authDoc.signedByUid)&&clean(s.status)==="Signed") ||
      !await isActiveDio(deps,env,authDoc.signedByUid)) {
    return { ok: false, reason: "The authorization document is not signed solely by an active Director of Internal Oversight." };
  }
  return { ok: true, requestId, authorizationDocumentId: authId, authorizationDocument: authDoc, targetSha256: currentHash, targetSizeBytes: Number(currentFile.size||0) };
}

async function buildItems(deps, env, identity, helpers, driveToken) {
  const documents = await ownerDocuments(deps,env,clean(identity.uid));
  const items = [];
  for (const doc of documents) {
    if (clean(doc.documentType)===AUTH_TYPE) continue;
    for (const ref of refsOf(doc)) {
      let meta = null, missing = false;
      const emergencyReference = ref.fileId.startsWith("firestore-emergency://");
      if(!emergencyReference){try { meta = await driveMeta(deps,env,driveToken,ref.fileId); } catch { missing = true; }}
      const description = descriptionOf(meta?.description);
      items.push({
        storageProvider: emergencyReference ? "FIRESTORE_EMERGENCY" : "GOOGLE_DRIVE",
        documentId: clean(doc.documentId), reference: clean(doc.reference), title: clean(doc.title||doc.fileName||doc.reference),
        documentType: clean(doc.documentType), archiveCategory: clean(doc.archiveCategory),
        status: clean(doc.status||doc.issuanceStatus), recordOrigin: clean(doc.recordOrigin||"PRODUCTION").toUpperCase(),
        ownerUid: clean(doc.ownerUid), uploadedByUid: clean(doc.uploadedByUid),
        fileId: ref.fileId, fileField: ref.fileField, copyRole: ref.copyRole, personal: ref.personal,
        fileName: clean(meta?.name||ref.fileName||doc.fileName), mimeType: clean(meta?.mimeType||doc.contentType),
        sizeBytes: Number(meta?.size||ref.sizeBytes||0)||0, createdAt: meta?.createdTime||doc.createdAt||doc.issuedAt||null,
        modifiedAt: meta?.modifiedTime||null, trashed: meta?.trashed===true,
        sha256: clean(ref.sha256||description.sha256), ownerVerified: !missing&&clean(description.ownerUid)===clean(identity.uid)&&clean(description.documentId)===clean(doc.documentId),
        missing, storageDeletionAuthorizationDocumentId: clean(doc.storageDeletionAuthorizationDocumentId),
        storageDeletionRequestId: clean(doc.storageDeletionRequestId), storageDeletionReason: clean(doc.storageDeletionReason),
        _document: doc
      });
    }
  }
  const references = new Map();
  for (const item of items) references.set(item.fileId,(references.get(item.fileId)||0)+1);
  for (const item of items) item.crossReferenceCount = references.get(item.fileId)||1;
  const bySize = new Map();
  for (const item of items) if (item.sizeBytes) {
    const group=bySize.get(item.sizeBytes)||[];group.push(item);bySize.set(item.sizeBytes,group);
  }
  for (const group of bySize.values()) if(group.length>1) {
    for(const item of group) if(!item.sha256&&!item.missing) {
      try{item.sha256=await sha256DriveFile(deps,driveToken,item.fileId,helpers);}catch{item.sha256="";}
    }
  }
  const byHash = new Map();
  for(const item of items) if(item.sha256) {
    const group=byHash.get(item.sha256)||[];group.push(item);byHash.set(item.sha256,group);
  }
  for(const [hash,group] of byHash) if(group.length>1) {
    for(const item of group){item.duplicateGroup="sha256:"+hash;item.duplicateKind="SHA256";item.duplicateCount=group.length;}
  }
  for(const [size,group] of bySize) if(group.length>1) {
    for(const item of group) if(!item.duplicateGroup){item.sizeMatchGroup="size:"+size;item.duplicateKind="SIZE_CANDIDATE";item.duplicateCount=group.length;}
  }
  for(const item of items) {
    const doc=item._document;
    item.blockedReason=item.missing?"Drive file is missing; reconcile its metadata before deletion.":
      item.crossReferenceCount>1?"This Drive file is referenced by multiple document records.":
      !item.ownerVerified?"Google Drive metadata does not verify this profile's ownership.":
      staticBlockReason(doc,item,byHash.get(item.sha256)?.length||0);
    item.isTrial=trialRecord(doc);
    item.requiresAuthorization=!item.blockedReason&&!item.isTrial;
    if(item.storageDeletionRequestId){
      const requestRecord=await helpers.createCloudflareGovernanceStore(env).get("documentGovernanceRequests",item.storageDeletionRequestId).catch(()=>null);
      item.storageDeletionRequestStatus=clean(requestRecord?.status)||"REQUEST_NOT_FOUND";
    }
    item.canDeleteDirectly=!item.blockedReason&&item.isTrial;
    item.canDelete=item.canDeleteDirectly;
    item.authorizationReady=false;
    if(!item.blockedReason&&!item.isTrial&&item.storageDeletionAuthorizationDocumentId){
      const authorization=await authorizationFor(deps,env,clean(identity.uid),doc,item.fileId,item.storageDeletionAuthorizationDocumentId,helpers,driveToken).catch(()=>({ok:false}));
      item.authorizationReady=authorization.ok===true;
      item.authorizationStatus=item.authorizationReady?"DIO SIGNED":"AWAITING VALID AUTHORIZATION";
      item.canDelete=item.authorizationReady;
    }
    if(item.duplicateKind==="SIZE_CANDIDATE")item.duplicateNotice="Same size candidate; SHA-256 is required before treating it as a duplicate.";
    delete item._document;
  }
  return {items,documents};
}

async function permanentlyDeleteDriveFile(deps,token,fileId) {
  const fetchImpl=deps.fetch||fetch;
  const url="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true&fields=id,trashed";
  const deleted=await fetchImpl(url,{method:"DELETE",headers:{Authorization:"Bearer "+token}});
  if(!deleted.ok&&deleted.status!==404)throw new Error("Google Drive files.delete failed ("+deleted.status+").");
  const verify=await fetchImpl(url,{method:"GET",headers:{Authorization:"Bearer "+token}});
  if(verify.status===404)return true;
  if(verify.ok){
    const file=await verify.json().catch(()=>({}));
    if(file.trashed===true)throw new Error("Drive file remains in Trash; permanent deletion is not verified.");
    throw new Error("Drive file still exists after files.delete.");
  }
  throw new Error("Unable to verify permanent Drive deletion.");
}

export async function handleProfileStorageRequest({request,env,claims,identity,deps,helpers}) {
  const path=new URL(request.url).pathname;
  const method=String(request.method||"GET").toUpperCase();
  if(!path.startsWith("/api/document-lifecycle/storage/"))return null;
  if(env.PROFILE_STORAGE_MANAGEMENT_ENABLED!=="true")
    return deps.json({ok:false,code:"PROFILE_STORAGE_MANAGEMENT_DISABLED",error:"Profile storage management is disabled by default."},404,deps.corsHeaders(request));
  if(!identity?.uid||!claims?.user_id||clean(identity.uid)!==clean(claims.user_id))
    return deps.json({ok:false,code:"PROFILE_STORAGE_OWNER_REQUIRED",error:"An authenticated active profile is required."},403,deps.corsHeaders(request));
  const driveToken=await deps.getDriveAccessToken(env);
  if(path==="/api/document-lifecycle/storage/overview"&&method==="POST"){
    const [{items},quota]=await Promise.all([buildItems(deps,env,identity,helpers,driveToken),quotaOf(deps,env,driveToken)]);
    return deps.json({ok:true,items,quota,featureEnabled:true},200,deps.corsHeaders(request));
  }
  if(path==="/api/document-lifecycle/storage/link-request"&&method==="POST"){
    const data=await request.json();
    const requestId=clean(data.requestId),documentId=clean(data.documentId),fileId=clean(data.fileId),reason=clean(data.reason);
    if(!requestId||!documentId||!fileId||!reason)return deps.json({ok:false,error:"Request, document, file and reason are required."},400,deps.corsHeaders(request));
    const approval=await helpers.createCloudflareGovernanceStore(env).get("documentGovernanceRequests",requestId);
    if(!approval||approval.type!==AUTH_TYPE||!["REQUESTED","ASSIGNED","APPROVED"].includes(approval.status)||
      clean(approval.requesterUid)!==clean(identity.uid)||clean(approval.details?.documentId)!==documentId||
      clean(approval.details?.fileId)!==fileId||clean(approval.details?.reason)!==reason)
      return deps.json({ok:false,error:"The storage authorisation request does not match this profile document and file."},403,deps.corsHeaders(request));
    const target=await helpers.getPlainDocument(deps,env,claims,documentId);
    if(!target||clean(target.ownerUid)!==clean(identity.uid)||clean(target.uploadedByUid)!==clean(identity.uid)||
      ![clean(target.fileId),clean(target.workbookFileId)].includes(fileId))
      return deps.json({ok:false,error:"Only the registered owner may link a deletion request to their own upload."},403,deps.corsHeaders(request));
    await helpers.commitDocumentAndAudit(deps,env,claims,documentId,{
      storageDeletionRequestId:requestId,storageDeletionReason:reason,
      storageDeletionAuthorizationStatus:approval.status==="APPROVED"?"ED_APPROVED":"PENDING_ED_APPROVAL",
      updatedAt:new Date().toISOString()
    },"PROFILE_STORAGE_AUTHORIZATION_REQUESTED",{requestId,fileId,reason,requestStatus:approval.status});
    return deps.json({ok:true,requestId,status:approval.status},200,deps.corsHeaders(request));
  }
  if(path==="/api/document-lifecycle/storage/authorization-upload"&&method==="POST"){
    const data=await request.json();
    const requestId=clean(data.requestId),documentId=clean(data.documentId),fileId=clean(data.fileId),reason=clean(data.reason);
    const fileName=clean(data.fileName||"DIO-Storage-Deletion-Authorization.pdf"),contentType=clean(data.contentType||"application/pdf");
    if(!requestId||!documentId||!fileId||!reason)return deps.json({ok:false,error:"Request, document, file and reason are required."},400,deps.corsHeaders(request));
    if(contentType!=="application/pdf")return deps.json({ok:false,error:"The DIO authorization document must be a PDF."},400,deps.corsHeaders(request));
    const bytes=helpers.bytesFromBase64(data.base64);
    if(!bytes.length||bytes.length>helpers.MAX_BYTES)return deps.json({ok:false,error:"The authorization PDF must be non-empty and no larger than 10 MB."},400,deps.corsHeaders(request));
    if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")return deps.json({ok:false,error:"The authorization file is not a valid PDF."},400,deps.corsHeaders(request));
    const store=helpers.createCloudflareGovernanceStore(env);
    const approval=await store.get("documentGovernanceRequests",requestId);
    if(!approval||approval.type!==AUTH_TYPE||approval.status!=="APPROVED"||
      clean(approval.requesterUid)!==clean(identity.uid)||
      clean(approval.assigneeRole)!=="Executive Director"||
      clean(approval.decisionByUid)!==clean(approval.assigneeUid)||
      clean(approval.details?.documentId)!==documentId||clean(approval.details?.fileId)!==fileId||
      clean(approval.details?.reason)!==reason)
      return deps.json({ok:false,error:"A matching ED-approved request is required for this exact document, file and reason."},403,deps.corsHeaders(request));
    const target=await helpers.getPlainDocument(deps,env,claims,documentId);
    if(!target||clean(target.ownerUid)!==clean(approval.requesterUid)||clean(target.uploadedByUid)!==clean(approval.requesterUid)||
      ![clean(target.fileId),clean(target.workbookFileId)].includes(fileId)||
      clean(target.storageDeletionRequestId)!==requestId||clean(target.storageDeletionReason)!==reason||
      clean(target.storageDeletionAuthorizationDocumentId))
      return deps.json({ok:false,error:"The target file is not an owner-uploaded file linked to this exact approved request, or an authorization document is already attached."},403,deps.corsHeaders(request));
    const targetMeta=await driveMeta(deps,env,driveToken,fileId).catch(()=>null);
    const description=descriptionOf(targetMeta?.description);
    if(!targetMeta||clean(description.ownerUid)!==clean(target.ownerUid)||clean(description.documentId)!==clean(target.documentId))
      return deps.json({ok:false,error:"The target Drive file metadata does not verify the approved owner and document."},409,deps.corsHeaders(request));
    const overview=await buildItems(deps,env,{uid:target.ownerUid},helpers,driveToken);
    const targetItem=overview.items.find(item=>item.documentId===documentId&&item.fileId===fileId);
    if(!targetItem||targetItem.blockedReason||targetItem.isTrial)
      return deps.json({ok:false,error:targetItem?.blockedReason||"TRIAL records do not require ED authorization."},409,deps.corsHeaders(request));
    if(Number(approval.details?.sizeBytes||0)&&Number(approval.details.sizeBytes)!==targetItem.sizeBytes)
      return deps.json({ok:false,error:"The Drive file size changed after the ED approval request."},409,deps.corsHeaders(request));
    const targetHash=await sha256DriveFile(deps,driveToken,fileId,helpers).catch(()=> "");
    if(!targetHash||(clean(approval.details?.sha256)&&clean(approval.details.sha256)!==targetHash))
      return deps.json({ok:false,error:"The Drive file SHA-256 does not match the ED-approved request."},409,deps.corsHeaders(request));
    const authorizationDocumentId="LIFE-STORAGE-AUTH-"+crypto.randomUUID().replace(/-/g,"").slice(0,20);
    const reference="IRPA-STORAGE-AUTH-"+new Date().getUTCFullYear()+"-"+authorizationDocumentId.slice(-8).toUpperCase();
    const hash=await helpers.sha256(bytes);
    const archive=await helpers.ensureLifecycleArchive(deps,env,driveToken,identity,{category:"Administrative Documents",classification:"Confidential",stage:"WORKING",documentId:authorizationDocumentId,title:"Personal Storage Deletion Authorization",reference});
    const uploaded=await helpers.uploadToDrive(deps,env,driveToken,{
      folderId:archive.folderId,fileName,contentType,bytes,
      description:{irpaGovernance:true,irpaDocumentLifecycle:true,documentId:authorizationDocumentId,reference,documentType:AUTH_TYPE,stage:"WORKING",
        ownerUid:target.ownerUid,uploadedByUid:identity.uid,storageDeletionOwnerUid:target.ownerUid,storageDeletionRequestId:requestId,
        storageDeletionTargetDocumentId:documentId,storageDeletionTargetFileId:fileId,storageDeletionReason:reason,
        sha256:hash,classification:"Confidential",archiveCategory:"Administrative Documents"}
    });
    const now=new Date().toISOString();
    const record={
      documentId:authorizationDocumentId,reference,title:"Personal Storage Deletion Authorization",documentType:AUTH_TYPE,
      ownerUid:target.ownerUid,uploadedByUid:identity.uid,storageDeletionOwnerUid:target.ownerUid,ownerType:target.ownerType||"employee",
      fileId:uploaded.id,fileName,fileSize:bytes.length,contentType,sha256:hash,archiveFolderId:archive.folderId,
      archivePath:archive.archivePath,archiveFileWebViewLink:uploaded.webViewLink||null,webViewLink:uploaded.webViewLink||null,
      fileUrl:"drive://"+uploaded.id,archiveCategory:"Administrative Documents",classification:"Confidential",
      accessPolicy:"CONTROLLED",authorizedUids:[target.ownerUid],authorizedRoles:["Director of Internal Oversight"],
      status:"WORKING",issuanceStatus:"ISSUED",signatureStatus:"PENDING",signatureAssurance:null,
      recordOrigin:"PRODUCTION",createdAt:now,uploadedAt:now,storageDeletionRequestId:requestId,
      storageDeletionTargetDocumentId:documentId,storageDeletionTargetFileId:fileId,storageDeletionTargetSha256:targetHash,storageDeletionTargetSizeBytes:targetItem.sizeBytes,storageDeletionReason:reason
    };
    await helpers.commitDocumentAndAudit(deps,env,claims,authorizationDocumentId,record,"PROFILE_STORAGE_AUTHORIZATION_UPLOADED",
      {requestId,targetDocumentId:documentId,targetFileId:fileId,authorizationDocumentId,sizeBytes:bytes.length,sha256:hash},{createOnly:true});
    await helpers.commitDocumentAndAudit(deps,env,claims,documentId,{
      storageDeletionRequestId:requestId,storageDeletionAuthorizationDocumentId:authorizationDocumentId,
      storageDeletionReason:reason,storageDeletionAuthorizationStatus:"AWAITING_DIO_SIGNATURE",
      storageDeletionTargetSha256:targetHash,storageDeletionTargetSizeBytes:targetItem.sizeBytes,updatedAt:now
    },"PROFILE_STORAGE_AUTHORIZATION_LINKED",{requestId,authorizationDocumentId,fileId});
    return deps.json({ok:true,authorizationDocumentId,reference,fileId:uploaded.id,targetSha256:targetHash,status:"AWAITING_DIO_SIGNATURE"},201,deps.corsHeaders(request));
  }
  if(path==="/api/document-lifecycle/storage/delete"&&method==="POST"){
    const data=await request.json(),reason=clean(data.reason),selected=Array.isArray(data.items)?data.items:[];
    if(!reason||!selected.length||selected.length>20)return deps.json({ok:false,error:"A deletion reason and one to twenty files are required."},400,deps.corsHeaders(request));
    const {items,documents}=await buildItems(deps,env,identity,helpers,driveToken);
    const itemByFile=new Map(items.map(item=>[item.fileId,item]));
    const docById=new Map(documents.map(doc=>[clean(doc.documentId),doc]));
    const selectedFiles=new Set(selected.map(item=>clean(item.fileId)));
    const blocked=[],validated=[];
    for(const selection of selected){
      const documentId=clean(selection.documentId),fileId=clean(selection.fileId);
      const item=itemByFile.get(fileId),doc=docById.get(documentId);
      if(!item||!doc||item.documentId!==documentId||clean(doc.ownerUid)!==clean(identity.uid)||
        clean(doc.uploadedByUid)!==clean(identity.uid)||!item.personal||!item.ownerVerified||item.missing||item.crossReferenceCount>1){
        blocked.push({documentId,fileId,reason:"This is not a uniquely referenced, owner-verified personal upload."});continue;
      }
      if(item.blockedReason){blocked.push({documentId,fileId,reason:item.blockedReason});continue;}
      let keep=null;
      if(item.duplicateKind==="SHA256"||governanceRecord(doc)){
        const keepFileId=clean(selection.keepFileId);
        if(!keepFileId||selectedFiles.has(keepFileId)){blocked.push({documentId,fileId,reason:"Keep one verified copy; the retained duplicate cannot also be selected."});continue;}
        keep=itemByFile.get(keepFileId);
        if(!keep||keep.fileId===fileId||keep.missing||!keep.ownerVerified||keep.sizeBytes!==item.sizeBytes){blocked.push({documentId,fileId,reason:"The retained copy must be another profile file of the same size."});continue;}
        let a=item.sha256,b=keep.sha256;
        try{if(!a)a=await sha256DriveFile(deps,driveToken,fileId,helpers);if(!b)b=await sha256DriveFile(deps,driveToken,keepFileId,helpers);}catch{blocked.push({documentId,fileId,reason:"Duplicate SHA-256 verification failed."});continue;}
        if(!a||a!==b){blocked.push({documentId,fileId,reason:"The selected file and retained file are not exact SHA-256 duplicates."});continue;}
      }
      let authorization=null;
      if(!item.isTrial){
        authorization=await authorizationFor(deps,env,identity.uid,doc,fileId,selection.authorizationDocumentId,helpers,driveToken);
        if(!authorization.ok){blocked.push({documentId,fileId,reason:authorization.reason});continue;}
      }
      validated.push({item,doc,authorization});
    }
    if(blocked.length)return deps.json({ok:false,code:"PROFILE_STORAGE_DELETE_BLOCKED",error:"One or more files are blocked; no files were deleted.",blocked},409,deps.corsHeaders(request));
    const results=[];
    for(const entry of validated){
      const {item,authorization}=entry,now=new Date().toISOString();
      const auditDetails={documentId:item.documentId,fileId:item.fileId,fileName:item.fileName,sizeBytes:item.sizeBytes,
        sha256:authorization?.targetSha256||item.sha256||null,reason,recordOrigin:item.recordOrigin,copyRole:item.copyRole,
        authorizationRequestId:authorization?.requestId||null,authorizationDocumentId:authorization?.authorizationDocumentId||null,
        permanentDriveDelete:true};
      await helpers.commitDocumentAndAudit(deps,env,claims,item.documentId,{
        storageDeletionStatus:"DELETE_REQUESTED",storageDeletionRequestedAt:now,storageDeletionRequestedByUid:identity.uid,
        storageDeletionReason:reason
      },"PROFILE_STORAGE_DELETE_REQUESTED",auditDetails);
      try{await permanentlyDeleteDriveFile(deps,driveToken,item.fileId);}
      catch(error){
        await helpers.commitDocumentAndAudit(deps,env,claims,item.documentId,{
          storageDeletionStatus:"DELETE_FAILED",storageDeletionFailedAt:new Date().toISOString(),
          storageDeletionFailureReason:clean(error?.message||error).slice(0,500)
        },"PROFILE_STORAGE_DELETE_FAILED",{...auditDetails,failureReason:clean(error?.message||error).slice(0,500)});
        results.push({documentId:item.documentId,fileId:item.fileId,deleted:false,error:clean(error?.message||error)});
        continue;
      }
      const patch={storageDeletionStatus:"DELETED",storageDeletedAt:new Date().toISOString(),storageDeletedByUid:identity.uid,
        storageDeletedFileId:item.fileId,storageDeletedFileName:item.fileName,storageDeletedFileSizeBytes:item.sizeBytes,
        storageDeletedSha256:item.sha256||null,storageDeletionReason:reason,storageDeleteMethod:"DRIVE_FILES_DELETE",
        storageDeleteVerifiedNotInTrash:true,updatedAt:new Date().toISOString()};
      if(item.fileField==="fileId"){patch.fileId=null;patch.fileUrl=null;}
      if(item.fileField==="workbookFileId")patch.workbookFileId=null;
      await helpers.commitDocumentAndAudit(deps,env,claims,item.documentId,patch,"PROFILE_STORAGE_FILE_DELETED",
        {...auditDetails,deletedAt:patch.storageDeletedAt,verifiedNotInTrash:true});
      results.push({documentId:item.documentId,fileId:item.fileId,deleted:true,sizeBytes:item.sizeBytes,verifiedNotInTrash:true});
    }
    const [refreshed,quota]=await Promise.all([buildItems(deps,env,identity,helpers,driveToken),quotaOf(deps,env,driveToken)]);
    return deps.json({ok:true,complete:results.every(result=>result.deleted),results,quota,remainingItems:refreshed.items},
      results.every(result=>result.deleted)?200:207,deps.corsHeaders(request));
  }
  return deps.json({ok:false,error:"Unknown profile storage operation."},404,deps.corsHeaders(request));
}
