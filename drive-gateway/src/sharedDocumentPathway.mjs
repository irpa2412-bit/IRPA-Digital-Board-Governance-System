import { resolveIdentity, canRead, canUpload } from "./documentPolicy.mjs";
import { documentPathwayFlags } from "./documentPathwayFlags.mjs";

const MAX_BYTES = 10 * 1024 * 1024;
const PDF = "application/pdf";
const clean = value => String(value ?? "").trim();
const safeId = value => clean(value).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
const now = () => new Date().toISOString();
const field = value => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(field) } };
  if (typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k,v]) => [k,field(v)])) } };
  return { stringValue: String(value) };
};
const fields = data => Object.fromEntries(Object.entries(data).map(([k,v]) => [k,field(v)]));
const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(x => x.toString(16).padStart(2,"0")).join("");
const fromBase64 = value => Uint8Array.from(atob(String(value || "")), c => c.charCodeAt(0));
const toBase64 = bytes => {
  let binary = "";
  for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
  return btoa(binary);
};
const normalizeRole = role => clean(role).toLowerCase();
const CATEGORY_ROLE_ALLOWLIST = Object.freeze({
  restricted: ["restricted", "restricted_document_upload", "administrator"],
  administrator: ["administrator", "administrator_document_upload"],
  finance: ["finance", "administrator"],
  procurement: ["procurement", "administrator"],
  research: ["research", "administrator"]
});
const roleHas = (identity, category) => {
  const roles = new Set((Array.isArray(identity?.roles) ? identity.roles : []).map(normalizeRole));
  // An active administrator profile contributes the explicit "administrator" role;
  // it is not a blanket bypass of the category allowlist.
  if (identity?.actorType === "ADMINISTRATOR") roles.add("administrator");
  const canonical = (CATEGORY_ROLE_ALLOWLIST[category] ?? []).some(role => roles.has(role));
  if (canonical) return true;
  // Occupational titles require the exact corresponding department; a department alone is never authority.
  const department = clean(identity?.department).toLowerCase();
  if (category === "finance") return roles.has("finance officer") && department === "finance";
  if (category === "research") return roles.has("research officer") && department === "research, statistics and knowledge";
  return false;
};

export function authorizeSharedDocumentCategory(identity, input = {}) {
  const classification = clean(input.classification || "Internal");
  const category = clean(input.archiveCategory || "Administrative Documents");
  const type = clean(input.documentType || "Administrative");
  const base = canUpload(identity, {
    classification: classification === "Restricted" && roleHas(identity,"restricted") ? "Internal" : classification,
    archiveCategory: category === "Administrator Documents" && roleHas(identity,"administrator") ? "Administrative Documents" : category,
    documentType: type === "Administrator" && roleHas(identity,"administrator") ? "Administrative" : type,
    contentType: PDF
  });
  if (!base.allowed) return base;
  if (classification === "Restricted" && !roleHas(identity,"restricted")) return { allowed:false, code:"CATEGORY_RESTRICTED", reason:"Restricted category requires the Restricted or Administrator role." };
  if ((type === "Administrator" || category === "Administrator Documents") && !roleHas(identity,"administrator")) return { allowed:false, code:"CATEGORY_ADMINISTRATOR", reason:"Administrator category requires the Administrator role." };
  if (category === "Finance Documents" && !roleHas(identity,"finance")) return { allowed:false, code:"CATEGORY_FINANCE", reason:"Finance category requires the Finance role." };
  if (category === "Procurement Documents" && !roleHas(identity,"procurement")) return { allowed:false, code:"CATEGORY_PROCUREMENT", reason:"Procurement category requires the Procurement role." };
  if ((type === "Research Archive" || category === "Research Documents") && !roleHas(identity,"research")) return { allowed:false, code:"CATEGORY_RESEARCH", reason:"Research category requires the Research role." };
  return { allowed:true };
}

async function identityFor(deps, env, claims) {
  const resolved = await deps.resolveActivatedIdentity({
    env, claims,
    getFirestoreAdminAccessToken: deps.getFirestoreAdminAccessToken,
    getFirestoreDocument: deps.getFirestoreDocument,
    getInstitutionalProfileForUser: deps.getInstitutionalProfileForUser,
    getFirestoreDocumentsByEmail: deps.getFirestoreDocumentsByEmail
  });
  if (!resolved.activated) throw Object.assign(new Error("An active IRPA identity profile is required."), { status:403, code:"NOT_ACTIVATED" });
  const identity = resolveIdentity({
    uid: resolved.uid, email: claims.email,
    admin: deps.firestoreDocumentToPlain(resolved.adminRecord),
    member: deps.firestoreDocumentToPlain(resolved.memberRecord),
    employee: deps.firestoreDocumentToPlain(resolved.employeeRecord),
    signatureProfile: deps.firestoreDocumentToPlain(resolved.personalProfile)
  });
  return identity;
}

async function driveUpload(deps, env, token, folderId, fileName, bytes, requestId) {
  const boundary = "irpa-shared-" + crypto.randomUUID();
  const encoder = new TextEncoder();
  const head = encoder.encode("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify({name:fileName,parents:[folderId],mimeType:PDF,description:JSON.stringify({irpaSharedDocument:true,requestId})})+"\r\n--"+boundary+"\r\nContent-Type: "+PDF+"\r\n\r\n");
  const tail = encoder.encode("\r\n--"+boundary+"--");
  const body = new Uint8Array(head.length+bytes.length+tail.length);
  body.set(head); body.set(bytes,head.length); body.set(tail,head.length+bytes.length);
  const response = await (deps.fetch || fetch)("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink", {
    method:"POST", headers:{ Authorization:"Bearer "+token, "Content-Type":"multipart/related; boundary="+boundary }, body
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) throw Object.assign(new Error("Google Drive upload failed."), { code:"DRIVE_WRITE_FAILED", status:502 });
  return result;
}

async function markFailure(deps, env, documentId, requestId, error, driveFileId) {
  const code = clean(error?.code || "UPLOAD_FAILED").replace(/[^A-Z0-9_-]/gi,"_").slice(0,64);
  const patch = { status:"uploadFailed", uploadErrorCode:code, requestId, uploadFailedAt:now(), ...(driveFileId ? { fileId:driveFileId, driveObjectRetained:true } : {}) };
  await deps.updateFirestoreDocument(env, "documents/"+documentId, await deps.getFirestoreAdminAccessToken(env), fields(patch), Object.keys(patch));
  return { code, requestId };
}

export function createSharedDocumentPathway(deps) {
  return async function routeSharedDocumentPathway(request, env, pathname) {
    const isRoute = pathname === "/api/shared-documents/upload" || pathname === "/api/shared-documents/list" ||
      pathname === "/api/shared-documents/open" || pathname === "/api/shared-documents/download" ||
      pathname === "/api/shared-documents/send-to-signature";
    if (!isRoute) return null;
    // A disabled or non-canary request returns 404 so the existing client pathway invokes its legacy fallback.
    const pathwayFlags = documentPathwayFlags(env);
    if (!pathwayFlags.enabled) return deps.json({ ok:false, error:"Shared document pathway is disabled; use the existing document pathway.", code:"SHARED_DOCUMENT_PATHWAY_DISABLED" },404,deps.corsHeaders(request));
    const requestId = crypto.randomUUID();
    try {
      if (request.method !== "POST") return deps.json({ ok:false, error:"Method not allowed.", code:"METHOD_NOT_ALLOWED", requestId },405,deps.corsHeaders(request));
      const claims = await deps.authenticateFirebaseRequest(request,env);
      const identity = await identityFor(deps,env,claims);
      if (!pathwayFlags.allowsUid(identity.uid)) {
        return deps.json({ ok:false, error:"This identity is not enabled for the shared document pathway; use the existing document pathway.", code:"SHARED_DOCUMENT_PATHWAY_NOT_IN_CANARY" },404,deps.corsHeaders(request));
      }
      const body = await request.json().catch(() => ({}));
      const adminToken = await deps.getFirestoreAdminAccessToken(env);

      if (pathname === "/api/shared-documents/upload") {
        const bytes = fromBase64(body.base64);
        if (!bytes.length || bytes.length > MAX_BYTES) throw Object.assign(new Error("PDF must be non-empty and no larger than 10 MB."), {status:413,code:"FILE_SIZE_INVALID"});
        if (clean(body.contentType).toLowerCase() !== PDF || !clean(body.fileName).toLowerCase().endsWith(".pdf") ||
            bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) {
          throw Object.assign(new Error("Only valid PDF files are accepted."), {status:415,code:"PDF_VALIDATION_FAILED"});
        }
        const policy = authorizeSharedDocumentCategory(identity,body);
        if (!policy.allowed) throw Object.assign(new Error(policy.reason), {status:403,code:policy.code || "CATEGORY_FORBIDDEN"});
        const hash = await sha256(bytes);
        const duplicates = await deps.getFirestoreDocumentsByField(env,"documents","sha256",hash,adminToken,10);
        const duplicateWarning = duplicates.length > 0;
        const documentId = "SDP-" + crypto.randomUUID().replace(/-/g,"").slice(0,24);
        const record = {
          documentId, reference:documentId, title:clean(body.title)||clean(body.fileName), fileName:clean(body.fileName).replace(/[\\/:*?"<>|]/g,"-").slice(0,160),
          contentType:PDF, fileSize:bytes.length, sha256:hash, ownerUid:identity.uid, ownerType:identity.actorType,
          department:identity.department||null, unit:identity.unit||null, documentType:clean(body.documentType)||"Administrative",
          archiveCategory:clean(body.archiveCategory)||"Administrative Documents", classification:clean(body.classification)||"Internal",
          status:"uploading", storageProvider:"Google Drive", requestId, fixture:body.fixture === true,
          environment:clean(body.environment)||"TRIAL", createdAt:now(), updatedAt:now()
        };
        await deps.updateFirestoreDocument(env,"documents/"+documentId,adminToken,fields(record),Object.keys(record));
        let driveFileId = "";
        try {
          const driveToken = await deps.getDriveAccessToken(env);
          const rootId = await deps.findOrCreateFolder(env,driveToken,"IRPA Governance System",null,{irpaGovernanceFolder:true});
          const categoryId = await deps.findOrCreateFolder(env,driveToken,record.archiveCategory,rootId,{irpaSharedDocumentCategory:true});
          const stored = await driveUpload(deps,env,driveToken,categoryId,record.fileName,bytes,requestId);
          driveFileId = stored.id;
          const verify = await (deps.fetch || fetch)("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(driveFileId)+"?alt=media", {headers:{Authorization:"Bearer "+driveToken}});
          if (!verify.ok) throw Object.assign(new Error("Drive object could not be read back for byte verification."),{code:"DRIVE_VERIFY_READ_FAILED"});
          const verifiedBytes = new Uint8Array(await verify.arrayBuffer());
          if (verifiedBytes.length !== bytes.length || await sha256(verifiedBytes) !== hash) throw Object.assign(new Error("Drive object byte count or SHA-256 did not match the upload."),{code:"DRIVE_HASH_MISMATCH"});
          const storedPatch = { ...record, fileId:driveFileId, driveUrl:stored.webViewLink||null, status:"stored", storedAt:now(), updatedAt:now(), duplicateHashWarning:duplicateWarning };
          const audit = { action:"SHARED_DOCUMENT_STORED", collection:"documents", recordId:documentId, actorUid:identity.uid, actorEmail:identity.email||null, createdAt:now(), details:{requestId,sha256:hash,fileId:driveFileId,duplicateHashWarning:duplicateWarning} };
          await deps.commitDocumentAndAudit(env,documentId,adminToken,fields(storedPatch),Object.keys(storedPatch),fields(audit),{createOnly:false});
          return deps.json({ok:true,documentId,fileId:driveFileId,sha256:hash,status:"stored",duplicateHashWarning:duplicateWarning,requestId,fixture:body.fixture===true},200,deps.corsHeaders(request));
        } catch (error) {
          const failure = await markFailure(deps,env,documentId,requestId,error,driveFileId);
          return deps.json({ok:false,error:"Upload did not complete. Any Drive object already written has been retained.",code:failure.code,requestId,documentId,driveObjectRetained:Boolean(driveFileId)},502,deps.corsHeaders(request));
        }
      }

      if (pathname === "/api/shared-documents/list") {
        const docs = await deps.getFirestoreDocumentsByField(env,"documents","ownerUid",identity.uid,adminToken,100);
        const visible = docs.map(raw => ({...(deps.firestoreDocumentToPlain(raw)||{}),id:String(raw.name||"").split("/").pop()}))
          .filter(doc => canRead(identity,doc).allowed);
        return deps.json({ok:true,documents:visible,requestId},200,deps.corsHeaders(request));
      }

      const documentId = safeId(body.documentId);
      if (!documentId) throw Object.assign(new Error("Document ID is required."),{status:400,code:"DOCUMENT_ID_REQUIRED"});
      const raw = await deps.getFirestoreDocument(env,"documents/"+documentId,adminToken);
      if (!raw) throw Object.assign(new Error("Document not found."),{status:404,code:"DOCUMENT_NOT_FOUND"});
      const doc = {...(deps.firestoreDocumentToPlain(raw)||{}),documentId};
      if (!canRead(identity,doc).allowed) throw Object.assign(new Error("Document access is not authorised."),{status:403,code:"DOCUMENT_FORBIDDEN"});
      if (pathname === "/api/shared-documents/send-to-signature") {
        if (doc.status !== "stored") throw Object.assign(new Error("Only stored documents can be sent to signature."),{status:409,code:"DOCUMENT_NOT_STORED"});
        return deps.json({ok:true,documentId,signaturePortalPath:"/signature",handoff:{documentId,fileId:doc.fileId,title:doc.title,sha256:doc.sha256},requestId},200,deps.corsHeaders(request));
      }
      const driveToken = await deps.getDriveAccessToken(env);
      const response = await (deps.fetch || fetch)("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(doc.fileId)+"?alt=media",{headers:{Authorization:"Bearer "+driveToken}});
      if (!response.ok) throw Object.assign(new Error("Stored document could not be retrieved."),{status:502,code:"DRIVE_READ_FAILED"});
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (await sha256(bytes) !== doc.sha256) throw Object.assign(new Error("Stored document integrity check failed."),{status:409,code:"DRIVE_HASH_MISMATCH"});
      return deps.json({ok:true,documentId,fileName:doc.fileName,contentType:PDF,base64:toBase64(bytes),sha256:doc.sha256,requestId,mode:pathname.endsWith("/open")?"inline":"download"},200,deps.corsHeaders(request));
    } catch (error) {
      const status = Number(error?.status)||500;
      const code = clean(error?.code||"SHARED_DOCUMENT_PATHWAY_FAILED");
      return deps.json({ok:false,error:status>=500?"Shared document operation failed.":String(error?.message||"Request rejected."),code,requestId},status,deps.corsHeaders(request));
    }
  };
}
