import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const gateway=source("src/index.js");
const verifier=source("src/signingAuthorityVerification.mjs");
const visibility=source("src/signatureWorkflowVisibility.mjs");
const distribution=source("src/signatureDistribution.mjs");
const mirror=source("src/signatureMirror.mjs");
const storage=source("src/esignContext.mjs");
const platform=readFileSync(new URL("../../src/firebase/signaturePlatform.js",import.meta.url),"utf8");
const draftStart=gateway.indexOf("async function saveSignatureWorkflowDraftRoute");
const draftEnd=gateway.indexOf("\nasync function ",draftStart+1);
const draftRoute=gateway.slice(draftStart,draftEnd);
const listStart=gateway.indexOf("async function getSignatureWorkflowListRoute");
const listEnd=gateway.indexOf("\nasync function ",listStart+1);
const listRoute=gateway.slice(listStart,listEnd);
const viewStart=gateway.indexOf("async function getSignatureWorkflowViewRoute");
const viewEnd=gateway.indexOf("\nasync function ",viewStart+1);
const viewRoute=gateway.slice(viewStart,viewEnd);

test("the selected access-authority session reaches draft, list, view and My Documents requests",()=>{
 assert.match(platform,/selectedAccessAuthorityHeader\(\)/);\n assert.match(platform,/installGatewayAuthoritySessionFetch/);\n assert.match(platform,/window\.fetch=async\(input,init=\{\}\)/);
 assert.match(platform,/x-irpa-access-session/);
 assert.match(platform,/api\/signature\/my-documents/);
 assert.match(draftRoute,/resolveSignatureOfficeContext\(request,env,claims,adminToken\)/);
 assert.match(listRoute,/resolveSignatureOfficeContext\(request,env,claims,token\)/);
 assert.match(viewRoute,/resolveSignatureOfficeContext\(request,env,claims,token\)/);
});

test("draft ownership uses the verified appointment profile while preserving the authenticated actor separately",()=>{
 assert.match(verifier,/authoritySourceRecordId:match\.id/);
 assert.match(verifier,/authorityDisplayName/);
 assert.match(verifier,/authorityAppointmentTitle/);
 assert.match(draftRoute,/ownerUid:uid/);
 assert.match(draftRoute,/ownerProfileId:officeAttribution\.ownerProfileId/);
 assert.match(draftRoute,/ownerName:officeAttribution\.ownerName/);
 assert.match(draftRoute,/ownerTitle:officeAttribution\.ownerTitle/);
 assert.match(draftRoute,/ownerAttributionRuleVersion:officeAttribution\.ownerAttributionRuleVersion/);
 assert.match(gateway,/profileDriveFolders\//);
 assert.match(gateway,/resolveOfficeProfileId/);
});

test("My Documents is profile-scoped for office-owned copies and retains separate signer-copy access",()=>{
 assert.match(gateway,/getSignatureOfficeDocumentsRoute/);
 assert.match(gateway,/pathname === "\/api\/signature\/my-documents" && request\.method === "GET"/);
 assert.match(gateway,/listFirestoreDocumentsByFieldPaged\(env,"signatures","profileId"/);
 assert.match(gateway,/listFirestoreDocumentsByFieldPaged\(env,"signatures","signerUid"/);
 assert.match(gateway,/data\.ownerProfileId\|\|data\.profileId/);
 assert.match(gateway,/officeDocumentReadAllowed/);
 assert.match(gateway,/data\.signerUid\|\|""\)===actorUid/);
 assert.match(platform,/api\/signature\/my-documents/);
 assert.match(platform,/copyRole!=="OfficeOwner"/);
});

test("owner-copy delivery targets the mapped profile folder and never creates an owner UID copy",()=>{
 assert.match(distribution,/add\(ownerProfileId\|\|ownerActorUid,"owner-copy",null,ownerProfileId\?"profile":"uid"\)/);
 assert.match(distribution,/storageOptions\.parentFolderId=ownerProfileFolderId/);
 assert.match(distribution,/recipientProfileId/);
 assert.match(distribution,/signer\.uid\)===ownerActorUid/);
 assert.match(storage,/parentFolderId/);
 assert.match(storage,/await driveFolder/);
 assert.match(mirror,/ownerProfileId:ownerProfileId\|\|null/);
 assert.match(mirror,/copyRole:signerIsOfficeOwner\?"OfficeOwner"/);
});

test("Administrator role and email matching cannot bypass office-profile ownership or confidentiality",()=>{
 assert.match(visibility,/officeDocumentReadAllowed/);
 assert.match(visibility,/if \(!officeOwned&&\(isAdmin === true/);
 assert.match(visibility,/const matchingRecipient = officeOwned\?null/);
 assert.match(gateway,/readableConfidentialityLevels/);
 assert.match(gateway,/designatedL3/);
 assert.doesNotMatch(draftRoute, /["'][^"'\n]+@[^"'\n]+["']/);
 assert.doesNotMatch(listRoute, /["'][^"'\n]+@[^"'\n]+["']/);
 assert.doesNotMatch(viewRoute, /["'][^"'\n]+@[^"'\n]+["']/);
});
