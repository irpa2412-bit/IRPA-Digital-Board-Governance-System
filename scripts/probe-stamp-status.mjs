import crypto from "node:crypto";
import fs from "node:fs/promises";

const raw=process.env.FIREBASE_SERVICE_ACCOUNT_IRPA_DIGITAL_BOARD_GOVERNANCE;
if(!raw)throw new Error("The configured Firebase service-account credential is unavailable.");
const sa=JSON.parse(raw),projectId=sa.project_id;
if(!projectId||!sa.client_email||!sa.private_key)throw new Error("Firebase service-account identity is incomplete.");
const b64=value=>Buffer.from(typeof value==="string"?value:JSON.stringify(value)).toString("base64url");
const now=Math.floor(Date.now()/1000);
const signJwt=claims=>{
 const input=b64({alg:"RS256",typ:"JWT"})+"."+b64(claims);
 const s=crypto.createSign("RSA-SHA256");s.update(input);
 return input+"."+s.sign(sa.private_key,"base64url");
};
const oauthJwt=signJwt({iss:sa.client_email,scope:"https://www.googleapis.com/auth/datastore",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600});
const oauth=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:oauthJwt})});
const oauthJson=await oauth.json();if(!oauth.ok||!oauthJson.access_token)throw new Error("Google OAuth token exchange failed: HTTP "+oauth.status);
const firestoreBase="https://firestore.googleapis.com/v1/projects/"+projectId+"/databases/(default)/documents";
async function listProfiles(collection){
 const response=await fetch(firestoreBase+"/"+collection+"?pageSize=1000",{headers:{Authorization:"Bearer "+oauthJson.access_token}});
 if(!response.ok)throw new Error("Unable to read the "+collection+" identity register: HTTP "+response.status);
 const payload=await response.json();return(payload.documents||[]).map(d=>({uid:d.name.split("/").pop(),collection,...plain(d)}));
}
const decode=v=>{
 if(!v||typeof v!=="object")return v;
 if("stringValue"in v)return v.stringValue;
 if("booleanValue"in v)return v.booleanValue;
 if("timestampValue"in v)return v.timestampValue;
 if("integerValue"in v)return Number(v.integerValue);
 if("arrayValue"in v)return(v.arrayValue.values||[]).map(decode);
 if("mapValue"in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));
 if("nullValue"in v)return null;
 return null;
};
const plain=d=>Object.fromEntries(Object.entries(d?.fields||{}).map(([k,v])=>[k,decode(v)]));
const allProfiles=[...(await listProfiles("employees")),...(await listProfiles("members")),...(await listProfiles("adminProfiles"))];
const candidates=allProfiles.filter(p=>{
 const roles=[p.role,p.institutionalDesignation,p.designation,p.position,...(Array.isArray(p.roles)?p.roles:[]),...(Array.isArray(p.assignedRoles)?p.assignedRoles:[]),...(Array.isArray(p.selectedRoles)?p.selectedRoles:[])].map(x=>String(x||"").trim().toLowerCase());
 return roles.includes("executive director")&&p.active!==false;
});
if(candidates.length!==1)throw new Error("Expected exactly one active Executive Director profile; found "+candidates.length+".");
const ed=candidates[0];
const customToken=signJwt({iss:sa.client_email,sub:sa.client_email,aud:"https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",iat:now,exp:now+3600,uid:ed.uid});
const webApiKey="AIzaSyC2aMdxHD14nMnGiRyf4mSL1ixXdzBoOtE";
const exchange=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key="+encodeURIComponent(webApiKey),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:customToken,returnSecureToken:true})});
const exchangeJson=await exchange.json();if(!exchange.ok||!exchangeJson.idToken)throw new Error("Firebase custom-token exchange failed: HTTP "+exchange.status);
const gateway="https://irpa-google-drive-gateway.irpa-governance.workers.dev";
const expectedWorkerCommit="53d8759c0da1460ff8600666dd981f9a2e95f99d";
const healthResponse=await fetch(gateway+"/health",{cache:"no-store"});
const health=await healthResponse.json().catch(()=>null);
const origin="https://irpa-digital-board-governance.web.app";
const preflight=await fetch(gateway+"/api/admin-profile/stamp-image",{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"GET","Access-Control-Request-Headers":"authorization"},cache:"no-store"});
const imageResponse=await fetch(gateway+"/api/admin-profile/stamp-image",{headers:{Authorization:"Bearer "+exchangeJson.idToken,Origin:origin},cache:"no-store"});
let imageSha256=null;
if(imageResponse.ok){const bytes=Buffer.from(await imageResponse.arrayBuffer());imageSha256=crypto.createHash("sha256").update(bytes).digest("hex");}
const enabledHeader=imageResponse.headers.get("x-irpa-stamp-enabled");
const allowOrigin=imageResponse.headers.get("access-control-allow-origin");
const exposeHeaders=imageResponse.headers.get("access-control-expose-headers");
const preflightAllowOrigin=preflight.headers.get("access-control-allow-origin");
const preflightAllowHeaders=preflight.headers.get("access-control-allow-headers");
const preflightAllowMethods=preflight.headers.get("access-control-allow-methods");
const result={
 generatedAt:new Date().toISOString(),projectId,
 gatewayHealth:{httpStatus:healthResponse.status,ok:health?.ok===true,commit:health?.commit||null,expectedCommit:expectedWorkerCommit,commitMatches:health?.commit===expectedWorkerCommit},
 executiveDirector:{uid:ed.uid,sourceCollection:ed.collection,email:ed.email||null,role:ed.role||ed.institutionalDesignation||null,active:ed.active??null},
 stampStatusRead:{route:"GET /api/admin-profile/stamp-image",httpStatus:imageResponse.status,enabledHeader,enabled:enabledHeader==="true",accessControlAllowOrigin:allowOrigin,accessControlExposeHeaders:exposeHeaders,preflight:{httpStatus:preflight.status,allowOrigin:preflightAllowOrigin,allowHeaders:preflightAllowHeaders,allowMethods:preflightAllowMethods,passed:preflight.status===204&&preflightAllowOrigin===origin&&String(preflightAllowHeaders||"").toLowerCase().includes("authorization")&&String(preflightAllowMethods||"").toUpperCase().includes("GET")},enabledHeaderExposed:!!exposeHeaders&&exposeHeaders.toLowerCase().split(",").map(x=>x.trim()).includes("x-irpa-stamp-enabled"),sha256Header:imageResponse.headers.get("x-irpa-stamp-sha256"),computedImageSha256:imageSha256,imageBytesRead:imageResponse.ok},
 storageRecord:{location:"Cloudflare Gateway Durable Object (ESIGN_DO), not Firestore",rawRecordFields:"Not directly accessible to a GitHub Actions workflow using only the Firebase service-account credential.",storedObjectPath:null,storageId:null,updatedAt:null,disabledAt:null},
 auditEvents:{collection:"stampAudit in the same Gateway Durable Object metadata store",events:[],available:false,reason:"No existing read-only Gateway route exposes the Durable Object stamp audit collection. The Firebase service account can read Firestore but cannot read ESIGN_DO storage."},
 conclusion:"The live Gateway status response is authoritative for the enabled flag. The CORS response headers are recorded to verify browser visibility of the status header. This probe does not claim raw Durable Object fields or audit history that the existing API does not expose."
};
await fs.mkdir("docs/probe/stamp-status",{recursive:true});
await fs.writeFile("docs/probe/stamp-status/result.json",JSON.stringify(result,null,2)+"\n");
console.log("Read-only Gateway stamp status captured; no Firebase or storage writes performed; credentials and tokens were not emitted.");
