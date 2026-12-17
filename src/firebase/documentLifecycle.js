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
const documentReadCache=new Map();
function documentReadCacheKey(name,suffix=""){
 let uid=auth.currentUser?.uid||"anonymous",authority="",environment="";
 try{authority=window.sessionStorage.getItem("irpaActiveAccessAuthority")||"";environment=window.sessionStorage.getItem("irpaDataEnvironment")||""}catch{}
 return [uid,authority,environment,name,suffix].join("|");
}
async function cachedDocumentRead(name,suffix,loader,{signal,force=false,ttlMs=6000}={}){
 const now=Date.now();
 for(const [key,value] of documentReadCache)if(value.expiresAt<=now)documentReadCache.delete(key);
 const key=documentReadCacheKey(name,suffix),cached=documentReadCache.get(key);
 if(!force&&cached&&cached.expiresAt>now)return cached.value;
 const value=await loader();
 if(!signal?.aborted&&value!==false)documentReadCache.set(key,{name,value,expiresAt:Date.now()+ttlMs});
 return value;
}
function invalidateDocumentReadCache(...names){
 for(const [key,value] of documentReadCache)if(names.includes(value.name))documentReadCache.delete(key);
}
function resolveRecordOrigin(value){
 const explicit=String(value||"").trim().toUpperCase();
 if(explicit==="TRIAL"||explicit==="PRODUCTION")return explicit;
 try{return window.sessionStorage.getItem("irpaDataEnvironment")==="TRIAL"?"TRIAL":"PRODUCTION"}catch{return "PRODUCTION"}
}
async function post(path,payload={},options={}){
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const user=auth.currentUser;let token=await getIdToken(user),accessSession="";
 try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const url=getGatewayUrl()+path;
 const requestOptions=()=>({method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(accessSession?{"x-irpa-access-session":accessSession}:{})},body:JSON.stringify(payload),signal:options.signal});
 let response=await fetch(url,requestOptions());
 if((response.status===401||response.status===403)&&!options.signal?.aborted){token=await getIdToken(user,true);response=await fetch(url,requestOptions());}
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false)throw new Error(data.error||"Document lifecycle gateway request failed.");
 return data;
}
function base64(bytes){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return btoa(binary);}
export async function listLifecycleDocuments({signal,force=false}={}){return cachedDocumentRead("lifecycleDocuments","",()=>post("/api/document-lifecycle/list",{}, {signal}),{signal,force,ttlMs:5000});}
export async function getLifecycleDocument(documentId){return post("/api/document-lifecycle/get",{documentId});}
export async function uploadLifecycleDocument({file,contentType:requestedContentType,title,documentType,archiveCategory,classification,version="1.0",recordOrigin,parentDocumentId}={}){if(!file)throw new Error("Select a document file.");const bytes=new Uint8Array(await file.arrayBuffer());const contentType=requestedContentType||file.type||"application/octet-stream";const result=await post("/api/document-lifecycle/upload",{fileName:file.name,contentType,base64:base64(bytes),title,documentType,archiveCategory,classification,version,recordOrigin:resolveRecordOrigin(recordOrigin),parentDocumentId:parentDocumentId||undefined});invalidateDocumentReadCache("lifecycleDocuments");return result;}
export async function downloadLifecycleDocument(documentId,fileId,{signal}={}){const result=await post("/api/document-lifecycle/download",{documentId,fileId},{signal});const binary=atob(result.base64||"");const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return{...result,bytes};}
export async function transitionLifecycleDocument(documentId,targetStage,extra={}){const result=await post("/api/document-lifecycle/transition",{documentId,targetStage,...extra});invalidateDocumentReadCache("lifecycleDocuments");return result;}
export async function completeLifecycleSignature(documentId,envelopeId){const result=await post("/api/document-lifecycle/signature-complete",{documentId,envelopeId});invalidateDocumentReadCache("lifecycleDocuments");return result;}
export async function shareLifecycleDocument(documentId,targetUid){const result=await post("/api/document-lifecycle/share",{documentId,targetUid});invalidateDocumentReadCache("lifecycleDocuments");return result;}

export async function hideLifecyclePdfFromProfile(documentId){const result=await post("/api/document-lifecycle/profile-hide",{documentId});invalidateDocumentReadCache("lifecycleDocuments");return result;}




async function getGovernance(path,{signal}={}){
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const user=auth.currentUser;let token=await getIdToken(user),accessSession="";
 try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const url=getGatewayUrl()+path;
 const requestOptions=()=>({method:"GET",headers:{Authorization:"Bearer "+token,...(accessSession?{"x-irpa-access-session":accessSession}:{})},cache:"no-store",signal});
 let response=await fetch(url,requestOptions());
 if((response.status===401||response.status===403)&&!signal?.aborted){token=await getIdToken(user,true);response=await fetch(url,requestOptions());}
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false)throw new Error(data.error||"Document Governance request failed.");
 return data;
}
export async function listDocumentAuthorisers(documentType,{signal,force=false}={}){return cachedDocumentRead("documentAuthorisers",documentType,()=>getGovernance("/api/document-governance/authorisers?documentType="+encodeURIComponent(documentType),{signal}),{signal,force,ttlMs:10000});}
export async function createDocumentAuthorisationRequest({documentType,authorisingOfficerUid,details}){const result=await post("/api/document-governance/requests",{documentType,authorisingOfficerUid,details});invalidateDocumentReadCache("governanceTasks");return result;}
export async function getDocumentAuthorisationRequest(requestId,{signal}={}){return getGovernance("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/timeline",{signal});}
export async function listDocumentAuthorisationTasks({signal,force=false}={}){return cachedDocumentRead("governanceTasks","",()=>getGovernance("/api/document-governance/my-tasks",{signal}),{signal,force,ttlMs:5000});}
export async function decideDocumentAuthorisationRequest(requestId,decision,reason=""){const action=decision==="REJECTED"?"reject":"approve";const result=await post("/api/document-governance/requests/"+encodeURIComponent(requestId)+"/"+action,{reason});invalidateDocumentReadCache("governanceTasks");return result;}

export async function issueIrpaDocument(documentType,fields,canaryDocumentId,requestId){const result=await post("/api/document-lifecycle/issue",{documentType,fields,...(canaryDocumentId?{canaryDocumentId}:{}),...(requestId?{requestId}:{})});invalidateDocumentReadCache("documentRegister","lifecycleDocuments","cashReceiptQueue");return result;}

export async function attachIssuedIrpaDocumentPdf(documentId,bytes){const result=await post("/api/document-lifecycle/attach-issued-pdf",{documentId,base64:base64(bytes)});invalidateDocumentReadCache("documentRegister","lifecycleDocuments");return result;}

export async function approveIssuedIrpaDocument(documentId){const result=await post("/api/document-lifecycle/approve-issued",{documentId});invalidateDocumentReadCache("documentRegister");return result;}
export async function voidIssuedIrpaDocument(documentId,reason){const result=await post("/api/document-lifecycle/void-issued",{documentId,reason});invalidateDocumentReadCache("documentRegister");return result;}
export async function listIssuedIrpaDocumentRegister({signal,force=false}={}){return cachedDocumentRead("documentRegister","",()=>post("/api/document-lifecycle/issued-register",{}, {signal}),{signal,force,ttlMs:5000});}
export async function listCashReceiptReconciliationQueue({signal,force=false}={}){return cachedDocumentRead("cashReceiptQueue","",()=>post("/api/document-lifecycle/cash-receipt-reconciliation-queue",{}, {signal}),{signal,force,ttlMs:5000});}
export async function reconcileCashReceipt(documentId,note){const result=await post("/api/document-lifecycle/reconcile-cash-receipt",{documentId,note});invalidateDocumentReadCache("cashReceiptQueue","documentRegister");return result;}

export async function getDocumentIssuanceModuleStatus({signal,force=false}={}){return cachedDocumentRead("issuanceModuleStatus","",async()=>{const response=await fetch(getGatewayUrl()+"/health",{cache:"no-store",signal});if(!response.ok)return false;const health=await response.json().catch(()=>({}));return health.documentIssuanceModuleEnabled===true;},{signal,force,ttlMs:15000});}
