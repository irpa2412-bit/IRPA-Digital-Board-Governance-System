import { createCloudflareGovernanceStore } from "./cloudflareGovernanceStore.mjs";
import {
  createDocumentRequest, assignDocumentRequest, decideDocumentRequest,
  returnDocumentRequest, resubmitReturnedDocumentRequest, selectDocumentAuthoriser
} from "./documentGovernance.mjs";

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
    const verifyAuthority = async expectedRole => {
      if (typeof deps.verifyDocumentAuthority !== "function") throw Object.assign(new Error("Verified document authority is not configured."),{status:503,code:"DOCUMENT_AUTHORITY_UNAVAILABLE"});
      const verified = await deps.verifyDocumentAuthority({request,env,claims,identity,expectedRole});
      if (verified?.verified !== true || clean(verified.authorityRole) !== expectedRole) throw Object.assign(new Error("A verified "+expectedRole+" access-authority session is required."),{status:403,code:"DOCUMENT_AUTHORITY_REQUIRED"});
      return {...identity,authorityRole:expectedRole,active:true,canAssign:expectedRole==="Executive Director",authorised:true};
    };
    const verifyEd = () => verifyAuthority("Executive Director");
    const rankedDirectorCandidates = async () => {
      if (typeof deps.getFirestoreDocumentsByField !== "function" || typeof deps.getFirestoreAdminAccessToken !== "function") return [];
      const token = await deps.getFirestoreAdminAccessToken(env);
      const rows = await deps.getFirestoreDocumentsByField(env,"administrativeProfiles","recordType","EMPLOYEE",token,100);
      return rows.map(row => deps.firestoreDocumentToPlain(row) || {}).map(profile => {
        const authorityRole = clean(profile.institutionalDesignation || profile.authorityRole || profile.role || profile.position);
        const status = clean(profile.status || profile.employmentStatus || profile.registrationStatus);
        return {
          uid:clean(profile.subjectUid || profile.uid),
          authorityRole,
          seniorityRank:profile.seniorityRank,
          active:["Active","Activated","Registered"].includes(status),
          availableForDocumentApproval:profile.documentApprovalAvailable !== false,
          authorised:/director/i.test(authorityRole) && !/board secretary/i.test(authorityRole)
        };
      }).filter(candidate => candidate.uid && candidate.authorised);
    };
    const persist = async next => {
      const {id,_v,...patch}=next;
      await store.update("documentGovernanceRequests",id,patch,{ifVersion:next._v});
      const latest=await store.get("documentGovernanceRequests",id);
      const event=(latest?.audit||[]).at(-1);
      if(event)await store.create("documentGovernanceAudit",event.id,event);
      return latest;
    };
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
      if (path === "/api/document-governance/my-tasks" && ["GET","POST"].includes(request.method)) {
        const requests = await store.list("documentGovernanceRequests");
        let isEd = false;
        if (clean(identity.authorityRole) === "Executive Director") { try { await verifyEd(); isEd = true; } catch {} }
        const tasks = requests.filter(item =>
          item.assigneeUid === uid && item.status === "ASSIGNED" ||
          item.requesterUid === uid && ["REQUESTED","RETURNED","APPROVED","REJECTED","ISSUED"].includes(item.status) ||
          isEd && item.tier !== "tier3" && item.status === "REQUESTED" && item.requesterUid !== uid
        );
        return deps.json({ok:true,tasks},200,deps.corsHeaders(request));
      }
      const actionMatch = path.match(/^\/api\/document-governance\/requests\/([A-Za-z0-9_-]+)\/(assign|decision|resubmit|timeline)$/);
      if (actionMatch) {
        const [,requestId,action] = actionMatch;
        const record = await store.get("documentGovernanceRequests",requestId);
        if (!record) return deps.json({ok:false,error:"Document request was not found."},404,deps.corsHeaders(request));
        if (action === "timeline" && request.method === "GET") {
          if (record.requesterUid !== uid && record.assigneeUid !== uid && clean(identity.authorityRole) !== "Executive Director") return deps.json({ok:false,error:"Access to this request timeline is forbidden."},403,deps.corsHeaders(request));
          return deps.json({ok:true,requestId:record.id,timeline:record.audit||[]},200,deps.corsHeaders(request));
        }
        if (action === "assign" && request.method === "POST") {
          const actor = await verifyEd();
          if (record.tier === "tier3") return deps.json({ok:false,error:"Tier 3 documents do not require Tier 1/2 Executive Director approval."},409,deps.corsHeaders(request));
          let assignee = actor;
          if (record.requesterUid === uid) {
            const candidates = await rankedDirectorCandidates();
            assignee = selectDocumentAuthoriser({requester:actor,candidates});
            if (!assignee) return deps.json({ok:false,error:"No active, available, ranked director other than the requester is eligible to receive this request.",code:"DOCUMENT_NO_ELIGIBLE_DIRECTOR"},409,deps.corsHeaders(request));
          }
          const next = assignDocumentRequest(record,{actor,assignee,clock:now});
          const saved = await persist(next);
          return deps.json({ok:true,request:saved},200,deps.corsHeaders(request));
        }
        if (action === "decision" && request.method === "POST") {
          if (record.requesterUid === uid) return deps.json({ok:false,error:"Self-authorisation is prohibited.",code:"DOCUMENT_SELF_AUTHORISATION"},403,deps.corsHeaders(request));
          if (record.assigneeUid !== uid) return deps.json({ok:false,error:"Only the currently assigned authority may decide this request.",code:"DOCUMENT_TASK_FORBIDDEN"},403,deps.corsHeaders(request));
          const expectedRole = clean(record.assigneeRole || "Executive Director");
          const actor = await verifyAuthority(expectedRole);
          const body = await request.json();
          const decision = clean(body.decision).toUpperCase();
          const next = decision === "RETURNED"
            ? returnDocumentRequest(record,{actor,reason:body.reason,clock:now})
            : decideDocumentRequest(record,{actor,decision,reason:body.reason,clock:now});
          const saved = await persist(next);
          return deps.json({ok:true,request:saved},200,deps.corsHeaders(request));
        }
        if (action === "resubmit" && request.method === "POST") {
          const body = await request.json();
          const next = resubmitReturnedDocumentRequest(record,{actor:identity,details:body.details,clock:now});
          const saved = await persist(next);
          return deps.json({ok:true,request:saved},200,deps.corsHeaders(request));
        }
      }
      return deps.json({ok:false,error:"Method or document governance endpoint not found."},404,deps.corsHeaders(request));
    } catch (error) {
      return deps.json(forbidden(error),Number(error?.status)||400,deps.corsHeaders(request));
    }
  };
}
