import { canUpload, canRead, canTransition, resolveIdentity, buildDocumentRecord, DOCUMENT_FORMAT_REQUIREMENTS } from "./documentPolicy.mjs";
import { IRPA_DOCUMENT_TYPES, amountInWords, IRPA_REGISTRATION_NUMBER, IRPA_OTHER_INCOME_CATEGORIES, IRPA_CASH_RECEIPT_ISSUER_ROLES, IRPA_CASH_RECEIPT_RECONCILER_ROLES, documentAuthorityAllows, documentIssueAllowed, documentDirectIssueAllowed, documentReadRolesForType, purchaseOrderReleaseAllowed } from "../../src/documents/irpaDocumentTypes.mjs";
import { createCloudflareGovernanceStore } from "./cloudflareGovernanceStore.mjs";
import { assertDocumentIssueAllowed, markDocumentRequestIssued, markDocumentRequestPdfArchived, markDocumentRequestLifecycleProgress, markDocumentRequestFinalArchived, documentGovernanceRequiredForIssue } from "./documentGovernance.mjs";
import { canInitiate } from "./employeeRegisterApproverResolver.mjs";
import { createDocumentsStorageManagerRouter } from "./documentsStorageManager.mjs";

const MAX_BYTES = 10 * 1024 * 1024;
const CLASSIFICATIONS = new Set(["Public","Internal","Confidential","Restricted"]);
const ARCHIVE_CATEGORIES = new Set(["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Administrator Documents","Research Documents","Policies and Strategic Plans"]);
const STAGES = {
  WORKING: "01-Working Documents",
  PENDING_SIGNATURE: "02-Pending Signature",
  SIGNED: "03-Signed Documents",
  POST_SIGNATURE: "04-Post-Signature Working",
  FINAL_ARCHIVE: "05-Final Archive"
};

const clean = value => String(value ?? "").trim();
const cleanName = value => clean(value).replace(/[\\/:*?"<>|]/g,"-").slice(0,160) || "Document";
const cleanId = value => clean(value).replace(/[^a-zA-Z0-9_-]/g,"");
const nowIso = () => new Date().toISOString();

function fsValue(value) {
  if (value === null || value === undefined) return {nullValue:null};
  if (typeof value === "boolean") return {booleanValue:value};
  if (typeof value === "number" && Number.isInteger(value)) return {integerValue:String(value)};
  if (typeof value === "number") return {doubleValue:value};
  if (Array.isArray(value)) return {arrayValue:{values:value.map(fsValue)}};
  if (typeof value === "object") return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,fsValue(v)]))}};
  return {stringValue:String(value)};
}

function firestoreFields(data) {
  return Object.fromEntries(Object.entries(data).filter(([,v])=>v!==undefined).map(([k,v])=>[k,fsValue(v)]));
}

async function requireFirestoreAdminToken(deps, env) {
  if (typeof deps.getFirestoreAdminAccessToken !== "function") {
    throw new Error("Missing required dependency: getFirestoreAdminAccessToken; refusing caller-token Firestore access.");
  }
  const token = await deps.getFirestoreAdminAccessToken(env);
  if (!token) throw new Error("Missing required credential: Firestore admin access token; refusing caller-token Firestore access.");
  return token;
}

async function putDocument(deps, env, claims, documentId, data) {
  const token = await requireFirestoreAdminToken(deps, env);
  return deps.updateFirestoreDocument(env, "documents/"+cleanId(documentId), token, firestoreFields(data), Object.keys(data));
}

async function getPlainDocument(deps, env, claims, documentId) {
  const token = await requireFirestoreAdminToken(deps, env);
  const raw = await deps.getFirestoreDocument(env, "documents/"+cleanId(documentId), token);
  return raw ? deps.firestoreDocumentToPlain(raw) : null;
}

async function getIdentity(deps, env, claims) {
  if (typeof deps.resolveActivatedIdentity !== "function") {
    throw new Error("Shared activated identity resolver is not configured.");
  }
  const resolved = await deps.resolveActivatedIdentity({
    env,
    claims,
    getFirestoreAdminAccessToken: deps.getFirestoreAdminAccessToken,
    getFirestoreDocument: deps.getFirestoreDocument,
    getInstitutionalProfileForUser: deps.getInstitutionalProfileForUser,
    getFirestoreDocumentsByEmail: deps.getFirestoreDocumentsByEmail
  });
  if (!resolved.activated) {
    const error = new Error("An active IRPA identity profile is required.");
    error.status = 403;
    error.code = "NOT_ACTIVATED";
    throw error;
  }
  return resolveIdentity({
    uid: resolved.uid,
    email: claims.email,
    admin: deps.firestoreDocumentToPlain(resolved.adminRecord),
    member: deps.firestoreDocumentToPlain(resolved.memberRecord),
    employee: deps.firestoreDocumentToPlain(resolved.employeeRecord),
    signatureProfile: deps.firestoreDocumentToPlain(resolved.personalProfile)
  });
}

async function listVisibleDocuments(deps, env, claims, identity) {
  const token = await deps.getFirestoreAdminAccessToken(env);
  const response = await fetch("https://firestore.googleapis.com/v1/projects/"+deps.getFirebaseProjectId(env)+"/databases/(default)/documents:runQuery",{
    method:"POST",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({structuredQuery:{from:[{collectionId:"documents"}]}})
  });
  if(!response.ok) throw new Error("Unable to retrieve the controlled-document register.");
  const rows=await response.json();
  return rows.filter(row=>row.document).map(row=>{
    const raw=row.document;
    const documentId=String(raw.name||"").split("/").pop();
    const data=deps.firestoreDocumentToPlain(raw)||{};
    return {...data,id:documentId,documentId:data.documentId||documentId};
  }).filter(doc=>canRead(identity,doc).allowed && !(clean(doc.ownerUid)===clean(identity.uid)&&doc.ownerProfileHiddenAt));
}

function archiveFolderPath(category,classification,stage,documentId) {
  return ["IRPA Governance System","Document Lifecycle",stage,category,classification,"IRPA-DOC-"+documentId].join("/");
}

async function ensureLifecycleArchive(deps,env,accessToken,{category,classification,stage,documentId,title,reference}) {
  const root=await deps.findOrCreateFolder(env,accessToken,"Document Lifecycle",null,{irpaDocumentLifecycle:true,purpose:"Controlled Document Lifecycle"});
  const stageId=await deps.findOrCreateFolder(env,accessToken,STAGES[stage]||STAGES.WORKING,root,{irpaDocumentLifecycle:true,stage});
  const categoryId=await deps.findOrCreateFolder(env,accessToken,category,stageId,{irpaDocumentLifecycle:true,archiveCategory:category});
  const classificationId=await deps.findOrCreateFolder(env,accessToken,classification,categoryId,{irpaDocumentLifecycle:true,classification});
  const folderId=await deps.findOrCreateFolder(env,accessToken,"IRPA-DOC-"+documentId,classificationId,{
    irpaDocumentLifecycle:true,documentId,documentTitle:title,documentReference:reference,stage,archiveCategory:category,classification
  });
  return {folderId,archivePath:archiveFolderPath(category,classification,STAGES[stage]||STAGES.WORKING,documentId),stageId,categoryId,classificationId};
}

export function buildMultipartBody({boundary,folderId,fileName,contentType,bytes,description}) {
  const encoder=new TextEncoder();
  const head=encoder.encode("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify({name:fileName,parents:[folderId],mimeType:contentType,description:JSON.stringify(description)})+"\r\n--"+boundary+"\r\nContent-Type: "+contentType+"\r\n\r\n");
  const tail=encoder.encode("\r\n--"+boundary+"--");
  const body=new Uint8Array(head.length+bytes.length+tail.length);
  body.set(head);
  body.set(bytes,head.length);
  body.set(tail,head.length+bytes.length);
  return {body,contentType:"multipart/related; boundary="+boundary};
}

async function uploadToDrive(deps,env,accessToken,{folderId,fileName,contentType,bytes,description}) {
  const boundary="irpa-document-"+crypto.randomUUID();
  const multipart=buildMultipartBody({boundary,folderId,fileName,contentType,bytes,description});
  const fetchImpl=deps.fetch||fetch;
  const response=await fetchImpl("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,createdTime,parents",{
    method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":multipart.contentType},body:multipart.body
  });
  const result=await response.json();
  if(!response.ok)throw new Error(result.error?.message||"Google Drive document upload failed.");
  if(!result.id)throw new Error("Google Drive upload did not return a file ID.");
  return result;
}

async function deleteDriveFile(deps,env,accessToken,fileId) {
  if(!fileId)return;
  await deps.driveFetch(env,accessToken,"/drive/v3/files/"+encodeURIComponent(fileId),{method:"DELETE"});
}

function bytesFromBase64(base64) {
  const normalized=clean(base64);
  if(!normalized)return new Uint8Array();
  return Uint8Array.from(atob(normalized),c=>c.charCodeAt(0));
}

async function sha256(bytes) {
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash)).map(b=>b.toString(16).padStart(2,"0")).join("");
}

export async function issueSignedStaffApplicationDocument(deps,env,{requestRecord,envelope,completion,bytes,myDocumentsEntry}={}) {
  if(env?.DOCUMENT_ISSUANCE_MODULE_ENABLED!=="true")throw Object.assign(new Error("The IRPA document issuance module is disabled."),{status:503,code:"DOCUMENT_ISSUANCE_MODULE_DISABLED"});
  const ownerUid=clean(requestRecord?.requesterUid),ownerEmail=clean(requestRecord?.requesterEmail).toLowerCase();
  const requestId=clean(requestRecord?.id);
  if(!ownerUid||!ownerEmail||!requestId||!envelope?.id||!completion?.finalHash||!completion?.primaryStorageId)
    throw Object.assign(new Error("Staff application issuance context is incomplete."),{status:409,code:"STAFF_APPLICATION_ISSUANCE_CONTEXT_INVALID"});
  if(!(bytes instanceof Uint8Array)||bytes.length<8||bytes.length>MAX_BYTES||new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")
    throw Object.assign(new Error("The completed staff application PDF is invalid or exceeds the document limit."),{status:422,code:"STAFF_APPLICATION_PDF_INVALID"});
  const hash=await sha256(bytes);
  if(hash!==completion.finalHash)throw Object.assign(new Error("The completed staff application PDF hash does not match the Gateway completion record."),{status:409,code:"STAFF_APPLICATION_HASH_MISMATCH"});
  if(!myDocumentsEntry?.id||!myDocumentsEntry?.path)throw Object.assign(new Error("The requester My Documents copy must be confirmed before document issuance."),{status:409,code:"STAFF_MY_DOCUMENTS_COPY_REQUIRED"});
  if(typeof deps.getFirestoreAdminAccessToken!=="function"||typeof deps.issueIrpaDocument!=="function"||typeof deps.getDriveAccessToken!=="function"||typeof deps.findOrCreateFolder!=="function"||typeof deps.driveFetch!=="function"||typeof deps.commitDocumentAndAudit!=="function")
    throw Object.assign(new Error("The staff application document lifecycle adapter is incomplete."),{status:503,code:"STAFF_APPLICATION_ISSUER_UNAVAILABLE"});

  const token=await deps.getFirestoreAdminAccessToken(env);
  const existingRows=await deps.getFirestoreDocumentsByField?.(env,"documents","staffFormRequestId",requestId,token,5).catch(()=>[])||[];
  let existing=(existingRows||[]).map(deps.firestoreDocumentToPlain).find(item=>item?.staffFormRequestId===requestId)||null;
  if(existing?.issuanceStatus==="ISSUED"&&existing.fileId&&existing.sha256===hash&&existing.archiveFolderId){
    return {...existing,documentId:existing.documentId||existing.id,issuanceStatus:"ISSUED",archiveFolderId:existing.archiveFolderId};
  }

  let issued=existing;
  if(!issued){
    const year=new Date(completion.completedAt||Date.now()).getUTCFullYear();
    const finalAuthoriser=(requestRecord.routeSnapshot?.stages||[]).filter(stage=>stage.mandatory!==false).at(-1)||{};
    const fields={
      date:String(completion.completedAt||new Date().toISOString()).slice(0,10),
      title:"IRPA Staff Application — "+clean(requestRecord.formType),
      formType:clean(requestRecord.formType),
      staffFormRequestId:requestId,
      requesterUid:ownerUid,
      requesterName:clean(requestRecord.requesterName),
      employeeNumber:clean(requestRecord.employeeNumber)||null,
      applicationPayload:requestRecord.payload||{},
      authorisingOffice:clean(requestRecord.authorisingOffice),
      authorisingOfficerUid:clean(finalAuthoriser.assigneeUid||requestRecord.authorisingOfficerUid),
      authorisingOfficerName:clean(finalAuthoriser.assigneeName||requestRecord.authorisingOfficerName),
      authorisationStatus:"APPROVED",
      approvalStatus:"APPROVED",
      approvedAt:completion.completedAt,
      signatureEnvelopeId:envelope.id,
      signatureHash:hash,
      signatureCompletedAt:completion.completedAt,
      signatureSignerCount:Array.isArray(envelope.signers)?envelope.signers.length:0,
      signatureEvidenceIds:completion.cryptographicEvidenceIds||[],
      myDocumentsEntryId:myDocumentsEntry.id,
      myDocumentsPath:myDocumentsEntry.path,
      classification:"Confidential",
      archiveCategory:"Administrative Documents"
    };
    issued=await deps.issueIrpaDocument(env,{
      type:"STAFF_APPLICATION",year,fields,ownerUid,ownerEmail,department:"Administration",
      portal:"EMPLOYEES",registrationNumber:IRPA_REGISTRATION_NUMBER
    });
  }

  const documentId=clean(issued.documentId||issued.id);
  if(!documentId||!clean(issued.reference))throw Object.assign(new Error("Atomic staff application issuance did not return a document reference."),{status:503,code:"STAFF_APPLICATION_REGISTER_FAILED"});
  const accessToken=await deps.getDriveAccessToken(env);
  const category="Administrative Documents",classification="Confidential";
  const signedArchive=await ensureLifecycleArchive(deps,env,accessToken,{
    category,classification,stage:"SIGNED",documentId,title:"IRPA Staff Application — "+clean(requestRecord.formType),reference:issued.reference
  });
  const uploaded=await uploadToDrive(deps,env,accessToken,{
    folderId:signedArchive.folderId,fileName:clean(issued.reference)+".pdf",contentType:"application/pdf",bytes,
    description:{irpaGovernance:true,irpaDocumentLifecycle:true,irpaIssuedDocument:true,staffApplication:true,staffFormRequestId:requestId,signatureEnvelopeId:envelope.id,documentId,reference:issued.reference,documentType:"STAFF_APPLICATION",stage:"SIGNED",ownerUid,classification,archiveCategory:category,sha256:hash}
  });
  let finalArchiveFileId="";
  let finalArchive;
  try{
    finalArchive=await ensureLifecycleArchive(deps,env,accessToken,{
      category,classification,stage:"FINAL_ARCHIVE",documentId,title:"IRPA Staff Application — "+clean(requestRecord.formType),reference:issued.reference
    });
    finalArchiveFileId=await copyToStage(deps,env,accessToken,uploaded.id,finalArchive.folderId,clean(issued.reference)+".pdf");
    if(!finalArchiveFileId)throw new Error("The completed staff application could not be copied into the Document Lifecycle Final Archive.");
    const finalAuthoriser=(requestRecord.routeSnapshot?.stages||[]).filter(stage=>stage.mandatory!==false).at(-1)||{};
    const archivedAt=nowIso();
    const patch={
      fileId:finalArchiveFileId,fileName:clean(issued.reference)+".pdf",contentType:"application/pdf",fileSize:bytes.length,
      sha256:hash,signedArchiveFileId:uploaded.id,signedArchiveFolderId:signedArchive.folderId,
      signedArchivePath:signedArchive.archivePath,finalArchiveFileId,finalArchiveFolderId:finalArchive.folderId,
      finalArchiveFileWebViewLink:"https://drive.google.com/file/d/"+encodeURIComponent(finalArchiveFileId)+"/view",
      archiveFolderId:finalArchive.folderId,archivePath:finalArchive.archivePath,
      archiveFileWebViewLink:"https://drive.google.com/file/d/"+encodeURIComponent(finalArchiveFileId)+"/view",
      webViewLink:"https://drive.google.com/file/d/"+encodeURIComponent(finalArchiveFileId)+"/view",
      fileUrl:"drive://"+finalArchiveFileId,status:"FINAL_ARCHIVE",finalArchiveStatus:"ARCHIVED",
      finalArchivedAt:archivedAt,finalArchivedByUid:clean(finalAuthoriser.assigneeUid||requestRecord.authorisingOfficerUid),
      issuanceStatus:"ISSUED",pdfAttachedAt:archivedAt,signatureEnvelopeId:envelope.id,
      signatureHash:hash,staffFormRequestId:requestId,myDocumentsEntryId:myDocumentsEntry.id,
      myDocumentsPath:myDocumentsEntry.path,authorisationStatus:"APPROVED",approvalStatus:"APPROVED",
      approvedAt:completion.completedAt,updatedAt:archivedAt
    };
    await commitDocumentAndAudit(deps,env,{user_id:ownerUid,email:ownerEmail},documentId,patch,"FINAL_ARCHIVED",{
      reference:issued.reference,documentType:"STAFF_APPLICATION",staffFormRequestId:requestId,
      signatureEnvelopeId:envelope.id,sha256:hash,myDocumentsEntryId:myDocumentsEntry.id,
      signedArchiveFileId:uploaded.id,finalArchiveFileId,finalArchiveFolderId:finalArchive.folderId
    });
    return {...issued,...patch,documentId,archiveFolderId:finalArchive.folderId,issuanceStatus:"ISSUED",registerRecordId:documentId};
  }catch(error){
    try{if(finalArchiveFileId)await deleteDriveFile(deps,env,accessToken,finalArchiveFileId);}catch{}
    try{await deleteDriveFile(deps,env,accessToken,uploaded.id);}catch{}
    throw error;
  }
}

function fileIdFromUrl(value) {
  const v=clean(value);
  if(v.startsWith("drive://"))return cleanId(v.slice(8));
  const m=v.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
  return m?.[1]||"";
}

async function copyToStage(deps,env,accessToken,fileId,folderId,fileName) {
  if(!fileId)return "";
  const copied=await deps.driveFetch(env,accessToken,"/drive/v3/files/"+encodeURIComponent(fileId)+"/copy?supportsAllDrives=true",{
    method:"POST",body:JSON.stringify({name:cleanName(fileName),parents:[folderId]})
  });
  return copied.id||"";
}

async function commitDocumentAndAudit(deps,env,claims,documentId,patch,event,details={},options={}) {
  const auditRecord={
    action:"DOCUMENT_LIFECYCLE_"+event,
    collection:"documents",
    recordId:documentId,
    details,
    actorUid:claims.user_id,
    actorEmail:claims.email||null,
    createdAt:nowIso()
  };
  if(typeof deps.commitDocumentAndAudit!=="function")throw new Error("Atomic document and audit commit is not configured.");
  const adminToken = await requireFirestoreAdminToken(deps, env);
  return deps.commitDocumentAndAudit(env,cleanId(documentId),adminToken,firestoreFields(patch),Object.keys(patch),firestoreFields(auditRecord),{createOnly:Boolean(options.createOnly)});
}

async function syncDocumentGovernanceArchive(deps,env,claims,identity,document,stage) {
  const requestId=cleanId(document?.authorisationRequestId);
  if(!requestId)return null;
  const store=createCloudflareGovernanceStore(env);
  const record=await store.get("documentGovernanceRequests",requestId);
  if(!record)throw Object.assign(new Error("The document archive is saved, but its owner authorization tracking record could not be found."),{status:409,code:"DOCUMENT_REQUEST_TRACKING_NOT_FOUND"});
  const ownerUid=clean(record.ownerUid||record.requesterUid);
  if(!ownerUid||ownerUid!==clean(document.ownerUid)||clean(record.documentId)!==clean(document.documentId))
    throw Object.assign(new Error("The document and owner authorization tracking record do not match."),{status:403,code:"DOCUMENT_REQUEST_OWNER_MISMATCH"});
  const actor={uid:clean(claims.user_id),authorityRole:clean(identity?.authorityRole||identity?.roles?.[0]||identity?.role||identity?.actorType)};
  let prepared=record;
  if(stage==="FINAL_ARCHIVED"&&record.status==="ISSUED"&&record.archiveStatus!=="PDF_ARCHIVED"&&record.archiveStatus!=="FINAL_ARCHIVED"){
    prepared=markDocumentRequestPdfArchived(record,{actor,document});
  }
  const next=stage==="FINAL_ARCHIVED"
    ?markDocumentRequestFinalArchived(prepared,{actor,document})
    :stage==="PDF_ARCHIVED"
      ?markDocumentRequestPdfArchived(prepared,{actor,document})
      :markDocumentRequestLifecycleProgress(prepared,{actor,document});
  if(next!==record){
    const {id,_v,...patch}=next;
    await store.update("documentGovernanceRequests",id,patch,{ifVersion:Number(record._v||1)});
  }
  const collection=record.testRunId?"documentGovernanceCanaryAudit":"documentGovernanceAudit";
  const auditEvents=Array.isArray(next.audit)?next.audit:[];
  for(const item of auditEvents){
    try{await store.create(collection,item.id,{...item,recordOrigin:record.testRunId?"TRIAL":"PRODUCTION",testRunId:record.testRunId||null});}
    catch(error){const existing=await store.get(collection,item.id);if(!existing)throw error;}
  }
  return next;
}

async function listIssuedRegisterRecords(deps,env) {
  const token=await deps.getFirestoreAdminAccessToken(env);
  const project=deps.getFirebaseProjectId(env);
  const fetchImpl=deps.fetch||fetch;
  const response=await fetchImpl("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents:runQuery",{
    method:"POST",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({structuredQuery:{from:[{collectionId:"documents"}]}})
  });
  if(!response.ok)throw new Error("Unable to retrieve the issued-document register.");
  const rows=await response.json();
  return rows.filter(row=>row.document).map(row=>deps.firestoreDocumentToPlain(row.document)||{})
    .filter(doc=>IRPA_DOCUMENT_TYPES[clean(doc.documentType)])
    .map(doc=>({
      documentId:clean(doc.documentId),
      reference:clean(doc.reference||doc.documentId),
      documentType:clean(doc.documentType),
      fileId:clean(doc.fileId||doc.primaryStorageId||doc.storageId),
      fileName:clean(doc.fileName||doc.title),
      contentType:clean(doc.contentType)||"application/pdf",
      issuedByUid:clean(doc.ownerUid||doc.issuerUid),
      issuedAt:clean(doc.issuedAt||doc.createdAt),
      amount:Number.isFinite(Number(doc.amount))?Number(doc.amount):null,
      currency:clean(doc.currency)||null,
      status:clean(doc.status)==="VOID"||clean(doc.issuanceStatus)==="VOID"?"VOID":clean(doc.issuanceStatus||doc.status),
      approvalStatus:clean(doc.approvalStatus)||"PENDING",
      payer:clean(doc.payer),incomeCategory:clean(doc.incomeCategory),sourceReference:clean(doc.sourceReference),
      issuerUid:clean(doc.issuerUid),issuerAuthorityRole:clean(doc.issuerAuthorityRole),
      officialStampApplied:doc.officialStampApplied===true,reconciliationStatus:clean(doc.reconciliationStatus),
      evidenceReference:clean(doc.evidenceReference),evidenceDocumentId:clean(doc.evidenceDocumentId),
      evidenceFileId:clean(doc.evidenceFileId),evidenceFileName:clean(doc.evidenceFileName)
    }))
    .sort((a,b)=>String(b.issuedAt).localeCompare(String(a.issuedAt))||a.reference.localeCompare(b.reference));
}

export function createDocumentLifecycleRouter(deps) {
  const storageManagerRoute=createDocumentsStorageManagerRouter({
    getDocument:(env,identity,documentId,claims)=>getPlainDocument(deps,env,claims,documentId),
    listDocuments:(env,identity,claims)=>listVisibleDocuments(deps,env,claims,identity),
    commitDocumentAndAudit:(env,claims,documentId,patch,event,details)=>commitDocumentAndAudit(deps,env,claims,documentId,patch,event,details),
    getDriveAccessToken:deps.getDriveAccessToken,
    driveFetch:deps.driveFetch,
    fetch:deps.fetch,
    getFirestoreAdminAccessToken:deps.getFirestoreAdminAccessToken,
    getFirestoreDocument:deps.getFirestoreDocument,
    getFirestoreDocumentsByField:deps.getFirestoreDocumentsByField,
    firestoreDocumentToPlain:deps.firestoreDocumentToPlain,
    recordLifecycleFailure:deps.recordLifecycleFailure,
    json:deps.json,
    corsHeaders:deps.corsHeaders
  });
  return async function routeDocumentLifecycle(request,env) {
    const url=new URL(request.url);
    const pathname=url.pathname.replace(/\/+$/,"")||"/";
    const method=request.method;
    if((pathname==="/api/document-lifecycle/verify"||pathname.startsWith("/v/"))&&method==="GET"){
      const token=pathname.startsWith("/v/")?pathname.slice(3):(url.searchParams.get("token")||"");
      if(typeof deps.verifyIrpaDocument!=="function")return deps.json({ok:false,error:"Public document verification is not configured."},503,deps.corsHeaders(request));
      const result=await deps.verifyIrpaDocument(env,token);
      const report=result||{valid:false,organizationName:"Improvement of Rangeland in Pastoral Areas (IRPA)",authenticityStatus:"INVALID",status:"NOT FOUND"};
      if(pathname.startsWith("/v/")&&typeof deps.renderIrpaVerificationPdf==="function"){
        const pdf=await deps.renderIrpaVerificationPdf(report);
        return new Response(pdf,{status:200,headers:{...deps.corsHeaders(request),"Content-Type":"application/pdf","Content-Disposition":"inline; filename=\"IRPA-QR-Verification.pdf\"","Cache-Control":"no-store"}});
      }
      return deps.json({ok:true,...report},200,deps.corsHeaders(request));
    }
    if(["/api/document-lifecycle/issue","/api/document-lifecycle/attach-issued-pdf","/api/document-lifecycle/approve-issued","/api/document-lifecycle/void-issued","/api/document-lifecycle/issued-register"].includes(pathname)&&env?.DOCUMENT_ISSUANCE_MODULE_ENABLED!=="true"){
      return deps.json({ok:false,error:"The IRPA document issuance module is disabled.",code:"DOCUMENT_ISSUANCE_MODULE_DISABLED"},404,deps.corsHeaders(request));
    }
    const claims=await deps.authenticateFirebaseRequest(request,env);
    const identity=await getIdentity(deps,env,claims);
    const storageResponse=await storageManagerRoute(request,env,{pathname,method,claims,identity});
    if(storageResponse)return storageResponse;
    const profileLabel=identity.authorityRole||identity.roles?.[0]||identity.actorType||"Active IRPA identity";
    let lastVerifiedAuthority=null;
    const requireDocumentAuthority=async(expectedRole,action,type)=>{
      if(typeof deps.verifyDocumentAuthority!=="function")return deps.json({ok:false,error:"Document authority verification is not configured.",code:"DOCUMENT_AUTHORITY_UNAVAILABLE"},503,deps.corsHeaders(request));
      try{
        const verified=await deps.verifyDocumentAuthority({request,env,claims,identity,expectedRole});
        lastVerifiedAuthority=verified;
        const actor={activeAuthority:String(verified?.authorityRole||"").toUpperCase().replace(/[^A-Z0-9]+/g,"_"),active:verified?.verified===true,identity,session:{authorityRole:verified?.authorityRole||""}};
        if(!documentAuthorityAllows(actor,action,type))throw Object.assign(new Error("The active access authority does not permit this document action."),{status:403,code:"DOCUMENT_AUTHORITY_FORBIDDEN"});
        return null;
      }catch(error){
        return deps.json({ok:false,error:error?.message||"Document authority verification failed.",code:error?.code||"DOCUMENT_AUTHORITY_FORBIDDEN"},Number(error?.status)||403,deps.corsHeaders(request));
      }
    };


    if(pathname==="/api/document-lifecycle/issue"&&method==="POST"){
      const data=await request.json();
      const type=clean(data.documentType),spec=IRPA_DOCUMENT_TYPES[type];
      if(!spec)return deps.json({ok:false,error:"Unsupported IRPA document type."},400,deps.corsHeaders(request));
      const authoritySession=typeof deps.getDocumentAuthoritySession==="function"
        ?await deps.getDocumentAuthoritySession({request,env,identity}):null;
      const destinationPortal=spec.destinationPortal||spec.portal;const portal=destinationPortal==="Documents Portal"?"DOCUMENTS":destinationPortal==="Procurement Portal"?"PROCUREMENT":"FINANCE";
      const legacyAuthority=type==="PURCHASE_ORDER"?purchaseOrderReleaseAllowed(identity,authoritySession):documentIssueAllowed(identity,authoritySession,type)&&(spec.initiationMode!=="PROCUREMENT_PORTAL_ONLY"||documentDirectIssueAllowed(identity,authoritySession,type));
      const initiatorAuthority=legacyAuthority?{allowed:false}:await canInitiate({portal,docType:type,employeeId:identity.uid,deps:{getFirestoreAdminAccessToken:deps.getFirestoreAdminAccessToken,getFirestoreDocumentsByField:deps.getFirestoreDocumentsByField,firestoreDocumentToPlain:deps.firestoreDocumentToPlain},env});
      let governanceRequest=null;
      const suppliedRequestId=clean(data.requestId);
      if(suppliedRequestId){
        const governanceStore=createCloudflareGovernanceStore(env);
        governanceRequest=await governanceStore.get("documentGovernanceRequests",suppliedRequestId);
        if(!governanceRequest||governanceRequest.requesterUid!==identity.uid||governanceRequest.type!==type)
          return deps.json({ok:false,error:"DOCUMENT_REQUEST_OWNERSHIP_REQUIRED: the approved request must belong to the active requester and match the selected document type.",code:"DOCUMENT_REQUEST_OWNERSHIP_REQUIRED"},403,deps.corsHeaders(request));
        try{assertDocumentIssueAllowed(type,governanceRequest);}
        catch(error){const code=error.code||"DOCUMENT_REQUEST_APPROVAL_REQUIRED";return deps.json({ok:false,error:code+": "+profileLabel+" profile "+identity.uid+": "+error.message,code},Number(error.status)||409,deps.corsHeaders(request));}
      }
      const approvedRequestAuthority=Boolean(governanceRequest&&String(governanceRequest.status||"").toUpperCase()==="APPROVED");
      if(!legacyAuthority&&!initiatorAuthority.allowed&&!approvedRequestAuthority){
        return deps.json({ok:false,error:"DOCUMENT_ISSUE_FORBIDDEN: "+profileLabel+" profile "+identity.uid+" has no selected access authority, active issue authority, ED-issued Initiator grant, or matching approved request for "+type+".",code:"DOCUMENT_ISSUE_FORBIDDEN"},403,deps.corsHeaders(request));
      }
      if(type==="DOCUMENT_REGISTER"||spec.registration===false)return deps.json({ok:false,error:"The Document Register is a read-only register, not an issuable document type.",code:"DOCUMENT_REGISTER_NOT_ISSUABLE"},400,deps.corsHeaders(request));
      if(type==="CASH_RECEIPT"&&governanceRequest)return deps.json({ok:false,error:"CASH_RECEIPT_DIRECTORATE_REQUIRED: Cash Receipts cannot be issued through a request authorisation handoff.",code:"CASH_RECEIPT_DIRECTORATE_REQUIRED"},403,deps.corsHeaders(request));
      if(type==="CASH_RECEIPT"&&initiatorAuthority.allowed)return deps.json({ok:false,error:"CASH_RECEIPT_DIRECTORATE_REQUIRED: Cash Receipts are direct-issue documents reserved to the Executive Director, Director of Finance and Administration, and Director of Internal Oversight; an Initiator grant cannot issue them.",code:"CASH_RECEIPT_DIRECTORATE_REQUIRED"},403,deps.corsHeaders(request));
      if(documentGovernanceRequiredForIssue(env,type,initiatorAuthority)&&!governanceRequest)
        return deps.json({ok:false,error:"DOCUMENT_REQUEST_APPROVAL_REQUIRED: "+profileLabel+" profile "+identity.uid+" must have an approved Tier 1 or Tier 2 request before issue.",code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"},409,deps.corsHeaders(request));

      const input=data.fields&&typeof data.fields==="object"&&!Array.isArray(data.fields)?data.fields:{};
      const fixtureDocumentId=clean(data.canaryDocumentId);
      if(data.canaryDocumentId!==undefined&&(
        !(type==="PURCHASE_ORDER"
          ?purchaseOrderReleaseAllowed(identity,authoritySession)
          :documentDirectIssueAllowed(identity,authoritySession,type))||
        !/^DOC-[A-Za-z0-9_-]*CANARY-[A-Za-z0-9_-]+$/.test(fixtureDocumentId)
      ))return deps.json({ok:false,error:"Only an authority permitted to issue this document type may issue DOC-*-CANARY-* records."},403,deps.corsHeaders(request));
      const fields={};
      for(const key of spec.fields){
        const value=input[key];
        if(value===undefined||value===null||String(value).trim()==="")return deps.json({ok:false,error:"Required field missing: "+key},400,deps.corsHeaders(request));
        fields[key]=typeof value==="string"?value.trim():value;
      }
      if(governanceRequest){
        for(const key of spec.fields){
          const approvedValue=governanceRequest.details?.[key];
          const submittedValue=fields[key];
          const normalise=value=>Array.isArray(value)?value.map(item=>String(item).trim()).join("\\n"):String(value??"").trim();
          if(normalise(approvedValue)!==normalise(submittedValue))return deps.json({ok:false,error:"DOCUMENT_REQUEST_DETAILS_MISMATCH: "+profileLabel+" profile "+identity.uid+" submitted fields differ from the approved request. Create a new request for changed details.",code:"DOCUMENT_REQUEST_DETAILS_MISMATCH"},409,deps.corsHeaders(request));
        }
      }
      if(initiatorAuthority.allowed){fields.initiatorUid=identity.uid;fields.initiatorGrantId=initiatorAuthority.grantId||null;fields.initiatorRuleVersion=initiatorAuthority.ruleVersion;fields.initiatorDocType=type;fields.initiatorPortal=portal;fields.initiatorAuthorizedAt=nowIso();}
      if(type==="CASH_RECEIPT"&&!initiatorAuthority.allowed){
        const authorityRole=clean(authoritySession?.authorityRole);
        const authorityDenied=await requireDocumentAuthority(authorityRole,"ISSUE",type);
        if(authorityDenied)return authorityDenied;
        if(!lastVerifiedAuthority?.verified)return deps.json({ok:false,error:"CASH_RECEIPT_DIRECTOR_SIGNATURE_REQUIRED: "+profileLabel+" profile "+identity.uid+" must provide a verified director authority signature.",code:"CASH_RECEIPT_DIRECTOR_SIGNATURE_REQUIRED"},403,deps.corsHeaders(request));
        fields.issuerUid=identity.uid;
        fields.issuerAuthorityRole=authorityRole;
        fields.issuerSignatureVerified=true;
        fields.issuerSignatureVerifiedAt=nowIso();
        fields.issuerSignatureVerificationMethod=String(lastVerifiedAuthority?.verificationMethod||"Gateway authenticated Member/Employee register match");
        fields.issuerAuthoritySourceCollection=String(lastVerifiedAuthority?.authoritySourceCollection||"");
        fields.issuerAuthoritySourceRecordId=String(lastVerifiedAuthority?.authoritySourceRecordId||"");
        fields.reconciliationStatus="PENDING";
        fields.reconciliationRequired=true;
      }
      for(const key of ["date","closingDate","retirementDate","periodStart","periodEnd","requiredByDate","paymentDueDate","fundingAgreementDate"]){
        if(fields[key]!==undefined){
          const value=clean(fields[key]);
          const parsed=new Date(value+"T00:00:00.000Z");
          if(value.length!==10||Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==value)return deps.json({ok:false,error:"Invalid date value for "+key+"."},400,deps.corsHeaders(request));
          fields[key]=value;
        }
      }
      if(fields.periodStart&&fields.periodEnd&&fields.periodEnd<fields.periodStart)return deps.json({ok:false,error:"The reporting period end date cannot precede its start date."},400,deps.corsHeaders(request));
      const classification=fields.classification===undefined?(spec.issueScope==="ALL_IRPA_USERS"?"Internal":"Confidential"):clean(fields.classification);
      if(!CLASSIFICATIONS.has(classification))return deps.json({ok:false,error:"Invalid document classification."},400,deps.corsHeaders(request));
      const linkedSources={
        REQUEST_FOR_QUOTATION:[{field:"procurementRequestReference",type:"PROCUREMENT_REQUEST"}],
        PURCHASE_ORDER:[{field:"requestForQuotationReference",type:"REQUEST_FOR_QUOTATION"}],
        GOODS_SERVICES_RECEIVED_NOTE:[{field:"purchaseOrderReference",type:"PURCHASE_ORDER"}],
        DELIVERY_NOTE:[{field:"purchaseOrderReference",type:"PURCHASE_ORDER"}],
        PAYMENT_VOUCHER:[{field:"goodsReceivedNoteReference",type:"GOODS_SERVICES_RECEIVED_NOTE"}],
        CASH_RECEIPT:[]
      }[type]||[];
      if(linkedSources.length&&typeof deps.findIrpaDocumentByReference!=="function")return deps.json({ok:false,error:"Linked document verification is not configured."},503,deps.corsHeaders(request));
      for(const linkedSource of linkedSources){
        const source=await deps.findIrpaDocumentByReference(env,fields[linkedSource.field]);
        if(!source)return deps.json({ok:false,error:"The linked source document reference was not found: "+linkedSource.field+"."},404,deps.corsHeaders(request));
        if(clean(source.documentType)!==linkedSource.type)return deps.json({ok:false,error:"The linked source reference is not the required preceding document type: "+linkedSource.field+"."},409,deps.corsHeaders(request));
        if(!canRead(identity,source).allowed)return deps.json({ok:false,error:"Access to the linked source document is required."},403,deps.corsHeaders(request));
        const sourceReady=source.issuanceStatus?clean(source.issuanceStatus)==="ISSUED":["ISSUED","WORKING","PENDING_SIGNATURE","SIGNED","POST_SIGNATURE","FINAL_ARCHIVE"].includes(clean(source.status));
        if(!sourceReady)return deps.json({ok:false,error:"The linked source document is not in an eligible workflow state."},409,deps.corsHeaders(request));
        fields.linkedSourceDocumentIds??=[];
        fields.linkedSourceDocumentIds.push(source.documentId);
        fields.linkedSourceDocumentTypes??=[];
        fields.linkedSourceDocumentTypes.push(source.documentType);
        fields.linkedSourceDocumentReferences??=[];
        fields.linkedSourceDocumentReferences.push(source.reference);
        // Preserve the legacy singular fields for existing single-link consumers.
        if(!fields.linkedSourceDocumentId){
          fields.linkedSourceDocumentId=source.documentId;
          fields.linkedSourceDocumentType=source.documentType;
          fields.linkedSourceDocumentReference=source.reference;
        }
      }
      for(const moneyKey of ["amount","estimatedAmount","taxAmount"]){
        if(fields[moneyKey]!==undefined){
          const numeric=Number(fields[moneyKey]);
          if(!Number.isFinite(numeric)||numeric<0||numeric>999999999999.99)return deps.json({ok:false,error:"Amount must be a valid non-negative monetary value: "+moneyKey+"."},400,deps.corsHeaders(request));
          fields[moneyKey]=numeric;
        }
      }
      const amount=fields.amount===undefined?(fields.estimatedAmount===undefined?null:fields.estimatedAmount):fields.amount;
      const currency=clean(fields.currency||"TZS").toUpperCase();
      if(!["TZS","USD"].includes(currency))return deps.json({ok:false,error:"Currency must be TZS or USD."},400,deps.corsHeaders(request));
      let words=null;
      if(amount!==null){try{words=amountInWords(amount,currency);}catch(error){return deps.json({ok:false,error:error.message},400,deps.corsHeaders(request));}}
      const archiveCategory=spec.department==="Finance"?"Finance Documents":spec.department==="Procurement"?"Procurement Documents":"Governance Documents";
      // Issuance authorization is checked above against the active identity and
      // verified access-authority session. Apply upload-format/classification
      // controls without manufacturing Finance/Procurement roles for the caller.
      const policy=canUpload(identity,{classification,documentType:"Administrative",archiveCategory:"Administrative Documents",contentType:"application/pdf"});
      // A matching, owner-scoped approved request authorises only the PDF
      // archival step for that exact document; it does not grant general upload
      // rights or access to other document categories.
      if(!policy.allowed&&!governanceRequest){const code=policy.code||"DOCUMENT_ISSUE_FORBIDDEN";return deps.json({ok:false,error:code+": "+profileLabel+" profile "+identity.uid+": "+policy.reason,code},403,deps.corsHeaders(request));}
      if(typeof deps.issueIrpaDocument!=="function")return deps.json({ok:false,error:"Atomic IRPA document issuance is not configured."},503,deps.corsHeaders(request));
      fields.currency=currency;
      fields.classification=classification;
      fields.authorizedRoles=documentReadRolesForType(type);
      if(governanceRequest){
        fields.authorisationStatus=governanceRequest.approvalStatus==="NOT_REQUIRED"?"NOT_REQUIRED":"APPROVED";
        fields.authorisationRequestId=governanceRequest.id;
        if(governanceRequest.approvalStatus!=="NOT_REQUIRED"){
          fields.authorisingOfficerUid=governanceRequest.assigneeUid;
          fields.authorisingOfficerName=governanceRequest.assigneeName||governanceRequest.assigneeUid;
          fields.authorisingOfficerRole=governanceRequest.assigneeRole;
          fields.authorisedAt=governanceRequest.decidedAt;
        }
      }
      if(words)fields.amountInWords=words;
      const issued=await deps.issueIrpaDocument(env,{type,year:new Date().getUTCFullYear(),fields:{...fields,title:spec.label,classification,archiveCategory,ownerUid:identity.uid},ownerUid:identity.uid,ownerEmail:identity.email,department:identity.department,portal:spec.destinationPortal||spec.portal,registrationNumber:spec.registration?IRPA_REGISTRATION_NUMBER:null,fixtureDocumentId:fixtureDocumentId||undefined});
      if(governanceRequest){
        const governanceStore=createCloudflareGovernanceStore(env);
        const updated=markDocumentRequestIssued(governanceRequest,{actor:{uid:identity.uid,authorityRole:identity.authorityRole||identity.roles?.[0]||identity.actorType||"Active IRPA identity"},documentId:issued.documentId,reference:issued.reference});
        const {id,_v,...patch}=updated;
        await governanceStore.update("documentGovernanceRequests",id,patch);
        const event=updated.audit.at(-1);
        if(event)await governanceStore.create("documentGovernanceAudit",event.id,event);
      }
      return deps.json({ok:true,documentId:issued.documentId,reference:issued.reference,sequence:issued.sequence,year:issued.sequenceYear,amountInWords:words,registrationNumber:issued.registrationNumber,verificationUrl:new URL("/v/"+issued.verificationToken,url.origin).toString(),verificationToken:issued.verificationToken,status:issued.issuanceStatus,issuerAuthorityRole:issued.issuerAuthorityRole||null,issuerSignatureVerified:issued.issuerSignatureVerified===true,issuerSignatureVerificationMethod:issued.issuerSignatureVerificationMethod||null,officialStampRequired:issued.officialStampRequired===true,reconciliationStatus:issued.reconciliationStatus||null,authorisation:governanceRequest?{status:governanceRequest.approvalStatus==="NOT_REQUIRED"?"NOT_REQUIRED":"APPROVED",requestId:governanceRequest.id,authorisingOfficerUid:governanceRequest.assigneeUid||null,authorisingOfficerName:governanceRequest.assigneeName||null,authorisingOfficerRole:governanceRequest.assigneeRole||null,authorisedAt:governanceRequest.decidedAt||null}:null},201,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/approve-issued"&&method==="POST"){
      const authorityDenied=await requireDocumentAuthority("Executive Director","APPROVE","DOCUMENT_REGISTER");
      if(authorityDenied)return authorityDenied;
      const data=await request.json(),documentId=cleanId(data.documentId);
      if(!documentId)return deps.json({ok:false,error:"Issued document ID is required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document||!IRPA_DOCUMENT_TYPES[clean(document.documentType)])return deps.json({ok:false,error:"Issued IRPA document was not found."},404,deps.corsHeaders(request));
      if(clean(document.status)==="VOID"||clean(document.issuanceStatus)==="VOID")return deps.json({ok:false,error:"A void document cannot be approved."},409,deps.corsHeaders(request));
      if(clean(document.issuanceStatus)!=="ISSUED")return deps.json({ok:false,error:"Only a fully issued document with an archived PDF can be approved."},409,deps.corsHeaders(request));
      if(clean(document.approvalStatus)==="APPROVED")return deps.json({ok:false,error:"This document is already approved."},409,deps.corsHeaders(request));
      const approvedAt=nowIso(),patch={approvalStatus:"APPROVED",approvedByUid:identity.uid,approvedAt,updatedAt:approvedAt};
      await commitDocumentAndAudit(deps,env,claims,documentId,patch,"APPROVED",{reference:document.reference,documentType:document.documentType});
      return deps.json({ok:true,documentId,reference:document.reference,approvalStatus:"APPROVED",approvedAt},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/void-issued"&&method==="POST"){
      const authorityDenied=await requireDocumentAuthority("Executive Director","VOID","DOCUMENT_REGISTER");
      if(authorityDenied)return authorityDenied;
      const data=await request.json(),documentId=cleanId(data.documentId),reason=clean(data.reason).slice(0,500);
      if(!documentId)return deps.json({ok:false,error:"Issued document ID is required."},400,deps.corsHeaders(request));
      if(!reason)return deps.json({ok:false,error:"A reason is required to void an issued document."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document||!IRPA_DOCUMENT_TYPES[clean(document.documentType)])return deps.json({ok:false,error:"Issued IRPA document was not found."},404,deps.corsHeaders(request));
      if(clean(document.status)==="VOID"||clean(document.issuanceStatus)==="VOID")return deps.json({ok:false,error:"This document is already void."},409,deps.corsHeaders(request));
      const voidedAt=nowIso(),patch={status:"VOID",issuanceStatus:"VOID",approvalStatus:"VOID",voidReason:reason,voidedByUid:identity.uid,voidedAt,updatedAt:voidedAt};
      await commitDocumentAndAudit(deps,env,claims,documentId,patch,"VOIDED",{reference:document.reference,documentType:document.documentType,reason});
      return deps.json({ok:true,documentId,reference:document.reference,status:"VOID",issuanceStatus:"VOID",voidedAt},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/issued-register"&&method==="POST"){
      const session=typeof deps.getDocumentAuthoritySession==="function"?await deps.getDocumentAuthoritySession({request,env,identity}):null;
      const expectedRole=String(session?.authorityRole||"");
      if(!["Executive Director","Board Secretary"].includes(expectedRole))return deps.json({ok:false,error:"Executive Director or Board Secretary authority is required for the issued-document register.",code:"DOCUMENT_REGISTER_FORBIDDEN"},403,deps.corsHeaders(request));
      const authorityDenied=await requireDocumentAuthority(expectedRole,"GOVERNANCE_REGISTER","DOCUMENT_REGISTER");
      if(authorityDenied)return authorityDenied;
      const listedDocuments=await listIssuedRegisterRecords(deps,env);
      const documents=expectedRole==="Executive Director"?listedDocuments:listedDocuments.map(({fileId,fileName,contentType,issuedByUid,...metadata})=>metadata);
      const byType={},byStatus={};
      for(const doc of documents){byType[doc.documentType]=(byType[doc.documentType]||0)+1;byStatus[doc.status]=(byStatus[doc.status]||0)+1;}
      return deps.json({ok:true,documents,summary:{total:documents.length,byType,byStatus}},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/attach-issued-pdf"&&method==="POST"){
      const data=await request.json(),documentId=cleanId(data.documentId);
      if(!documentId)return deps.json({ok:false,error:"Issued document ID is required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document||!IRPA_DOCUMENT_TYPES[clean(document.documentType)])return deps.json({ok:false,error:"Issued IRPA document was not found."},404,deps.corsHeaders(request));
      if(clean(document.ownerUid)!==clean(identity.uid))return deps.json({ok:false,error:"Only the issuing owner may attach the generated PDF."},403,deps.corsHeaders(request));
      if(document.fileId){
        if(clean(document.issuanceStatus)==="ISSUED"&&clean(document.authorisationRequestId)&&clean(document.archiveFolderId)&&clean(document.archivePath)&&clean(document.sha256)){
          const tracking=await syncDocumentGovernanceArchive(deps,env,claims,identity,{...document,documentId},"PDF_ARCHIVED");
          return deps.json({ok:true,documentId,fileId:document.fileId,sha256:document.sha256,fileName:document.fileName,status:document.status,issuanceStatus:document.issuanceStatus,alreadyAttached:true,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
        }
        return deps.json({ok:false,error:"A PDF is already attached to this issued record."},409,deps.corsHeaders(request));
      }
      if(clean(document.issuanceStatus)!=="PENDING_PDF")return deps.json({ok:false,error:"Only an issued record awaiting its first PDF attachment may be finalized."},409,deps.corsHeaders(request));
      let bytes=bytesFromBase64(data.base64);
      if(bytes.length<8||bytes.length>MAX_BYTES||new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")return deps.json({ok:false,error:"A valid PDF file no larger than 10 MB is required."},400,deps.corsHeaders(request));
      if(clean(document.documentType)==="CASH_RECEIPT"&&(document.issuerSignatureVerified!==true||clean(document.reconciliationStatus)!=="PENDING"))
        return deps.json({ok:false,error:"Cash Receipt issuer authority and reconciliation metadata are incomplete.",code:"CASH_RECEIPT_ISSUANCE_METADATA_INVALID"},409,deps.corsHeaders(request));
      let workbookBytes=null,workbookHash=null,workbookUpload=null;
      if(clean(document.archiveCategory)==="Finance Documents"&&data.workbookBase64===undefined)
        return deps.json({ok:false,error:"A matching Excel workbook is required for every Finance Document.",code:"FINANCE_WORKBOOK_REQUIRED"},400,deps.corsHeaders(request));
      if(data.workbookBase64!==undefined){
        if(clean(document.archiveCategory)!=="Finance Documents")return deps.json({ok:false,error:"Excel workbooks are accepted only for Finance Documents.",code:"FINANCE_WORKBOOK_NOT_ALLOWED"},400,deps.corsHeaders(request));
        workbookBytes=bytesFromBase64(data.workbookBase64);
        if(workbookBytes.length<4||workbookBytes.length>MAX_BYTES||workbookBytes[0]!==0x50||workbookBytes[1]!==0x4b)
          return deps.json({ok:false,error:"A valid Excel .xlsx workbook no larger than 10 MB is required.",code:"FINANCE_WORKBOOK_INVALID"},400,deps.corsHeaders(request));
        workbookHash=await sha256(workbookBytes);
      }
      const hash=await sha256(bytes),accessToken=await deps.getDriveAccessToken(env);
      const category=clean(document.archiveCategory||"Administrative Documents"),classification=clean(document.classification||"Internal");
      const archive=await ensureLifecycleArchive(deps,env,accessToken,{category,classification,stage:"WORKING",documentId,title:document.title,reference:document.reference});
      const uploaded=await uploadToDrive(deps,env,accessToken,{folderId:archive.folderId,fileName:clean(document.reference)+".pdf",contentType:"application/pdf",bytes,description:{irpaGovernance:true,irpaDocumentLifecycle:true,irpaIssuedDocument:true,documentId,reference:document.reference,documentType:document.documentType,stage:"WORKING",ownerUid:identity.uid,classification,archiveCategory:category,sha256:hash}});
      try{
        if(workbookBytes)workbookUpload=await uploadToDrive(deps,env,accessToken,{folderId:archive.folderId,fileName:clean(document.reference)+".xlsx",contentType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",bytes:workbookBytes,description:{irpaGovernance:true,irpaDocumentLifecycle:true,irpaIssuedDocument:true,irpaFinanceWorkbook:true,documentId,reference:document.reference,documentType:document.documentType,stage:"WORKING",ownerUid:identity.uid,classification,archiveCategory:category,sha256:workbookHash}});
      }catch(error){try{await deleteDriveFile(deps,env,accessToken,uploaded.id);}catch{}throw error;}
      const patch={fileId:uploaded.id,fileName:clean(document.reference)+".pdf",contentType:"application/pdf",fileSize:bytes.length,sha256:hash,archiveFolderId:archive.folderId,archivePath:archive.archivePath,archiveFileWebViewLink:uploaded.webViewLink||null,webViewLink:uploaded.webViewLink||null,fileUrl:"drive://"+uploaded.id,status:"WORKING",issuanceStatus:"ISSUED",pdfAttachedAt:nowIso(),updatedAt:nowIso()};
      if(workbookUpload)Object.assign(patch,{workbookFileId:workbookUpload.id,workbookFileName:clean(document.reference)+".xlsx",workbookContentType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",workbookFileSize:workbookBytes.length,workbookSha256:workbookHash,workbookWebViewLink:workbookUpload.webViewLink||null});
      await commitDocumentAndAudit(deps,env,claims,documentId,patch,"ISSUED_PDF_ATTACHED",{reference:document.reference,sha256:hash,fileId:uploaded.id,workbookFileId:workbookUpload?.id||null,workbookSha256:workbookHash});
      const tracking=await syncDocumentGovernanceArchive(deps,env,claims,identity,{...document,...patch,documentId},"PDF_ARCHIVED");
      return deps.json({ok:true,documentId,fileId:uploaded.id,sha256:hash,fileName:patch.fileName,status:"WORKING",issuanceStatus:"ISSUED",workbookFileId:workbookUpload?.id||null,workbookSha256:workbookHash,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/cash-receipt-reconciliation-queue"&&method==="POST"){
      const authoritySession=typeof deps.getDocumentAuthoritySession==="function"?await deps.getDocumentAuthoritySession({request,env,identity}):null;
      const expectedRole=clean(authoritySession?.authorityRole);
      if(!IRPA_CASH_RECEIPT_RECONCILER_ROLES.includes(expectedRole))return deps.json({ok:false,error:"A designated independent Cash Receipt reconciliation authority is required.",code:"CASH_RECEIPT_RECONCILER_REQUIRED"},403,deps.corsHeaders(request));
      const authorityDenied=await requireDocumentAuthority(expectedRole,"RECONCILE","CASH_RECEIPT");
      if(authorityDenied)return authorityDenied;
      const documents=await listIssuedRegisterRecords(deps,env);
      const queue=documents.filter(document=>clean(document.documentType)==="CASH_RECEIPT"&&
        clean(document.reconciliationStatus)==="PENDING"&&
        clean(document.issuerUid)!==clean(identity.uid)).map(document=>({
          documentId:document.documentId,reference:document.reference,issuedAt:document.issuedAt,fileId:document.fileId,fileName:document.fileName,
          payer:document.payer,amount:document.amount,currency:document.currency,
          incomeCategory:document.incomeCategory,sourceReference:document.sourceReference,
          issuerUid:document.issuerUid,issuerAuthorityRole:document.issuerAuthorityRole,
          evidenceReference:document.evidenceReference,evidenceDocumentId:document.evidenceDocumentId,evidenceFileId:document.evidenceFileId,evidenceFileName:document.evidenceFileName,reconciliationStatus:document.reconciliationStatus
        }));
      return deps.json({ok:true,documents:queue},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/reconcile-cash-receipt"&&method==="POST"){
      const data=await request.json(),documentId=cleanId(data.documentId),note=clean(data.note);
      if(!documentId)return deps.json({ok:false,error:"Cash Receipt document ID is required."},400,deps.corsHeaders(request));
      if(!note)return deps.json({ok:false,error:"A reconciliation note is required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document||clean(document.documentType)!=="CASH_RECEIPT")return deps.json({ok:false,error:"Cash Receipt was not found."},404,deps.corsHeaders(request));
      if(clean(document.issuerUid)===clean(identity.uid))return deps.json({ok:false,error:"The issuer cannot reconcile their own Cash Receipt.",code:"CASH_RECEIPT_SELF_RECONCILIATION_FORBIDDEN"},403,deps.corsHeaders(request));
      if(clean(document.issuanceStatus)!=="ISSUED")return deps.json({ok:false,error:"Only an issued Cash Receipt can be reconciled.",code:"CASH_RECEIPT_NOT_READY_FOR_RECONCILIATION"},409,deps.corsHeaders(request));
      if(clean(document.reconciliationStatus)!=="PENDING")return deps.json({ok:false,error:"This Cash Receipt is not pending reconciliation.",code:"CASH_RECEIPT_RECONCILIATION_ALREADY_FINAL"},409,deps.corsHeaders(request));
      const authoritySession=typeof deps.getDocumentAuthoritySession==="function"?await deps.getDocumentAuthoritySession({request,env,identity}):null;
      const expectedRole=clean(authoritySession?.authorityRole);
      if(!IRPA_CASH_RECEIPT_RECONCILER_ROLES.includes(expectedRole))return deps.json({ok:false,error:"A designated independent Cash Receipt reconciliation authority is required.",code:"CASH_RECEIPT_RECONCILER_REQUIRED"},403,deps.corsHeaders(request));
      const authorityDenied=await requireDocumentAuthority(expectedRole,"RECONCILE","CASH_RECEIPT");
      if(authorityDenied)return authorityDenied;
      const patch={reconciliationStatus:"RECONCILED",reconciledByUid:identity.uid,reconciledByRole:expectedRole,reconciledAt:nowIso(),reconciliationNote:note};
      await commitDocumentAndAudit(deps,env,claims,documentId,patch,"CASH_RECEIPT_RECONCILED",{reference:document.reference,reconciledByUid:identity.uid,reconciledByRole:expectedRole});
      return deps.json({ok:true,documentId,reference:document.reference,reconciliationStatus:"RECONCILED",reconciledAt:patch.reconciledAt},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/list"&&method==="POST"){
      const documents=await listVisibleDocuments(deps,env,claims,identity);
      return deps.json({ok:true,documents},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/get"&&method==="POST"){
      const data=await request.json();const documentId=cleanId(data.documentId);
      if(!documentId)return deps.json({ok:false,error:"Document ID is required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document)return deps.json({ok:false,error:"Document registry record was not found."},404,deps.corsHeaders(request));
      const access=canRead(identity,document);if(!access.allowed)return deps.json({ok:false,error:access.reason},403,deps.corsHeaders(request));
      return deps.json({ok:true,document},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/upload"&&method==="POST"){
      const data=await request.json();
      const requestId=crypto.randomUUID();
      const bytes=bytesFromBase64(data.base64);
      const fileName=cleanName(data.fileName||"document");
      const contentType=clean(data.contentType);
      if(!bytes.length)return deps.json({ok:false,error:"Document content is required."},400,deps.corsHeaders(request));
      if(bytes.length>MAX_BYTES)return deps.json({ok:false,error:"Documents must not exceed 10 MB."},400,deps.corsHeaders(request));
      if(!deps.allowedContentTypes.has(contentType))return deps.json({ok:false,error:"The selected file format is not supported."},400,deps.corsHeaders(request));
      const canaryDocumentId=clean(data.canaryDocumentId);
      let canaryFixture=false;
      if(data.canaryDocumentId!==undefined){
        const authoritySession=typeof deps.getDocumentAuthoritySession==="function"
          ?await deps.getDocumentAuthoritySession({request,env,identity}):null;
        const cashReceiptEvidenceCanary=clean(data.documentType)==="CASH_RECEIPT_EVIDENCE"&&authoritySession?.authorityRole==="Finance Officer";
        if(String(data.canaryDocumentId)!==cleanId(data.canaryDocumentId)||
          (authoritySession?.authorityRole!=="Executive Director"&&!cashReceiptEvidenceCanary)||
          !/^DOC-[A-Za-z0-9_-]*CANARY-[A-Za-z0-9_-]+$/.test(canaryDocumentId)){
          return deps.json({ok:false,error:"Only the selected Executive Director may create general DOC-*-CANARY-* fixtures; a verified Finance Officer may create only CASH_RECEIPT_EVIDENCE canaries."},403,deps.corsHeaders(request));
        }
        canaryFixture=true;
      }
      const parentDocumentId=cleanId(data.parentDocumentId);
      let parentDocument=null;
      let cashReceiptEvidenceAuthorityRole="";
      let uploadIdentity=identity;
      let policy={allowed:false,reason:"Document upload policy could not be verified."};
      if(parentDocumentId){
        parentDocument=await getPlainDocument(deps,env,claims,parentDocumentId);
        if(!parentDocument)return deps.json({ok:false,error:"The source document for this derivative was not found."},404,deps.corsHeaders(request));
        if(clean(parentDocument.ownerUid)!==clean(identity.uid))return deps.json({ok:false,error:"Only the original document owner may create a translated derivative through this request."},403,deps.corsHeaders(request));
        const sourceAccess=canRead(identity,parentDocument);
        if(!sourceAccess.allowed)return deps.json({ok:false,error:"Access to the source document is required to create a translated derivative."},403,deps.corsHeaders(request));
        if(!CLASSIFICATIONS.has(clean(parentDocument.classification||"Internal"))||!ARCHIVE_CATEGORIES.has(clean(parentDocument.archiveCategory)))return deps.json({ok:false,error:"The source document has invalid access metadata; correct it before creating a translation."},409,deps.corsHeaders(request));
        policy={allowed:true};
      }else{
        if(clean(data.documentType)==="CASH_RECEIPT_EVIDENCE"){
          const authoritySession=typeof deps.getDocumentAuthoritySession==="function"
            ?await deps.getDocumentAuthoritySession({request,env,identity}):null;
          cashReceiptEvidenceAuthorityRole=clean(authoritySession?.authorityRole);
          const issuerAuthority=IRPA_CASH_RECEIPT_ISSUER_ROLES.includes(cashReceiptEvidenceAuthorityRole);
          if(!issuerAuthority&&cashReceiptEvidenceAuthorityRole!=="Finance Officer")
            return deps.json({ok:false,error:"A verified Finance Officer or authorised Cash Receipt issuer authority session is required to upload Cash Receipt evidence.",code:"CASH_RECEIPT_EVIDENCE_AUTHORITY_REQUIRED"},403,deps.corsHeaders(request));
          if(issuerAuthority){
            const authorityDenied=await requireDocumentAuthority(cashReceiptEvidenceAuthorityRole,"ISSUE","CASH_RECEIPT");
            if(authorityDenied)return authorityDenied;
            // A verified Cash Receipt issuer may file this evidence type only;
            // do not persist or grant a general Finance role to the identity.
            uploadIdentity={...identity,roles:[...new Set([...(identity.roles||[]),"finance"])]};
          }else{
            // Finance Officers may store supporting evidence but cannot issue
            // the receipt. Verify their selected session without applying the
            // separate Cash Receipt issuer/governance permission.
            if(typeof deps.verifyDocumentAuthority!=="function")
              return deps.json({ok:false,error:"Finance upload authority verification is not configured.",code:"DOCUMENT_AUTHORITY_UNAVAILABLE"},503,deps.corsHeaders(request));
            try{
              lastVerifiedAuthority=await deps.verifyDocumentAuthority({request,env,claims,identity,expectedRole:"Finance Officer"});
            }catch{
              return deps.json({ok:false,error:"The selected Finance Officer authority could not be verified.",code:"CASH_RECEIPT_EVIDENCE_AUTHORITY_REQUIRED"},403,deps.corsHeaders(request));
            }
          }

        }
        // Evidence storage is a Finance-category document upload, not the act
        // of issuing a Cash Receipt. Finance category authorization remains
        // enforced by the active employee's Finance upload role.
        policy=canUpload(uploadIdentity,{...data,contentType});
        if(!policy.allowed)return deps.json({ok:false,error:policy.reason,code:policy.code||"DOCUMENT_UPLOAD_FORBIDDEN",requestId},403,deps.corsHeaders(request));
      }
      const classification=clean(parentDocument?.classification||data.classification||"Internal");
      const category=clean(parentDocument?.archiveCategory||data.archiveCategory||"Administrative Documents");
      if(!CLASSIFICATIONS.has(classification)||!ARCHIVE_CATEGORIES.has(category))return deps.json({ok:false,error:"Invalid document archive classification or category."},400,deps.corsHeaders(request));
      if(parentDocument&&((clean(data.classification)&&clean(data.classification)!==classification)||(clean(data.archiveCategory)&&clean(data.archiveCategory)!==category)))return deps.json({ok:false,error:"A translated derivative must retain the source document's classification and archive category."},403,deps.corsHeaders(request));
      const documentId=canaryFixture?canaryDocumentId:"LIFE-"+crypto.randomUUID().replace(/-/g,"").slice(0,24);
      const reference="IRPA-DOC-"+new Date().getUTCFullYear()+"-"+documentId.slice(-8).toUpperCase();
      const hash=await sha256(bytes);
      const accessToken=await deps.getDriveAccessToken(env);
      const archive=await ensureLifecycleArchive(deps,env,accessToken,{category,classification,stage:"WORKING",documentId,title:clean(data.title||fileName),reference});
      let uploaded=null;
      try {
        uploaded=await uploadToDrive(deps,env,accessToken,{folderId:archive.folderId,fileName,contentType,bytes,description:{irpaGovernance:true,irpaDocumentLifecycle:true,documentId,reference,stage:"WORKING",ownerUid:parentDocument?.ownerUid||claims.user_id,classification,archiveCategory:category,accessPolicy:parentDocument?.accessPolicy||(classification==="Public"?"PUBLIC":classification==="Internal"?"IRPA_INTERNAL":"CONTROLLED"),authorizedUids:parentDocument?.authorizedUids||[claims.user_id],authorizedRoles:parentDocument?.authorizedRoles||[],authorizedDepartments:parentDocument?.authorizedDepartments||[],parentDocumentId:parentDocument?.documentId||null,translationDerivative:Boolean(parentDocument),sha256:hash}});
        const record=buildDocumentRecord(uploadIdentity,{...data,reference,classification,archiveCategory:category,documentType:parentDocument?.documentType||data.documentType,authorizedRoles:parentDocument?.authorizedRoles||data.authorizedRoles,authorizedDepartments:parentDocument?.authorizedDepartments||data.authorizedDepartments,parentDocumentId:parentDocument?.documentId||data.parentDocumentId},{documentId,fileId:uploaded.id,fileName,fileSize:bytes.length,sha256:hash,archivePath:archive.archivePath});
        if(clean(data.documentType)==="CASH_RECEIPT_EVIDENCE"){
          record.authorizedRoles=[...IRPA_CASH_RECEIPT_RECONCILER_ROLES];
          record.authorizedDepartments=["Finance"];
          record.accessPolicy="CONTROLLED";
          record.uploadedByAuthorityRole=cashReceiptEvidenceAuthorityRole;
          record.uploaderAuthorityVerified=true;
          record.uploaderAuthorityVerificationMethod=String(lastVerifiedAuthority?.verificationMethod||"Gateway authenticated Member/Employee register match");
          record.uploaderAuthoritySourceRecordId=String(lastVerifiedAuthority?.authoritySourceRecordId||"");
        }
        if(parentDocument){
          record.ownerUid=parentDocument.ownerUid;
          record.ownerType=parentDocument.ownerType||record.ownerType;
          record.department=parentDocument.department||record.department;
          record.unit=parentDocument.unit||record.unit;
          record.accessPolicy=parentDocument.accessPolicy||(classification==="Public"?"PUBLIC":classification==="Internal"?"IRPA_INTERNAL":"CONTROLLED");
          record.authorizedUids=Array.isArray(parentDocument.authorizedUids)?parentDocument.authorizedUids:[parentDocument.ownerUid];
          record.authorizedRoles=Array.isArray(parentDocument.authorizedRoles)?parentDocument.authorizedRoles:[];
          record.authorizedDepartments=Array.isArray(parentDocument.authorizedDepartments)?parentDocument.authorizedDepartments:[];
          record.parentDocumentId=parentDocument.documentId;
          record.sourceDocumentReference=parentDocument.reference||null;
          record.translationDerivative=true;
          record.inheritedAccessFromDocumentId=parentDocument.documentId;
        }
        record.archiveFolderId=archive.folderId;record.archiveUidLink="https://drive.google.com/drive/folders/"+encodeURIComponent(archive.folderId);record.archiveFileWebViewLink=uploaded.webViewLink||null;record.webViewLink=uploaded.webViewLink||null;record.fileUrl=uploaded.id?"drive://"+uploaded.id:null;record.recordOrigin=canaryFixture?"TRIAL":String(parentDocument?.recordOrigin||data.recordOrigin||"PRODUCTION").toUpperCase()==="TRIAL"?"TRIAL":"PRODUCTION";
        if(canaryFixture){record.fixture=true;record.status="Stored";}
        await commitDocumentAndAudit(deps,env,claims,documentId,record,"UPLOADED",{reference,classification,archiveCategory:category,sha256:hash},{createOnly:true});
      } catch(error) {
        // Institutional document retention is non-destructive: a Drive object created
        // before a Firestore/audit failure is retained for reconciliation, never deleted.
        const rollbackStatus=uploaded?.id?"NOT_ATTEMPTED_NO_DELETE_POLICY":"NOT_REQUIRED";
        const rollbackError=null;
        let failureAuditStatus="NOT_CONFIGURED";
        try {
          if(typeof deps.recordLifecycleFailure==="function") {
            await deps.recordLifecycleFailure(env,claims,documentId,"UPLOAD",{failureReason:error?.message||String(error),driveFileId:uploaded?.id||"",rollbackStatus,rollbackError});
            failureAuditStatus="RECORDED";
          }
        } catch(auditError) {
          failureAuditStatus="FAILED";
          console.error(JSON.stringify({event:"DOCUMENT_LIFECYCLE_FAILURE_AUDIT_FAILED",documentId,action:"UPLOAD",rollbackStatus,error:auditError?.message||String(auditError)}));
        }
        if(failureAuditStatus==="FAILED") throw new Error("Document upload failed; retained Drive file requires reconciliation; failure audit could not be persisted: "+(error?.message||String(error)));
        throw error;
      }
      return deps.json({ok:true,documentId,reference,archivePath:archive.archivePath,fileId:uploaded.id,fileName,sha256:hash,status:"WORKING",requestId},201,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/profile-hide"&&method==="POST"){
      return deps.json({ok:false,error:"Profile removal is suspended while document recovery and selection safeguards are investigated. No archive file or document record was changed.",code:"DOCUMENT_PROFILE_REMOVAL_SUSPENDED"},423,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/download"&&method==="POST"){
      const data=await request.json();const documentId=cleanId(data.documentId);const suppliedFileId=cleanId(data.fileId);
      const suppliedStorageId=String(data.primaryStorageId||"").trim();
      if(!documentId)return deps.json({ok:false,error:"Document ID is required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document)return deps.json({ok:false,error:"Document registry record was not found."},404,deps.corsHeaders(request));
      let access=canRead(identity,document);
      if(!access.allowed&&IRPA_DOCUMENT_TYPES[clean(document.documentType)]&&clean(document.issuanceStatus)==="ISSUED"){
        const authorityDenied=await requireDocumentAuthority("Executive Director","GOVERNANCE_REGISTER","DOCUMENT_REGISTER");
        if(authorityDenied)return authorityDenied;
        access={allowed:true,reason:"Verified Executive Director issued-document review authority"};
      }
      if(!access.allowed)return deps.json({ok:false,error:access.reason},403,deps.corsHeaders(request));
      if(typeof deps.storageReferences==="function"){
        const storage=await deps.storageReferences(env);
        const workbookRequested=Boolean(suppliedFileId&&suppliedFileId===cleanId(document.workbookFileId));
        let reference=workbookRequested?{provider:"drive",fileId:String(document.workbookFileId)}:storage.normalize(document.storageReference);
        if(!reference&&!workbookRequested&&document.fileId)reference={provider:"drive",fileId:String(document.fileId)};
        if(!reference&&!workbookRequested&&document.primaryStorageId){
          const provider=document.storageProvider||(storage.hasR2?"r2":"drive");
          reference=provider==="r2"?{provider:"r2",primaryStorageId:String(document.primaryStorageId)}:{provider:"drive",fileId:String(document.primaryStorageId)};
        }
        if(!reference)return deps.json({ok:false,error:"The controlled document has no supported storage reference."},409,deps.corsHeaders(request));
        const expectedStorageId=reference.provider==="drive"?reference.fileId:reference.primaryStorageId;
        if((suppliedFileId&&suppliedFileId!==expectedStorageId)||(suppliedStorageId&&suppliedStorageId!==expectedStorageId)){
          return deps.json({ok:false,error:"The supplied storage ID does not match the controlled document record."},409,deps.corsHeaders(request));
        }
        let metadata=null;
        if(reference.provider==="drive"){
          const accessToken=await deps.getDriveAccessToken(env);
          metadata=await deps.driveFetch(env,accessToken,"/drive/v3/files/"+encodeURIComponent(reference.fileId)+"?fields=id,name,mimeType,size,description,trashed");
          let description={};try{description=JSON.parse(metadata.description||"{}");}catch{}
          if(!description.irpaGovernance||description.documentId!==documentId)return deps.json({ok:false,error:"The requested file is not the registered IRPA lifecycle file."},403,deps.corsHeaders(request));
        }
        const bytes=await storage.read(reference);
        if(!bytes)return deps.json({ok:false,error:"The registered document file was not found in its storage provider."},404,deps.corsHeaders(request));
        const actualHash=await storage.hash(bytes),expectedHash=workbookRequested?document.workbookSha256:document.sha256;
        if(expectedHash&&actualHash!==expectedHash)return deps.json({ok:false,error:"Document integrity verification failed."},409,deps.corsHeaders(request));
        let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
        return deps.json({
          ok:true,fileId:reference.provider==="drive"?reference.fileId:null,
          primaryStorageId:reference.provider==="r2"?reference.primaryStorageId:null,
          storageReference:reference,fileName:metadata?.name||(workbookRequested?document.workbookFileName:document.fileName)||documentId+(workbookRequested?".xlsx":".pdf"),
          contentType:metadata?.mimeType||(workbookRequested?document.workbookContentType:document.contentType)||"application/pdf",
          base64:btoa(binary),sha256:actualHash
        },200,deps.corsHeaders(request));
      }
      const workbookRequested=Boolean(suppliedFileId&&suppliedFileId===cleanId(document.workbookFileId));
      if(!suppliedFileId||(!workbookRequested&&suppliedFileId!==cleanId(document.fileId)))return deps.json({ok:false,error:"The supplied Drive file does not match the controlled document record."},409,deps.corsHeaders(request));
      const accessToken=await deps.getDriveAccessToken(env);
      const metadata=await deps.driveFetch(env,accessToken,"/drive/v3/files/"+encodeURIComponent(suppliedFileId)+"?fields=id,name,mimeType,size,description,trashed");
      const description=JSON.parse(metadata.description||"{}");
      if(!description.irpaGovernance||description.documentId!==documentId)return deps.json({ok:false,error:"The requested file is not the registered IRPA lifecycle file."},403,deps.corsHeaders(request));
      const fetchImpl=deps.fetch||fetch;const media=await fetchImpl("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(suppliedFileId)+"?alt=media",{headers:{Authorization:"Bearer "+accessToken}});
      if(!media.ok)throw new Error("Google Drive download failed.");
      const bytes=new Uint8Array(await media.arrayBuffer());
      const actualHash=await sha256(bytes);
      const expectedHash=workbookRequested?document.workbookSha256:document.sha256;
      if(expectedHash&&actualHash!==expectedHash)return deps.json({ok:false,error:"Document integrity verification failed."},409,deps.corsHeaders(request));
      let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return deps.json({ok:true,fileId:suppliedFileId,fileName:metadata.name,contentType:metadata.mimeType,base64:btoa(binary),sha256:actualHash},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/transition"&&method==="POST"){
      const data=await request.json();const documentId=cleanId(data.documentId);const target=clean(data.targetStage);
      if(!documentId||!target)return deps.json({ok:false,error:"Document ID and target stage are required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);
      if(!document)return deps.json({ok:false,error:"Document registry record was not found."},404,deps.corsHeaders(request));
      if(String(target).toUpperCase()==="SIGNED")return deps.json({ok:false,error:"The SIGNED stage can only be set by canonical Gateway signature completion."},409,deps.corsHeaders(request));
      if(String(target).toUpperCase()==="FINAL_ARCHIVE"&&clean(document.status)==="FINAL_ARCHIVE"&&clean(document.finalArchiveStatus)==="ARCHIVED"&&clean(document.finalArchiveFileId)){
        const tracking=await syncDocumentGovernanceArchive(deps,env,claims,identity,{...document,documentId},"FINAL_ARCHIVED");
        return deps.json({ok:true,documentId,status:"FINAL_ARCHIVE",archivePath:document.archivePath,archiveFolderId:document.archiveFolderId,alreadyArchived:true,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
      }
      if(["PENDING_SIGNATURE","POST_SIGNATURE"].includes(String(target).toUpperCase())&&clean(document.status).toUpperCase()===String(target).toUpperCase()){
        const tracking=await syncDocumentGovernanceArchive(deps,env,claims,identity,{...document,documentId},String(target).toUpperCase());
        return deps.json({ok:true,documentId,status:document.status,alreadyAtStage:true,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
      }
      const transition=canTransition(identity,document,target);
      if(!transition.allowed)return deps.json({ok:false,error:transition.reason},403,deps.corsHeaders(request));
      const accessToken=await deps.getDriveAccessToken(env);
      const patch={status:target,updatedAt:nowIso()};
      if(target==="PENDING_SIGNATURE"){patch.signatureStatus="PENDING";patch.signatureRequestedAt=nowIso();patch.signatureRequestedByUid=claims.user_id;}
      if(target==="SIGNED"){patch.signatureStatus="COMPLETED";patch.signedAt=nowIso();patch.signedByUid=claims.user_id;}
      if(target==="POST_SIGNATURE"){patch.postSignatureStatus="IN_PROGRESS";patch.postSignatureStartedAt=nowIso();patch.postSignatureStartedByUid=claims.user_id;}
      if(target==="FINAL_ARCHIVE"){patch.finalArchiveStatus="ARCHIVED";patch.finalArchivedAt=nowIso();patch.finalArchivedByUid=claims.user_id;}
      const archive=await ensureLifecycleArchive(deps,env,accessToken,{category:document.archiveCategory||"Administrative Documents",classification:document.classification||"Internal",stage:target,documentId,title:document.title,reference:document.reference});
      patch.archiveFolderId=archive.folderId;patch.archivePath=archive.archivePath;
      if(target==="SIGNED"&&document.fileId)patch.signedArchiveFileId=await copyToStage(deps,env,accessToken,document.fileId,archive.folderId,document.fileName||document.title);
      if(target==="POST_SIGNATURE"){patch.channelStatus="READY";patch.channelledAt=nowIso();patch.channelledByUid=claims.user_id;patch.channelDestination="POST_SIGNATURE_WORKING";}
      if(target==="FINAL_ARCHIVE"){
        const sourceFileId=cleanId(data.sourceFileId||document.signedArchiveFileId||document.fileId);
        if(sourceFileId&&sourceFileId!==cleanId(document.fileId)){
          patch.finalArchiveFileId=await copyToStage(deps,env,accessToken,sourceFileId,archive.folderId,document.fileName||document.title);
        } else if(sourceFileId){
          patch.finalArchiveFileId=await copyToStage(deps,env,accessToken,sourceFileId,archive.folderId,document.fileName||document.title);
        }
      }
      const createdStageFiles=[patch.signedArchiveFileId,patch.finalArchiveFileId].filter(Boolean);
      try {
        await commitDocumentAndAudit(deps,env,claims,documentId,patch,"TRANSITIONED",{from:document.status,to:target});
      } catch(error) {
        const rollbackFailures=[];
        for(const fileId of createdStageFiles) {
          try { await deleteDriveFile(deps,env,accessToken,fileId); }
          catch(rollbackError) { rollbackFailures.push(rollbackError?.message||String(rollbackError)); }
        }
        const rollbackStatus=rollbackFailures.length?"FAILED":"SUCCEEDED";
        let failureAuditStatus="NOT_CONFIGURED";
        try {
          if(typeof deps.recordLifecycleFailure==="function") {
            await deps.recordLifecycleFailure(env,claims,documentId,"TRANSITION",{failureReason:error?.message||String(error),targetStage:target,createdStageFiles:createdStageFiles.join(","),rollbackStatus,rollbackError:rollbackFailures.join("; ")});
            failureAuditStatus="RECORDED";
          }
        } catch(auditError) {
          failureAuditStatus="FAILED";
          console.error(JSON.stringify({event:"DOCUMENT_LIFECYCLE_FAILURE_AUDIT_FAILED",documentId,action:"TRANSITION",targetStage:target,rollbackStatus,error:auditError?.message||String(auditError)}));
        }
        if(rollbackFailures.length)throw new Error("Document transition failed and storage rollback was incomplete; failure audit "+failureAuditStatus+": "+rollbackFailures.join("; "));
        if(failureAuditStatus==="FAILED")throw new Error("Document transition failed and storage rollback succeeded; failure audit could not be persisted: "+(error?.message||String(error)));
        throw error;
      }
      if(target==="FINAL_ARCHIVE"&&patch.finalArchiveFileId)patch.finalArchiveFileWebViewLink="https://drive.google.com/file/d/"+encodeURIComponent(patch.finalArchiveFileId)+"/view";
      const transitionedDocument={...document,...patch,documentId};
      const tracking=target==="FINAL_ARCHIVE"
        ?await syncDocumentGovernanceArchive(deps,env,claims,identity,transitionedDocument,"FINAL_ARCHIVED")
        :["PENDING_SIGNATURE","POST_SIGNATURE"].includes(target)
          ?await syncDocumentGovernanceArchive(deps,env,claims,identity,transitionedDocument,target)
          :null;
      return deps.json({ok:true,documentId,status:target,archivePath:archive.archivePath,archiveFolderId:archive.folderId,...patch,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/signature-complete"&&method==="POST"){
      const data=await request.json();const documentId=cleanId(data.documentId);const envelopeId=cleanId(data.envelopeId);
      if(!documentId||!envelopeId)return deps.json({ok:false,error:"Document ID and signature envelope ID are required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);if(!document)return deps.json({ok:false,error:"Document registry record was not found."},404,deps.corsHeaders(request));
      const access=canRead(identity,document);if(!access.allowed)return deps.json({ok:false,error:access.reason},403,deps.corsHeaders(request));
      if(document.status==="SIGNED"&&clean(document.signatureEnvelopeId)===envelopeId){
        const tracking=await syncDocumentGovernanceArchive(deps,env,claims,identity,{...document,documentId},"SIGNED");
        return deps.json({ok:true,documentId,status:"SIGNED",envelopeId,signedSourceFileId:document.signedSourceFileId||null,signatureAssurance:document.signatureAssurance,alreadyCompleted:true,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
      }
      if(document.status!=="PENDING_SIGNATURE")return deps.json({ok:false,error:"The document is not awaiting signature."},409,deps.corsHeaders(request));
      const adminToken=await requireFirestoreAdminToken(deps,env);
      const firebaseEnvelopeRaw=await deps.getFirestoreDocument(env,"signatureEnvelopes/"+envelopeId,adminToken);
      const firebaseEnvelope=deps.firestoreDocumentToPlain(firebaseEnvelopeRaw);
      if(!firebaseEnvelope)return deps.json({ok:false,error:"The Firebase Signature Portal envelope was not found."},404,deps.corsHeaders(request));
      const gatewayEnvelopeId=clean(firebaseEnvelope.gatewayEnvelopeId);
      let verification=null,signedFileId="",lastSignedByUid="",signatureAssurance="ELECTRONIC_UNVERIFIED",signedAt=firebaseEnvelope.completedAt||firebaseEnvelope.lastSignedAt||nowIso();
      if(gatewayEnvelopeId){
        if(typeof deps.verifyCanonicalSignatureEnvelope!=="function")return deps.json({ok:false,error:"Canonical Gateway signature verification is not configured."},503,deps.corsHeaders(request));
        verification=await deps.verifyCanonicalSignatureEnvelope(env,gatewayEnvelopeId);
        if(!verification?.ok)return deps.json({ok:false,error:verification?.error||"Canonical Gateway signature verification failed."},409,deps.corsHeaders(request));
        const canonical=verification.envelope;
        if(clean(canonical.externalReference)!==envelopeId||clean(canonical.documentId)!==documentId)return deps.json({ok:false,error:"The canonical Gateway envelope does not belong to this document and Signature Portal envelope."},403,deps.corsHeaders(request));
        if(clean(canonical.status)!=="Completed"||clean(canonical.completion?.finalHash)!==verification.finalHash)return deps.json({ok:false,error:"The canonical Gateway envelope is not verifiably completed."},409,deps.corsHeaders(request));
        signedFileId=clean(canonical.completion?.primaryStorageId);
        lastSignedByUid=clean(verification.lastSignedByUid);
        if(!lastSignedByUid||!canonical.signers.some(s=>s.uid===lastSignedByUid&&s.status==="Signed"))return deps.json({ok:false,error:"The canonical completion record does not identify a required signer."},409,deps.corsHeaders(request));
        signatureAssurance="CRYPTOGRAPHICALLY_VERIFIED";
        signedAt=canonical.completion.completedAt||signedAt;
      }else{
        const recipients=Array.isArray(firebaseEnvelope.recipients)?firebaseEnvelope.recipients:[];
        lastSignedByUid=clean(firebaseEnvelope.lastSignedByUid);
        if(clean(firebaseEnvelope.status)!=="Completed"||!lastSignedByUid||!recipients.some(s=>clean(s.uid)===lastSignedByUid&&(clean(s.status)==="Signed"||s.completedAt||s.signedAt))){
          return deps.json({ok:false,error:"The Firebase-only envelope is not completed with an identifiable signed participant."},409,deps.corsHeaders(request));
        }
        signedFileId=fileIdFromUrl(firebaseEnvelope.signedDocumentUrl||firebaseEnvelope.ownerCompletedDocumentUrl);
      }
      const patch={status:"SIGNED",signatureStatus:"COMPLETED",signatureEnvelopeId:envelopeId,signatureAssurance,signedAt,signedByUid:lastSignedByUid,signedDocumentUrl:firebaseEnvelope.signedDocumentUrl||null,signedSourceFileId:signedFileId||null,updatedAt:nowIso()};
      if(signatureAssurance==="CRYPTOGRAPHICALLY_VERIFIED"){
        patch.finalSignedPdfSha256=verification.finalHash;
        patch.cryptographicEvidenceIds=verification.envelope.completion.cryptographicEvidenceIds;
      }
      await commitDocumentAndAudit(deps,env,claims,documentId,patch,"SIGNATURE_COMPLETED",{envelopeId,signatureAssurance});
      await deps.updateFirestoreDocument(env,"signatureEnvelopes/"+envelopeId,adminToken,firestoreFields({signatureAssurance}),["signatureAssurance"]);
      const tracking=await syncDocumentGovernanceArchive(deps,env,claims,identity,{...document,...patch,documentId},"SIGNED");
      return deps.json({ok:true,documentId,status:"SIGNED",envelopeId,signedSourceFileId:signedFileId||null,signatureAssurance,requestTracking:tracking?{id:tracking.id,status:tracking.status,archiveStatus:tracking.archiveStatus,progressStage:tracking.progressStage,progressLabel:tracking.progressLabel}:null},200,deps.corsHeaders(request));
    }

    if(pathname==="/api/document-lifecycle/share"&&method==="POST"){
      const data=await request.json();const documentId=cleanId(data.documentId);const targetUid=cleanId(data.targetUid);
      if(!documentId||!targetUid)return deps.json({ok:false,error:"Document ID and target user UID are required."},400,deps.corsHeaders(request));
      const document=await getPlainDocument(deps,env,claims,documentId);if(!document)return deps.json({ok:false,error:"Document registry record was not found."},404,deps.corsHeaders(request));
      if(identity.actorType!=="ADMINISTRATOR"&&document.ownerUid!==identity.uid)return deps.json({ok:false,error:"Only the document owner or an administrator may share a document."},403,deps.corsHeaders(request));
      const authorizedUids=[...new Set([...(Array.isArray(document.authorizedUids)?document.authorizedUids:[]),targetUid])];
      await commitDocumentAndAudit(deps,env,claims,documentId,{authorizedUids,updatedAt:nowIso()},"SHARED",{targetUid});
      return deps.json({ok:true,documentId,authorizedUids},200,deps.corsHeaders(request));
    }

    return null;
  };
}
