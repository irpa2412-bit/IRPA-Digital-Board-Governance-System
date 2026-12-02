import {getIdToken} from "firebase/auth";
import {auth} from "./config";
import {getGoogleDriveGatewayUrl} from "./gatewayUrl";

const gatewayUrl=getGoogleDriveGatewayUrl();
async function gatewayPost(path,payload){
 if(!gatewayUrl)throw new Error("Google Drive gateway is not configured.");
 if(!auth.currentUser)throw new Error("Authentication is required.");
 const token=await getIdToken(auth.currentUser);
 const response=await fetch(gatewayUrl+path,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(payload)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.ok===false)throw new Error(data.error||"Google Drive gateway request failed.");
 return data;
}
export async function provisionAdministrativePersonnelArchive({recordType,recordId,subjectUid,subjectEmail,displayName,registrationNumber}={}){
 const result=await gatewayPost("/api/personnel-archive/provision",{recordType,recordId,subjectUid,subjectEmail,displayName,registrationNumber});
 if(!result.folderId||result.recordType!==recordType||result.recordId!==recordId)throw new Error("The restricted personnel archive could not be verified.");
 return result;
}
export async function downloadAdministrativePersonnelDocument({profileId,documentId,fileId}={}){
 if(!profileId||!documentId||!fileId)throw new Error("Administrative profile, document and Drive file references are required.");
 const result=await gatewayPost("/api/download",{personnelProfileId:profileId,personnelDocumentId:documentId,fileId});
 if(!result.base64||!result.fileName)throw new Error("The restricted personnel archive did not return a verified file.");
 return result;
}
