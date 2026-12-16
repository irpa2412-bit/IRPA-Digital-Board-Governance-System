import { createCloudflareGovernanceStore } from "./cloudflareGovernanceStore.mjs";
import { createDocumentRequest } from "./documentGovernance.mjs";

const clean = value => String(value ?? "").trim();
const forbidden = error => ({ ok:false, error:error?.message || "Document governance request failed.", code:error?.code || "DOCUMENT_GOVERNANCE_ERROR" });
export function createDocumentGovernanceRouter(deps) {
  return async function route(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (!path.startsWith("/api/document-governance/")) return null;
    let claims;
    try { claims = await deps.authenticateFirebaseRequest(request, env); }
    catch { return deps.json({ok:false,error:"Firebase authentication is required."},401,deps.corsHeaders(request)); }
    const uid = clean(claims?.user_id || claims?.uid);
    if (!uid) return deps.json({ok:false,error:"Authenticated user UID is required."},401,deps.corsHeaders(request));
    let resolved, identity, store;
    try {
      resolved = await deps.resolveActivatedIdentity({env,claims,getFirestoreAdminAccessToken:deps.getFirestoreAdminAccessToken,getFirestoreDocument:deps.getFirestoreDocument,getInstitutionalProfileForUser:deps.getInstitutionalProfileForUser,getFirestoreDocumentsByEmail:deps.getFirestoreDocumentsByEmail});
      if (!resolved.activated) return deps.json({ok:false,error:"An active IRPA identity profile is required."},403,deps.corsHeaders(request));
      identity = deps.resolveGovernanceActor(resolved, claims);
      store = createCloudflareGovernanceStore(env);
    } catch (error) {
      return deps.json(forbidden(error), Number(error?.status)||503, deps.corsHeaders(request));
    }
    const profile = deps.firestoreDocumentToPlain(resolved.employeeRecord) || {};
    const now = () => Date.now();
    try {
      if (path === "/api/document-governance/requests" && request.method === "POST") {
        const body = await request.json();
        const type = clean(body.documentType);
        const id = crypto.randomUUID();
        const record = createDocumentRequest({id,type,requester:identity,profile,details:body.details && typeof body.details === "object" && !Array.isArray(body.details) ? body.details : {},clock:now});
        await store.create("documentGovernanceRequests", id, record);
        const created = record.audit[record.audit.length-1];
        await store.create("documentGovernanceAudit", created.id, created);
        return deps.json({ok:true,request:record},201,deps.corsHeaders(request));
      }
      if (path === "/api/document-governance/my-tasks" && request.method === "GET") {
        const [requests, audit] = await Promise.all([store.list("documentGovernanceRequests"), Promise.resolve(null)]);
        const tasks = requests.filter(item => item.assigneeUid === uid && item.status === "ASSIGNED");
        return deps.json({ok:true,tasks},200,deps.corsHeaders(request));
      }
      const match = path.match(/^\/api\/document-governance\/requests\/([A-Za-z0-9_-]+)\/timeline$/);
      if (match && request.method === "GET") {
        const record = await store.get("documentGovernanceRequests", match[1]);
        if (!record) return deps.json({ok:false,error:"Document request was not found."},404,deps.corsHeaders(request));
        if (record.requesterUid !== uid && record.assigneeUid !== uid) return deps.json({ok:false,error:"Access to this request timeline is forbidden."},403,deps.corsHeaders(request));
        return deps.json({ok:true,requestId:record.id,timeline:record.audit || []},200,deps.corsHeaders(request));
      }
      return deps.json({ok:false,error:"Method or document governance endpoint not found."},404,deps.corsHeaders(request));
    } catch (error) {
      return deps.json(forbidden(error),Number(error?.status)||400,deps.corsHeaders(request));
    }
  };
}
