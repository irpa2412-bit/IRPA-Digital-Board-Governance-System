import {HttpError} from "./util.mjs";
const PREFIX="irpa:access-authority:";
const TTL=8*60*60;
const key=id=>/^[a-f0-9]{48,64}$/i.test(String(id||""))?PREFIX+id:"";
export async function readAccessAuthoritySession(kv,uid,id,now=Date.now()){
 const k=key(id);if(!kv||!k||!uid)return null;
 const record=await kv.get(k,"json");if(!record||record.uid!==String(uid))return null;
 const expires=Date.parse(record.expiresAt||"");if(!Number.isFinite(expires)||expires<=now)return null;
 return record;
}
export function createAccessAuthoritySessionRoute({authenticateFirebaseRequest,verifyAuthority,recordAudit,json,corsHeaders,now=()=>new Date()}){
 return async function accessAuthoritySessionRoute(request,env){
  let claims;try{claims=await authenticateFirebaseRequest(request,env)}catch{return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request))}
  const uid=String(claims?.user_id||"").trim();if(!uid)return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request));
  const id=String(request.headers.get("x-irpa-access-session")||"").trim();
  if(request.method==="GET"){
   const session=await readAccessAuthoritySession(env.DRIVE_KV,uid,id,now().getTime());
   if(!session)return json({ok:false,error:"Select your access authority first",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
   return json({ok:true,session:{authorityRole:session.authorityRole,revision:session.revision,selectedAt:session.selectedAt,expiresAt:session.expiresAt}},200,corsHeaders(request));
  }
  if(request.method!=="POST")return json({ok:false,error:"Method not allowed."},405,corsHeaders(request));
  const body=await request.json().catch(()=>({}));const role=String(body?.authorityRole||"").trim();
  if(!role||role.length>100)return json({ok:false,error:"The selected access authority is not supported.",reasonCode:"AUTHORITY_NOT_HELD"},403,corsHeaders(request));
  let verified;
  try{verified=await verifyAuthority(env,claims,role);if(!verified?.verified||String(verified.authorityRole||"").trim()!==role)throw Object.assign(new Error("Authority not held."),{reasonCode:"AUTHORITY_NOT_HELD",status:403});}
  catch(error){
   const reasonCode=String(error?.reasonCode||"AUTHORITY_NOT_HELD");
   try{await recordAudit?.(env,claims,{action:"ACCESS_AUTHORITY_SELECTION_DENIED",reasonCode,authorityRole:role,occurredAt:now().toISOString()});}
   catch{return json({ok:false,error:"The access-authority denial could not be audited.",reasonCode:"ACCESS_AUTHORITY_AUDIT_FAILED"},503,corsHeaders(request))}
   return json({ok:false,error:"The selected authority is not held by the authenticated account.",reasonCode},Number(error?.status)||403,corsHeaders(request))
  }
  let sessionId=id;
  if(sessionId&&!await readAccessAuthoritySession(env.DRIVE_KV,uid,sessionId,now().getTime()))return json({ok:false,error:"The access-authority session expired. Select your access authority first.",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
  if(!sessionId)sessionId=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,"0")).join("");
  const selectedAt=now().toISOString(),session={uid,authorityRole:role,revision:crypto.randomUUID(),selectedAt,expiresAt:new Date(now().getTime()+TTL*1000).toISOString()};
  await env.DRIVE_KV.put(key(sessionId),JSON.stringify(session),{expirationTtl:TTL});
  return json({ok:true,sessionId,session:{authorityRole:role,revision:session.revision,selectedAt,expiresAt:session.expiresAt}},200,corsHeaders(request));
 };
}
export async function requireSessionAuthority({kv,user,expectedRole,sessionId,now=Date.now()}){
 const session=await readAccessAuthoritySession(kv,user?.uid,sessionId,now);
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
