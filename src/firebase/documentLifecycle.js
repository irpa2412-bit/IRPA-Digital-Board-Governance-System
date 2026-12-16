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
async function post(path,payload={}){
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const token=await getIdToken(auth.currentUser);
 let accessSession="";
 try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const gateway=getGatewayUrl(),endpoint=gateway+path;
 let response;
 try{
  response=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(accessSession?{"x-irpa-access-session":accessSession}:{})},body:JSON.stringify(payload)});
 }catch(error){
  const diagnostic=error?.name==="TypeError"?"The browser could not reach the IRPA Gateway. This is usually a network, DNS, TLS, or CORS failure; check the Gateway health endpoint and the allowed frontend origin.":"The IRPA Gateway request failed before an HTTP response was received.";
  const failure=new Error(diagnostic+" Endpoint: "+endpoint);
  failure.code="GATEWAY_FETCH_FAILED";failure.endpoint=endpoint;failure.causeName=String(error?.name||"Error");
  throw failure;
 }
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false){
  const failure=new Error(data.error||("Document lifecycle Gateway returned HTTP "+response.status+"."));
  failure.code=data.code||"DOCUMENT_LIFECYCLE_HTTP_ERROR";failure.httpStatus=response.status;failure.endpoint=endpoint;
  throw failure;
 }
 return data;
}
function base64(bytes){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return btoa(binary);}
export async function listLifecycleDocuments(){return post("/api/document-lifecycle/list",{});}
export async function getLifecycleDocument(documentId){return post("/api/document-lifecycle/get",{documentId});}
export async function uploadLifecycleDocument({file,title,documentType,archiveCategory,classification,version="1.0",recordOrigin,parentDocumentId}={}){if(!file)throw new Error("Select a document file.");const bytes=new Uint8Array(await file.arrayBuffer());return post("/api/document-lifecycle/upload",{fileName:file.name,contentType:file.type||"application/octet-stream",base64:base64(bytes),title,documentType,archiveCategory,classification,version,recordOrigin:resolveRecordOrigin(recordOrigin),parentDocumentId:parentDocumentId||undefined});}
export async function downloadLifecycleDocument(documentId,fileId){const result=await post("/api/document-lifecycle/download",{documentId,fileId});const binary=atob(result.base64||"");const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return{...result,bytes};}
export async function transitionLifecycleDocument(documentId,targetStage,extra={}){return post("/api/document-lifecycle/transition",{documentId,targetStage,...extra});}
export async function completeLifecycleSignature(documentId,envelopeId){return post("/api/document-lifecycle/signature-complete",{documentId,envelopeId});}
export async function shareLifecycleDocument(documentId,targetUid){return post("/api/document-lifecycle/share",{documentId,targetUid});}

export async function hideLifecyclePdfFromProfile(documentId){return post("/api/document-lifecycle/profile-hide",{documentId});}



export async function createDocumentRequest(documentType,details){return post("/api/document-governance/requests",{documentType,details});}
export async function listDocumentGovernanceTasks(){return post("/api/document-governance/my-tasks",{});}
export async function assignDocumentGovernanceRequest(requestId){return post("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/assign",{});}
export async function decideDocumentGovernanceRequest(requestId,decision,reason){return post("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/decision",{decision,reason});}
export async function resubmitDocumentGovernanceRequest(requestId,details){return post("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/resubmit",{details});}

export async function issueIrpaDocument(documentType,fields,canaryDocumentId,requestId){
 return post("/api/document-lifecycle/issue",{documentType,fields,...(canaryDocumentId?{canaryDocumentId}:{}),...(requestId?{requestId}:{})});
}

export async function attachIssuedIrpaDocumentPdf(documentId,bytes){
 return post("/api/document-lifecycle/attach-issued-pdf",{documentId,base64:base64(bytes)});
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
export async function reconcileCashReceiptDocument(documentId,note){
 return post("/api/document-lifecycle/reconcile-cash-receipt",{documentId,note});
}

export async function getDocumentIssuanceModuleStatus(){
 const response=await fetch(getGatewayUrl()+"/health",{cache:"no-store"});
 if(!response.ok)return false;
 const health=await response.json().catch(()=>({}));
 return health.documentIssuanceModuleEnabled===true;
}
