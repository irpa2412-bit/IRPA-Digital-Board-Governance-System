import {HttpError} from "./util.mjs";
import {readAccessAuthoritySession as readStrongSession,writeAccessAuthoritySession as writeStrongSession} from "./esignContext.mjs";
const TTL=8*60*60;
const validSessionId=id=>/^[A-Za-z0-9_-]{16,80}$/.test(String(id||""));

export async function readAccessAuthoritySession(env,uid,id,now=Date.now()){
 if(!env||!uid||!validSessionId(id))return null;
 let record;
 try{record=await readStrongSession(env,uid,id)}catch{return null}
 if(!record||record.uid!==String(uid)||record.sessionId!==String(id)||record.pending===true||!String(record.authorityRole||"").trim())return null;
 const expires=Number(record.expiresAtMs||0);if(!Number.isFinite(expires)||expires<=now)return null;
 return {uid:record.uid,sessionId:record.sessionId,authorityRole:record.authorityRole,authoritySystemOwner:record.authoritySystemOwner===true,authorityPositionUid:String(record.authorityPositionUid||"")||null,revision:String(record.version||""),version:Number(record.version||0),selectedAt:record.selectedAt,expiresAt:new Date(expires).toISOString()};
}

export function createAccessAuthoritySessionRoute({authenticateFirebaseRequest,verifyAuthority,recordAudit,json,corsHeaders,now=()=>new Date()}){
 return async function accessAuthoritySessionRoute(request,env){
  let claims;
  try {
   claims=await authenticateFirebaseRequest(request,env);
  } catch(error) {
   const code=String(error?.code||"");
   let failure;
   if(code==="NOT_ACTIVATED") {
    failure={status:403,error:"An active IRPA identity profile is required. Complete account activation or contact IRPA support.",reasonCode:"PORTAL_ACTIVATION_REQUIRED"};
   } else if(code==="PROFILE_LOOKUP_CAPACITY") {
    failure={status:503,error:"IRPA identity verification service is temporarily at capacity. Please retry shortly.",reasonCode:"SERVICE_TEMPORARILY_AT_CAPACITY"};
   } else if(code==="PROFILE_LOOKUP_FAILED") {
    failure={status:503,error:"The Gateway could not complete IRPA identity verification. Retry; if the problem persists, contact IRPA support.",reasonCode:"PROFILE_LOOKUP_FAILED"};
   } else if(code==="TOKEN_INVALID"||Number(error?.status)===401) {
    failure={status:401,error:"Authentication is required. Refresh your IRPA sign-in session and retry.",reasonCode:"AUTHENTICATION_REQUIRED"};
   } else if(Number(error?.status)===403) {
    failure={status:403,error:"The authenticated account is not permitted to enter this IRPA workspace.",reasonCode:"AUTHENTICATION_FORBIDDEN"};
   } else {
    failure={status:503,error:"The Gateway could not complete authenticated identity verification. Retry; if the problem persists, contact IRPA support.",reasonCode:"AUTHENTICATION_VERIFICATION_FAILED"};
   }
   return json({ok:false,error:failure.error,reasonCode:failure.reasonCode},failure.status,corsHeaders(request));
  }
  const uid=String(claims?.user_id||"").trim();if(!uid)return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request));
  const id=String(request.headers.get("x-irpa-access-session")||"").trim();
  if(request.method==="GET"){
   const session=await readAccessAuthoritySession(env,uid,id,now().getTime());
   if(!session)return json({ok:false,error:"Select your access authority first",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
   return json({ok:true,session:{authorityRole:session.authorityRole,authoritySystemOwner:session.authoritySystemOwner,authorityPositionUid:session.authorityPositionUid,revision:session.revision,selectedAt:session.selectedAt,expiresAt:session.expiresAt}},200,corsHeaders(request));
  }
  if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405,corsHeaders(request));
  const body=await request.json().catch(()=>({}));const role=String(body?.authorityRole||"").trim();
  if(!role||role.length>100)return json({ok:false,error:"The selected access authority is not supported.",reasonCode:"AUTHORITY_NOT_HELD"},403,corsHeaders(request));
  let sessionId=id;
  if(sessionId&&!await readAccessAuthoritySession(env,uid,sessionId,now().getTime()))return json({ok:false,error:"The access-authority session expired. Select your access authority first.",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
  if(!sessionId)sessionId=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,"0")).join("");
  const selectedAt=now().toISOString(),expiresAtMs=now().getTime()+TTL*1000;
  try{
   await writeStrongSession(env,uid,sessionId,{uid,sessionId,authorityRole:null,pending:true,selectedAt,expiresAtMs});
  }catch{return json({ok:false,error:"Strongly consistent access-authority session storage is unavailable.",reasonCode:"ACCESS_AUTHORITY_STORAGE_UNAVAILABLE"},503,corsHeaders(request))}
  let verified;
  try{verified=await verifyAuthority(env,claims,role);if(!verified?.verified||String(verified.authorityRole||"").trim()!==role)throw Object.assign(new Error("Authority not held."),{reasonCode:"AUTHORITY_NOT_HELD",status:403});}
  catch(error){
   const rawCode=String(error?.reasonCode||error?.code||"");
   const isEdIdentityFailure=rawCode.startsWith("ED_SYSTEM_OWNER_");
   const reasonCode=rawCode||"AUTHORITY_NOT_HELD";
   try{await recordAudit?.(env,claims,{action:"ACCESS_AUTHORITY_SELECTION_DENIED",reasonCode,authorityRole:role,occurredAt:now().toISOString()})}
   catch{return json({ok:false,error:"The access-authority denial could not be audited.",reasonCode:"ACCESS_AUTHORITY_AUDIT_FAILED"},503,corsHeaders(request))}
   const message=isEdIdentityFailure?String(error?.message||"The Executive Director system-owner identity requires reconciliation. No substitute authority will be selected."):"The selected authority is not held by the authenticated account.";
   return json({ok:false,error:message,reasonCode},Number(error?.status)||403,corsHeaders(request))
  }
  let record;
  try{record=await writeStrongSession(env,uid,sessionId,{uid,sessionId,authorityRole:role,authoritySystemOwner:verified.authoritySystemOwner===true,authorityPositionUid:String(verified.authorityPositionUid||"")||null,pending:false,selectedAt,expiresAtMs})}
  catch{return json({ok:false,error:"Strongly consistent access-authority session storage is unavailable.",reasonCode:"ACCESS_AUTHORITY_STORAGE_UNAVAILABLE"},503,corsHeaders(request))}
  const session={uid,sessionId,authorityRole:role,authoritySystemOwner:verified.authoritySystemOwner===true,authorityPositionUid:String(verified.authorityPositionUid||"")||null,revision:String(record?.version||""),version:Number(record?.version||0),selectedAt,expiresAt:new Date(expiresAtMs).toISOString()};
  return json({ok:true,sessionId,session},200,corsHeaders(request));
 };
}
export async function requireSessionAuthority({env,user,expectedRole,sessionId,now=Date.now()}){
 const session=await readAccessAuthoritySession(env,user?.uid,sessionId,now);
 if(!session){const error=new HttpError(403,"Select your access authority first.");error.code="ACCESS_AUTHORITY_REQUIRED";throw error;}
 if(session.authorityRole!==expectedRole){const error=new HttpError(403,"The current access authority does not permit this action.");error.code="ACCESS_AUTHORITY_MISMATCH";throw error;}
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
