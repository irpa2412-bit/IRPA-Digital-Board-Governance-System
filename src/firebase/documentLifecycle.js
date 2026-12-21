import { getIdToken } from "firebase/auth";
import { auth } from "./config";
import { getGoogleDriveGatewayUrl, getTrialGoogleDriveGatewayUrl } from "./gatewayUrl";

// Both Trial/Test and Actual records use the gateway selected for this build; staging remains isolated.
function getGatewayUrl(){
 let environment="";
 try{environment=window.sessionStorage.getItem("irpaDataEnvironment")||""}catch{}
 if(environment==="TRIAL")return getTrialGoogleDriveGatewayUrl();
 if(environment==="ACTUAL")return getGoogleDriveGatewayUrl();
 throw new Error("Choose Trial/Test or Actual Institutional Records in the Data Environment Gate before using Documents.");
}
function resolveRecordOrigin(value){
 const explicit=String(value||"").trim().toUpperCase();
 if(explicit==="TRIAL"||explicit==="PRODUCTION")return explicit;
 try{return window.sessionStorage.getItem("irpaDataEnvironment")==="TRIAL"?"TRIAL":"PRODUCTION"}catch{return "PRODUCTION"}
}
async function post(path,payload={}){if(!auth.currentUser)throw new Error("Authentication is required.");const token=await getIdToken(auth.currentUser);let accessSession="";try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}const response=await fetch(getGatewayUrl()+path,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(accessSession?{"x-irpa-access-session":accessSession}:{})},body:JSON.stringify(payload)});const data=await response.json().catch(()=>({}));if(!response.ok||data.ok===false)throw new Error(data.error||"Document lifecycle gateway request failed.");return data;}
async function postProduction(path,payload={}){
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const token=await getIdToken(auth.currentUser);let accessSession="";
 try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const response=await fetch(getGoogleDriveGatewayUrl()+path,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(accessSession?{"x-irpa-access-session":accessSession}:{})},body:JSON.stringify(payload)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false)throw new Error(data.error||"Profile storage gateway request failed.");
 return data;
}
async function getProduction(path){
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const token=await getIdToken(auth.currentUser);let accessSession="";
 try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const response=await fetch(getGoogleDriveGatewayUrl()+path,{method:"GET",headers:{Authorization:"Bearer "+token,...(accessSession?{"x-irpa-access-session":accessSession}:{})},cache:"no-store"});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false)throw new Error(data.error||"Profile storage gateway request failed.");
 return data;
}
function base64(bytes){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return btoa(binary);}
export async function listLifecycleDocuments(){return post("/api/document-lifecycle/list",{});}
export async function getLifecycleDocument(documentId){return post("/api/document-lifecycle/get",{documentId});}
export async function uploadLifecycleDocument({file,contentType:requestedContentType,title,documentType,archiveCategory,classification,version="1.0",recordOrigin,parentDocumentId}={}){if(!file)throw new Error("Select a document file.");const bytes=new Uint8Array(await file.arrayBuffer());const contentType=requestedContentType||file.type||"application/octet-stream";return post("/api/document-lifecycle/upload",{fileName:file.name,contentType,base64:base64(bytes),title,documentType,archiveCategory,classification,version,recordOrigin:resolveRecordOrigin(recordOrigin),parentDocumentId:parentDocumentId||undefined});}
export async function downloadLifecycleDocument(documentId,fileId){const result=await post("/api/document-lifecycle/download",{documentId,fileId});const binary=atob(result.base64||"");const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return{...result,bytes};}
export async function transitionLifecycleDocument(documentId,targetStage,extra={}){return post("/api/document-lifecycle/transition",{documentId,targetStage,...extra});}
export async function completeLifecycleSignature(documentId,envelopeId){return post("/api/document-lifecycle/signature-complete",{documentId,envelopeId});}
export async function shareLifecycleDocument(documentId,targetUid){return post("/api/document-lifecycle/share",{documentId,targetUid});}

export async function hideLifecyclePdfFromProfile(documentId){return post("/api/document-lifecycle/profile-hide",{documentId});}




async function getGovernance(path){
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const token=await getIdToken(auth.currentUser);let accessSession="";
 try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const response=await fetch(getGatewayUrl()+path,{method:"GET",headers:{Authorization:"Bearer "+token,...(accessSession?{"x-irpa-access-session":accessSession}:{})},cache:"no-store"});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false)throw new Error(data.error||"Document Governance request failed.");
 return data;
}
export async function listDocumentAuthorisers(documentType){
 return getGovernance("/api/document-governance/authorisers?documentType="+encodeURIComponent(documentType));
}
export async function createDocumentAuthorisationRequest({documentType,authorisingOfficerUid,details}){
 return post("/api/document-governance/requests",{documentType,authorisingOfficerUid,details});
}
export async function getDocumentAuthorisationRequest(requestId){
 return getGovernance("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/timeline");
}
export async function listDocumentAuthorisationTasks(){
 return getGovernance("/api/document-governance/my-tasks");
}
export async function listMyDocumentAuthorisationRequests(){
 return getGovernance("/api/document-governance/my-requests");
}
export async function decideDocumentAuthorisationRequest(requestId,decision,reason=""){
 const action=decision==="REJECTED"?"reject":"approve";
 return post("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/"+action,{reason});
}

export async function issueIrpaDocument(documentType,fields,canaryDocumentId,requestId){
 return post("/api/document-lifecycle/issue",{documentType,fields,...(canaryDocumentId?{canaryDocumentId}:{}),...(requestId?{requestId}:{})});
}

export async function attachIssuedIrpaDocumentPdf(documentId,bytes,workbookBytes){
 return post("/api/document-lifecycle/attach-issued-pdf",{documentId,base64:base64(bytes),...(workbookBytes?{workbookBase64:base64(new Uint8Array(workbookBytes))}:{})});
}

export async function approveIssuedIrpaDocument(documentId){
 return post("/api/document-lifecycle/approve-issued",{documentId});
}
export async function voidIssuedIrpaDocument(documentId,reason){
 return post("/api/document-lifecycle/void-issued",{documentId,reason});
}
export async function listIssuedIrpaDocumentRegister(){
 return post("/api/document-lifecycle/issued-register",{});
}
export async function listCashReceiptReconciliationQueue(){
 return post("/api/document-lifecycle/cash-receipt-reconciliation-queue",{});
}
export async function reconcileCashReceipt(documentId,note){
 return post("/api/document-lifecycle/reconcile-cash-receipt",{documentId,note});
}

export async function getDocumentIssuanceModuleStatus(){
 // Read-only feature discovery must work before data entry; all data routes still fail closed until the environment gate is declared.
 const response=await fetch(getGoogleDriveGatewayUrl()+"/health",{cache:"no-store"});
 if(!response.ok)return false;
 const health=await response.json().catch(()=>({}));
 return health.documentIssuanceModuleEnabled===true;
}

feat/profile-storage-manager-documents-20261221
export async function getProfileStorageOverview(){return postProduction("/api/document-lifecycle/storage/overview",{});}
export async function deleteProfileStorageFiles(items,reason){return postProduction("/api/document-lifecycle/storage/delete",{items,reason});}
export async function requestProfileStorageDeletionAuthorization({documentId,fileId,fileName,sizeBytes,sha256,reason,recordOrigin}){
 const result=await getProduction("/api/document-governance/authorisers?documentType=PROFILE_STORAGE_DELETION_AUTHORIZATION");
 const authoriser=(result.authorisers||[]).find(person=>String(person.authorityRole||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector");
 if(!authoriser)throw new Error("No active Executive Director is available to authorise this storage deletion.");
 const created=await postProduction("/api/document-governance/requests",{documentType:"PROFILE_STORAGE_DELETION_AUTHORIZATION",authorisingOfficerUid:authoriser.uid,
  details:{documentId,fileId,fileName,sizeBytes,sha256:sha256||"",reason,recordOrigin:recordOrigin||"PRODUCTION"}});
 const request=created.request||created;
 await postProduction("/api/document-lifecycle/storage/link-request",{requestId:request.id,documentId,fileId,reason});
 return {...created,requestId:request.id};
}
export async function linkProfileStorageDeletionRequest({requestId,documentId,fileId,reason}){
 return postProduction("/api/document-lifecycle/storage/link-request",{requestId,documentId,fileId,reason});
}
export async function getProfileStorageDeletionRequest(requestId){return getProduction("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/timeline");}
export async function uploadProfileStorageAuthorizationDocument({requestId,documentId,fileId,reason,file}){
 if(!file)throw new Error("Select the authorization PDF signed by the Director of Internal Oversight.");
 const bytes=new Uint8Array(await file.arrayBuffer());
 return postProduction("/api/document-lifecycle/storage/authorization-upload",{requestId,documentId,fileId,reason,fileName:file.name,contentType:file.type||"application/pdf",base64:base64(bytes)});

export async function getDocumentsStorageManagerStatus(){
 return getGovernance("/api/document-lifecycle/storage/status");
}
export async function listDocumentsStorage(){
 return post("/api/document-lifecycle/storage/list",{});
}
export async function previewDocumentsStorageDeletion({items,reason,authorizationWorkflowId=""}={}){
 return post("/api/document-lifecycle/storage/preview-delete",{items,reason,authorizationWorkflowId});
}
export async function deleteDocumentsStorageItems({items,reason,authorizationWorkflowId=""}={}){
 return post("/api/document-lifecycle/storage/delete",{items,reason,authorizationWorkflowId});
main
}
