import { getIdToken } from "firebase/auth";
import { auth } from "./config";
import { getGoogleDriveGatewayUrl, getTrialGoogleDriveGatewayUrl } from "./gatewayUrl";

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
    throw error;
  }
  return result;
}
function base64(bytes) {
  let binary="";
  for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
  return btoa(binary);
}
export async function uploadSharedDocument({file,title,documentType,archiveCategory,classification,fixture=false,environment="TRIAL"}={}) {
  if(!file) throw new Error("Select a PDF file.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  return post("/api/shared-documents/upload",{fileName:file.name,contentType:file.type||"application/octet-stream",base64:base64(bytes),title,documentType,archiveCategory,classification,fixture,environment});
}
export const listSharedDocuments=()=>post("/api/shared-documents/list",{});
export const openSharedDocument=documentId=>post("/api/shared-documents/open",{documentId});
export const downloadSharedDocument=documentId=>post("/api/shared-documents/download",{documentId});
export const sendSharedDocumentToSignature=documentId=>post("/api/shared-documents/send-to-signature",{documentId});
