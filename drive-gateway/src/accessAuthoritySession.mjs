const SESSION_PREFIX = "irpa:access-authority-session:";
export const ACCESS_AUTHORITY_SESSION_TTL_SECONDS = 8 * 60 * 60;

function sessionKey(sessionId) {
  const value = String(sessionId || "").trim();
  return /^[A-Za-z0-9_-]{24,100}$/.test(value) ? SESSION_PREFIX + value : "";
}

export async function getAccessAuthoritySession(kv, uid, sessionId, now = Date.now()) {
  const key = sessionKey(sessionId);
  const ownerUid = String(uid || "").trim();
  if (!kv || !key || !ownerUid) return null;
  const session = await kv.get(key, "json");
  if (!session || String(session.uid || "") !== ownerUid) return null;
  const expiresAt = Date.parse(String(session.expiresAt || ""));
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  return session;
}

export function createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest,
  verifyAuthority,
  resolveOwner,
  recordAudit,
  json,
  corsHeaders,
  now = () => new Date()
}) {
  return async function accessAuthoritySessionRoute(request, env) {
    let claims;
    try {
      claims = await authenticateFirebaseRequest(request, env);
    } catch {
      return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request));
    }
    const uid = String(claims?.user_id || "").trim();
    if (!uid) return json({ok:false,error:"Authentication is required.",reasonCode:"AUTHENTICATION_REQUIRED"},401,corsHeaders(request));
    const sessionId = String(request.headers.get("x-irpa-access-session") || "").trim();

    if (request.method === "GET") {
      const session = await getAccessAuthoritySession(env.DRIVE_KV, uid, sessionId, now().getTime());
      if (!session) return json({ok:false,error:"Select your access authority first",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
      return json({ok:true,session:{
        authorityId:session.authorityId,
        authorityRole:session.authorityRole,
        signerName:session.signerName,
        signerEmail:session.signerEmail,
        revision:session.revision,
        selectedAt:session.selectedAt,
        expiresAt:session.expiresAt
      }},200,corsHeaders(request));
    }

    if (request.method !== "POST") return json({ok:false,error:"Method not allowed."},405,corsHeaders(request));
    const body = await request.json().catch(() => ({}));
    const authorityId = String(body?.authorityId || "").trim();
    const requestedRole = String(body?.authorityRole || "").trim();
    if (!authorityId || !requestedRole) return json({ok:false,error:"Select your access authority first",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));

    let verified;
    try {
      verified = await verifyAuthority(env, claims, requestedRole);
      if (!verified?.verified || String(verified.authorityId || "") !== authorityId ||
          String(verified.authorityRole || "").trim() !== requestedRole) {
        const error = new Error("The selected authority is not held by the authenticated account.");
        error.reasonCode = "AUTHORITY_NOT_HELD";
        error.status = 403;
        throw error;
      }
    } catch (error) {
      const reasonCode = String(error?.reasonCode || "AUTHORITY_NOT_HELD");
      await recordAudit(env, claims, {reasonCode,authorityId,authorityRole:requestedRole}).catch(() => {});
      return json({ok:false,error:"The selected authority could not be verified for this account.",reasonCode},Number(error?.status)||403,corsHeaders(request));
    }

    let owner;
    try {
      owner = await resolveOwner(env, claims, verified);
    } catch {
      return json({ok:false,error:"The authenticated owner's full name could not be resolved from the IRPA profile.",reasonCode:"OWNER_PROFILE_UNRESOLVED"},409,corsHeaders(request));
    }
    const signerName = String(owner?.name || "").trim();
    const signerEmail = String(owner?.email || claims?.email || "").trim().toLowerCase();
    if (!signerName || !signerEmail) return json({ok:false,error:"The authenticated owner's full name could not be resolved from the IRPA profile.",reasonCode:"OWNER_PROFILE_UNRESOLVED"},409,corsHeaders(request));

    let id = sessionId;
    if (id) {
      const prior = await getAccessAuthoritySession(env.DRIVE_KV, uid, id, now().getTime());
      if (!prior) return json({ok:false,error:"The access-authority session has expired. Select your access authority first.",reasonCode:"ACCESS_AUTHORITY_REQUIRED"},409,corsHeaders(request));
    } else {
      id = crypto.randomUUID().replaceAll("-","");
    }
    const selectedAt = now().toISOString();
    const session = {
      uid,
      authorityId,
      authorityRole:verified.authorityRole,
      authoritySourceCollection:verified.authoritySourceCollection,
      authoritySourceRecordId:verified.authoritySourceRecordId,
      signerName,
      signerEmail,
      revision:crypto.randomUUID(),
      selectedAt,
      expiresAt:new Date(now().getTime()+ACCESS_AUTHORITY_SESSION_TTL_SECONDS*1000).toISOString()
    };
    await env.DRIVE_KV.put(sessionKey(id),JSON.stringify(session),{expirationTtl:ACCESS_AUTHORITY_SESSION_TTL_SECONDS});
    return json({ok:true,sessionId:id,session:{
      authorityId:session.authorityId,
      authorityRole:session.authorityRole,
      signerName:session.signerName,
      signerEmail:session.signerEmail,
      revision:session.revision,
      selectedAt:session.selectedAt,
      expiresAt:session.expiresAt
    }},200,corsHeaders(request));
  };
}
