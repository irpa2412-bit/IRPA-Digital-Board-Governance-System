import {auth} from "./config";
import {getGoogleDriveGatewayUrl} from "./gatewayUrl";

async function gatewayPost(path,payload){
  const user=auth.currentUser;
  if(!user)throw new Error("Sign in with an authorized institutional account before using the personnel archive.");
  const token=await user.getIdToken();
  const response=await fetch(getGoogleDriveGatewayUrl()+path,{
    method:"POST",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify(payload||{})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok===false)throw new Error(data.error||"The personnel archive Gateway request failed.");
  return data;
}

export async function provisionAdministrativePersonnelArchive({recordType,recordId,subjectUid,subjectEmail,displayName,registrationNumber}={}){
  const result=await gatewayPost("/api/personnel-archive/provision",{recordType,recordId,subjectUid,subjectEmail,displayName,registrationNumber});
  if(!result.folderId||result.recordType!==recordType||result.recordId!==recordId||result.profileOwnerSharing!==false)throw new Error("The restricted personnel archive could not be verified.");
  return result;
}

export async function downloadAdministrativePersonnelDocument({profileId,documentId,fileId}={}){
  if(!profileId||!documentId||!fileId)throw new Error("Administrative profile, document and Drive file references are required.");
  const result=await gatewayPost("/api/download",{personnelProfileId:profileId,personnelDocumentId:documentId,fileId});
  if(!result.base64||!result.fileName)throw new Error("The restricted personnel archive did not return a verified file.");
  return result;
}
