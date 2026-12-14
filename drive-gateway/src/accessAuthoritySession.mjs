import {HttpError} from "./util.mjs";
import {readAccessAuthoritySession as readStrongSession,writeAccessAuthoritySession as writeStrongSession} from "./esignContext.mjs";
import {resolveAuthorityRegistryEntry,authorityHasCapability} from "./authorityRegistry.mjs";

const TTL=8*60*60;
const validSessionId=id=>/^[A-Za-z0-9_-]{16,80}$/.test(String(id||""));

export async function readAccessAuthoritySession(env,uid,id,now=Date.now()){
 if(!env||!uid||!validSessionId(id))return null;
 let record;
 try{record=await readStrongSession(env,uid,id)}catch{return null}
 if(!record||record.uid!==String(uid)||record.sessionId!==String(id)||record.pending===true||!String(record.authorityRole||"").trim())return null;
 const expires=Number(record.expiresAtMs||0);if(!Number.isFinite(expires)||expires<=now)return null;
 const registryEntry=resolveAuthorityRegistryEntry(record.authorityRole);
 if(!registryEntry)return null;
 return {uid:record.uid,sessionId:record.sessionId,authorityRole:registryEntry.title,authorityId:registryEntry.id,authorityTitle:registryEntry.title,capabilities:[...registryEntry.capabilities],revision:String(record.version||""),version:Number(record.version||0),selectedAt:record.selectedAt,expiresAt:new Date(expires).toISOString()};
}

function publicAuthority(entry){
 return {id:entry.id,authorityId:entry.id,title:entry.title,role:entry.title,description:entry.description,capabilities:[...entry.capabilities]};
}

export function createAccessAuthoritySessionRoute({authenticateFirebaseRequest,verifyAuthority,listAuthorities,recordAudit,json,corsHeaders,now=()=>new Date()}){
 return async function accessAuthoritySessionRoute(request,env){
  let claims;try{claims=await authenticateFirebaseRequest(request,env)}catch{return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request))}
  const uid=String(claims?.user_id||"").trim();if(!uid)return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request));
  const id=String(request.headers.get("x-irpa-access-session")||"").trim();
  if(request.method==="GET"){
   let authorities;
   try{
    authorities=await listAuthorities(env,claims);
    if(!Array.isArray(authorities))throw new Error("Authority resolver returned an invalid result.");
    authorities=authorities.map(entry=>{
     const registryEntry=resolveAuthorityRegistryEntry(entry?.title||entry?.role||entry?.authorityRole||entry?.id);
     if(!registryEntry)throw Object.assign(new Error("An authenticated authority has no registry description."),{reasonCode:"AUTHORITY_DESCRIPTION_MISSING"});
     return publicAuthority(registryEntry);
    });
   }catch(error){
    const reasonCode=String(error?.reasonCode||"ACCESS_AUTHORITY_RESOLUTION_FAILED");
    return json({ok:false,error:reasonCode==="AUTHORITY_DESCRIPTION_MISSING"?"An approved authority is missing its office description. Access is blocked.":"The Gateway could not resolve this account's verified authorities.",reasonCode},503,corsHeaders(request));
   }
   const session=await readAccessAuthoritySession(env,uid,id,now().getTime());
   const currentSession=session&&authorities.some(entry=>entry.title===session.authorityRole)?session:null;
   return json({ok:true,authorities,session:currentSession?{authorityRole:currentSession.authorityRole,authorityId:currentSession.authorityId,capabilities:currentSession.capabilities,revision:currentSession.revision,selectedAt:currentSession.selectedAt,expiresAt:currentSession.expiresAt}:null},200,corsHeaders(request));
  }
  if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405,corsHeaders(request));
  const body=await request.json().catch(()=>({}));const role=String(body?.authorityRole||"").trim();
  const registryEntry=resolveAuthorityRegistryEntry(role);
  if(!registryEntry)return json({ok:false,error:"The selected access authority is not registered.",reasonCode:"AUTHORITY_NOT_HELD"},403,corsHeaders(request));
  let authorities;
  try{authorities=await listAuthorities(env,claims)}catch{return json({ok:false,error:"The Gateway could not resolve this account's verified authorities.",reasonCode:"ACCESS_AUTHORITY_RESOLUTION_FAILED"},503,corsHeaders(request))}
  const held=(Array.isArray(authorities)?authorities:[]).some(entry=>String(entry?.title||entry?.role||entry?.authorityRole||"").trim()===registryEntry.title);
  if(!held){
   try{await recordAudit?.(env,claims,{action:"ACCESS_AUTHORITY_SELECTION_DENIED",reasonCode:"AUTHORITY_NOT_HELD",authorityRole:registryEntry.title,occurredAt:now().toISOString()})}
   catch{return json({ok:false,error:"The access-authority denial could not be audited.",reasonCode:"ACCESS_AUTHORITY_AUDIT_FAILED"},503,corsHeaders(request))}
   return json({ok:false,error:"The selected authority is not held by the authenticated account.",reasonCode:"AUTHORITY_NOT_HELD"},403,corsHeaders(request));
  }
  if(id&&!await readAccessAuthoritySession(env,uid,id,now().getTime()))return json({ok:false,error:"The access-authority session expired. Refresh the verified authority list and select again.",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
  const sessionId=id||Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,"0")).join("");
  const selectedAt=now().toISOString(),expiresAtMs=now().getTime()+TTL*1000;
  try{await writeStrongSession(env,uid,sessionId,{uid,sessionId,authorityRole:null,pending:true,selectedAt,expiresAtMs})}
  catch{return json({ok:false,error:"Strongly consistent access-authority session storage is unavailable.",reasonCode:"ACCESS_AUTHORITY_STORAGE_UNAVAILABLE"},503,corsHeaders(request))}
  let verified;
  try{
   verified=await verifyAuthority(env,claims,registryEntry.title);
   if(!verified?.verified||String(verified.authorityRole||"").trim()!==registryEntry.title)throw Object.assign(new Error("Authority not held."),{reasonCode:"AUTHORITY_NOT_HELD",status:403});
  }catch(error){
   const reasonCode=String(error?.reasonCode||"AUTHORITY_NOT_HELD");
   try{await recordAudit?.(env,claims,{action:"ACCESS_AUTHORITY_SELECTION_DENIED",reasonCode,authorityRole:registryEntry.title,occurredAt:now().toISOString()})}
   catch{return json({ok:false,error:"The access-authority denial could not be audited.",reasonCode:"ACCESS_AUTHORITY_AUDIT_FAILED"},503,corsHeaders(request))}
   return json({ok:false,error:"The selected authority is not held by the authenticated account.",reasonCode},Number(error?.status)||403,corsHeaders(request));
  }
  let record;
  try{record=await writeStrongSession(env,uid,sessionId,{uid,sessionId,authorityRole:registryEntry.title,authorityId:registryEntry.id,authorityTitle:registryEntry.title,capabilities:[...registryEntry.capabilities],pending:false,selectedAt,expiresAtMs})}
  catch{return json({ok:false,error:"Strongly consistent access-authority session storage is unavailable.",reasonCode:"ACCESS_AUTHORITY_STORAGE_UNAVAILABLE"},503,corsHeaders(request))}
  const session={uid,sessionId,authorityRole:registryEntry.title,authorityId:registryEntry.id,authorityTitle:registryEntry.title,capabilities:[...registryEntry.capabilities],revision:String(record?.version||""),version:Number(record?.version||0),selectedAt,expiresAt:new Date(expiresAtMs).toISOString()};
  return json({ok:true,sessionId,session},200,corsHeaders(request));
 };
}

export async function requireSessionAuthority({env,user,expectedRole,sessionId,now=Date.now()}){
 const session=await readAccessAuthoritySession(env,user?.uid,sessionId,now);
 if(!session){const error=new HttpError(403,"Select your access authority first.");error.code="ACCESS_AUTHORITY_REQUIRED";throw error;}
 if(session.authorityRole!==expectedRole){const error=new HttpError(403,"The current access authority does not permit this action.");error.code="ACCESS_AUTHORITY_MISMATCH";throw error;}
 return session;
}

export async function requireSessionCapability({env,user,sessionId,capability,verifyAuthority,now=Date.now()}){
 const session=await readAccessAuthoritySession(env,user?.uid,sessionId,now);
 if(!session){const error=new HttpError(403,"Select your access authority first.");error.code="ACCESS_AUTHORITY_REQUIRED";throw error;}
 if(typeof verifyAuthority!=="function"){
  const error=new HttpError(503,"Current authority verification is unavailable.");error.code="ACCESS_AUTHORITY_RESOLUTION_FAILED";throw error;
 }
 let current;
 try{current=await verifyAuthority(session.authorityRole)}catch{
  const error=new HttpError(403,"The selected authority is no longer held by this authenticated account.");error.code="ACCESS_AUTHORITY_STALE";throw error;
 }
 if(!current?.verified||current.authorityRole!==session.authorityRole){
  const error=new HttpError(403,"The selected authority is no longer held by this authenticated account.");error.code="ACCESS_AUTHORITY_STALE";throw error;
 }
 if(!authorityHasCapability(session.authorityRole,capability)){
  const error=new HttpError(403,"The selected access authority does not have the required capability.");
  error.code="ACCESS_AUTHORITY_CAPABILITY_REQUIRED";
  throw error;
 }
 return session;
}

export function assertOwnerSigningSessionCurrent(expected,current){
 if(!expected||!current||String(expected.revision||"")!==String(current.revision||"")||
    String(expected.authorityRole||"")!==String(current.authorityRole||"")){
  const error=new HttpError(409,"Your access authority changed while this signing screen was open. Reload the signing screen and confirm the current authority before signing.");
  error.code="ACCESS_AUTHORITY_CHANGED";
  throw error;
 }
 return true;
}
