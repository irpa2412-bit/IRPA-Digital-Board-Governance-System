import crypto from "node:crypto";
import fs from "node:fs/promises";

const credentialText = process.env.FIREBASE_SERVICE_ACCOUNT_IRPA_DIGITAL_BOARD_GOVERNANCE;
if (!credentialText) throw new Error("FIREBASE_SERVICE_ACCOUNT_IRPA_DIGITAL_BOARD_GOVERNANCE is unavailable.");
const serviceAccount = JSON.parse(credentialText);
const projectId = serviceAccount.project_id;
if (!projectId || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Firebase service account is incomplete.");

const b64url = value => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = b64url({alg:"RS256",typ:"JWT"}) + "." + b64url({
  iss:serviceAccount.client_email,
  scope:"https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/drive.metadata.readonly",
  aud:"https://oauth2.googleapis.com/token",
  iat:now, exp:now+3600
});
const signer = crypto.createSign("RSA-SHA256");
signer.update(unsigned);
const assertion = unsigned + "." + signer.sign(serviceAccount.private_key,"base64url");
const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
  method:"POST", headers:{"content-type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion})
});
const tokenPayload = await tokenResponse.json();
if (!tokenResponse.ok || !tokenPayload.access_token) throw new Error("Google service-account token exchange failed: HTTP " + tokenResponse.status);
const token = tokenPayload.access_token;
const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
async function get(path) {
  const r=await fetch(base+"/"+path,{headers:{Authorization:"Bearer "+token}});
  if(r.status===404)return null;
  if(!r.ok)throw new Error("Firestore read failed for "+path+": HTTP "+r.status);
  return r.json();
}
async function list(collection) {
  const rows=[]; let pageToken="";
  do {
    const u=new URL(base+"/"+collection);u.searchParams.set("pageSize","1000");
    if(pageToken)u.searchParams.set("pageToken",pageToken);
    const r=await fetch(u,{headers:{Authorization:"Bearer "+token}});
    if(!r.ok)throw new Error("Firestore list failed for "+collection+": HTTP "+r.status);
    const p=await r.json();rows.push(...(p.documents||[]));pageToken=p.nextPageToken||"";
  } while(pageToken);
  return rows;
}
function decode(v) {
  if(!v||typeof v!=="object")return v;
  if("stringValue" in v)return v.stringValue;
  if("booleanValue" in v)return v.booleanValue;
  if("integerValue" in v)return Number(v.integerValue);
  if("doubleValue" in v)return v.doubleValue;
  if("timestampValue" in v)return v.timestampValue;
  if("nullValue" in v)return null;
  if("mapValue" in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
  if("arrayValue" in v)return (v.arrayValue.values||[]).map(decode);
  if("referenceValue" in v)return v.referenceValue;
  if("bytesValue" in v)return "[bytes omitted]";
  return v;
}
const plain=doc=>doc?Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[k,decode(v)])):null;
const assetDoc=await get("stampAssets/executive-director");
const asset=plain(assetDoc);
if(!asset)throw new Error("stampAssets/executive-director does not exist.");
const uid=String(asset.updatedBy||asset.uploadedBy||asset.ownerUid||"");
const profileDoc=uid?await get("adminProfiles/"+uid):null;
const profile=plain(profileDoc);
const audits=(await list("stampAudit")).map(doc=>({id:doc.name.split("/").pop(),...plain(doc)}))
  .filter(e=>!uid||e.actorUid===uid||e.uid===uid||e.updatedBy===uid)
  .sort((a,b)=>String(a.createdAt||a.timestamp||a.timestampEAT||"").localeCompare(String(b.createdAt||b.timestamp||b.timestampEAT||"")));
let objectMetadata=null;
const storageId=String(asset.storageId||"");
if(storageId){
  const r=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(storageId)+"?fields=id,name,mimeType,parents,webViewLink,description,appProperties,properties",{
    headers:{Authorization:"Bearer "+token}
  });
  if(r.ok)objectMetadata=await r.json();
  else objectMetadata={lookup:"unavailable",httpStatus:r.status};
}
const result={
  generatedAt:new Date().toISOString(),
  projectId,
  account:{uid:uid||null,profile},
  stampAsset:{...asset,storageId,storedObjectPath:asset.objectPath||asset.path||asset.storagePath||objectMetadata?.name||null,storageId,storedObjectMetadata:objectMetadata},
  auditEventsInTimeOrder:audits,
  evidence:{enabled:asset.enabled===true?"enabled":asset.enabled===false?"disabled":"missing-or-nonboolean",lastRelevantEvent:audits.at(-1)||null}
};
await fs.mkdir("docs/probe/stamp-status",{recursive:true});
await fs.writeFile("docs/probe/stamp-status/result.json",JSON.stringify(result,null,2)+"\n");
console.log("Read-only stamp status evidence written; credential values and access tokens were not emitted.");
