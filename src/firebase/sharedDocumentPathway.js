import { getIdToken } from "firebase/auth";
import { auth } from "./config";
import { getGoogleDriveGatewayUrl, getTrialGoogleDriveGatewayUrl } from "./gatewayUrl";
import { listLifecycleDocuments,uploadLifecycleDocument,downloadLifecycleDocument,transitionLifecycleDocument } from "./documentLifecycle";

function gateway() {
  let environment = "";
  try { environment = window.sessionStorage.getItem("irpaDataEnvironment") || ""; } catch {}
  if (environment === "TRIAL") return getTrialGoogleDriveGatewayUrl();
  if (environment === "ACTUAL") return getGoogleDriveGatewayUrl();
  throw new Error("Choose Trial/Test or Actual Institutional Records in the Data Environment Gate before using Documents.");
}
async function post(path, payload={}) {
  if (!auth.currentUser) throw new Error("Authentication is required.");
  const token = await getIdToken(auth.currentUser);
  const response = await fetch(gateway()+path,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const result = await response.json().catch(()=>({}));
  if (!response.ok || result.ok === false) {
    const error = new Error(result.error || "Shared document operation failed.");
    error.code = result.code || "SHARED_DOCUMENT_PATHWAY_FAILED";
    error.requestId = result.requestId || "";
    error.status = response.status;
    throw error;
  }
  return result;
}
function base64(bytes) {
  let binary="";
  for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
  return btoa(binary);
}
function legacyRead(documentId,mode) {
  return downloadLifecycleDocument(documentId).then(result=>({
    ...result,base64:base64(result.bytes),mode,fileName:result.fileName||"document.pdf",
    sha256:result.sha256||result.hash||""
  }));
}
export async function uploadSharedDocument({file,title,documentType,archiveCategory,classification,fixture=false,environment="TRIAL"}={}) {
  if(!file) throw new Error("Select a PDF file.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  try {
    return await post("/api/shared-documents/upload",{fileName:file.name,contentType:file.type||"application/octet-stream",base64:base64(bytes),title,documentType,archiveCategory,classification,fixture,environment});
  } catch(error) {
    if(error.status!==404) throw error;
    const fallback=await uploadLifecycleDocument({file,title,documentType,archiveCategory,classification});
    return {...fallback,fallback:true,status:fallback.status||"WORKING"};
  }
}
export async function listSharedDocuments() {
  try { return await post("/api/shared-documents/list",{}); }
  catch(error) { if(error.status!==404) throw error; return {...await listLifecycleDocuments(),fallback:true}; }
}
export async function openSharedDocument(documentId) {
  try { return await post("/api/shared-documents/open",{documentId}); }
  catch(error) { if(error.status!==404) throw error; return legacyRead(documentId,"inline"); }
}
export async function downloadSharedDocument(documentId) {
  try { return await post("/api/shared-documents/download",{documentId}); }
  catch(error) { if(error.status!==404) throw error; return legacyRead(documentId,"download"); }
}
export async function sendSharedDocumentToSignature(documentId) {
  try { return await post("/api/shared-documents/send-to-signature",{documentId}); }
  catch(error) {
    if(error.status!==404) throw error;
    await transitionLifecycleDocument(documentId,"PENDING_SIGNATURE");
    return {ok:true,documentId,signaturePortalPath:"/signature",fallback:true};
  }
}
