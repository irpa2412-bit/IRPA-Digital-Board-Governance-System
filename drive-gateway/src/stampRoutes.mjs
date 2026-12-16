// @role-capability institutional-document-stamp
import { HttpError, randomHex, requireUser } from "./util.mjs";
import { authorizeStampUser, buildAuditEntry } from "./stampAudit.mjs";
import { detectFormat, stampPdf, stampDocx, sha256, restoreOriginal } from "./stampCore.mjs";
import { createStorageReference } from "./storageReference.mjs";

const ASSET_ID = "executive-director";
const safeName = value => String(value || "document").replace(/[\/:*?"<>|\\r\\n]/g, "-").slice(0, 160);
const storagePath = (kind, documentId, fileName) =>
  "executive-director-stamp/" + kind + "/" + documentId + "-" + randomHex(10) + "-" + safeName(fileName);
const documentMeta = ctx => ctx.documentMeta || ctx.meta;
const storageReferences = ctx => ctx.storageReferences || createStorageReference({drive:ctx.storage,r2:ctx.r2Storage});

function legacyStorageReference(storage,id,provider) {
  if(provider==="r2")return {provider:"r2",primaryStorageId:String(id)};
  if(provider==="drive")return {provider:"drive",fileId:String(id)};
  return storage.hasR2?{provider:"r2",primaryStorageId:String(id)}:{provider:"drive",fileId:String(id)};
}
function documentReference(document) {
  const storage=document.__storageReferences;
  return storage.normalize(document.storageReference)
    || (document.fileId ? {provider:"drive",fileId:String(document.fileId)}
      : document.primaryStorageId ? legacyStorageReference(storage,document.primaryStorageId,document.storageProvider) : null);
}
function referencePatch(reference, document) {
  const link=reference.provider==="drive"?"https://drive.google.com/file/d/"+reference.fileId+"/view":null;
  const legacyDriveAlias=reference.provider==="drive"&&(
    document.legacyPrimaryStorageAlias===true||
    (!document.fileId&&!document.storageReference&&Boolean(document.primaryStorageId))
  );
  return {
    storageReference:reference,
    storageProvider:reference.provider,
    legacyPrimaryStorageAlias:legacyDriveAlias,
    fileId:reference.provider==="drive"?reference.fileId:null,
    fileUrl:reference.provider==="drive"?"drive://"+reference.fileId:null,
    webViewLink:link,
    archiveFileWebViewLink:link,
    primaryStorageId:reference.provider==="r2"?reference.primaryStorageId:(legacyDriveAlias?reference.fileId:null)
  };
}
async function writeAudit(ctx, user, documentId, action, beforeBytes, afterBytes) {
  const entry = buildAuditEntry({
    user, documentId, action,
    sha256Before: await sha256(beforeBytes),
    sha256After: await sha256(afterBytes)
  });
  const id = "stamp-" + randomHex(12);
  await ctx.meta.create("stampAudit", id, entry);
  return id;
}

async function stampDocument(request, ctx, user, documentId) {
  const meta=documentMeta(ctx),storage=storageReferences(ctx);
  const document = await meta.get("documents", documentId);
  const reference = document && documentReference({...document,__storageReferences:storage});
  const issued = String(document?.issuanceStatus||"").toUpperCase()==="ISSUED";
  if (!document || (!issued && document.status !== "Stored") || !reference) {
    throw new HttpError(404, "Stored or issued document not found.");
  }
  const currentBytes = await storage.read(reference);
  if (!currentBytes) throw new HttpError(502, "The stored document bytes are missing.");

  const originalReference = document.stampOriginalStorageRef
    ? storage.normalize(document.stampOriginalStorageRef)
    : document.stampOriginalStorageId
      ? legacyStorageReference(storage,document.stampOriginalStorageId,document.stampOriginalStorageProvider)
      : reference;
  const originalBytes = await storage.read(originalReference);
  if (!originalBytes) throw new HttpError(502, "The preserved original document bytes are missing.");
  const format = detectFormat(originalBytes, document.fileName);
  const originalHash = await storage.hash(originalBytes);
  if (document.stampOriginalSha256 && originalHash !== String(document.stampOriginalSha256).toLowerCase()) {
    throw new HttpError(409, "The preserved original document failed SHA-256 verification.");
  }
  if (!document.stampOriginalSha256 && document.hash && await storage.hash(currentBytes) !== String(document.hash).toLowerCase()) {
    throw new HttpError(409, "The stored document failed SHA-256 verification before stamping.");
  }

  const asset = await ctx.meta.get("stampAssets", ASSET_ID);
  if (!asset?.storageId || asset.enabled !== true) {
    throw new HttpError(409, "The Executive Director stamp image is not available or is disabled.");
  }
  const stampImage = await ctx.storage.get(asset.storageId);
  if (!stampImage) throw new HttpError(502, "The stored Executive Director stamp image is missing.");
  const body = await request.json().catch(() => ({}));
  const placement = body?.placement && typeof body.placement === "object" ? body.placement : {};
  const stampedBytes = format === "pdf"
    ? await stampPdf(originalBytes, stampImage, placement)
    : await stampDocx(originalBytes, stampImage, placement);
  const stampedHash = await storage.hash(stampedBytes);

  const stampedReference = await storage.write(reference,{
    path:storagePath("documents",documentId,document.fileName),
    bytes:stampedBytes,
    contentType:format==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    metadata:{irpaGovernance:true,irpaDocumentLifecycle:true,irpaIssuedDocument:true,documentId,purpose:"executive-director-stamped-copy",sha256:stampedHash,ownerUid:document.ownerUid||""}
  });
  let auditId;
  try {
    auditId = await writeAudit(ctx, user, documentId, "STAMP", currentBytes, stampedBytes);
    await meta.update("documents", documentId, {
      ...referencePatch(stampedReference,document),
      hash:stampedHash,
      sha256:stampedHash,
      stampOriginalStorageRef:originalReference,
      stampOriginalStorageProvider:originalReference.provider,
      stampHistoryStorageRefs:[...(Array.isArray(document.stampHistoryStorageRefs)?document.stampHistoryStorageRefs:[]),stampedReference],
      stampOriginalStorageId:originalReference.provider==="r2"?originalReference.primaryStorageId:(document.legacyPrimaryStorageAlias===true||(!document.fileId&&!document.storageReference&&Boolean(document.primaryStorageId)&&!storage.hasR2)?originalReference.fileId:null),
      stampOriginalSha256:originalHash,
      stampAppliedBy:user.uid,
      stampAppliedAt:ctx.now().toISOString()
    });
  } catch (error) {
    if (auditId) await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    throw error;
  }
  // The source object is immutable: the stamped copy is a new object and the original remains stored.
  return {ok:true,documentId,format,sha256:stampedHash,originalSha256:originalHash,auditId,storageProvider:stampedReference.provider};
}

async function removeStamp(ctx, user, documentId) {
  const meta=documentMeta(ctx),storage=storageReferences(ctx);
  const document=await meta.get("documents",documentId);
  const currentReference=document&&documentReference({...document,__storageReferences:storage});
  if(!document||(!document.issuanceStatus&&document.status!=="Stored")||!currentReference) {
    throw new HttpError(404,"Stored or issued document not found.");
  }
  const originalReference=document.stampOriginalStorageRef
    ? storage.normalize(document.stampOriginalStorageRef)
    : document.stampOriginalStorageId
      ? legacyStorageReference(storage,document.stampOriginalStorageId,document.stampOriginalStorageProvider)
      : null;
  if(!originalReference||!document.stampOriginalSha256) {
    throw new HttpError(409,"This document has no removable Executive Director stamp.");
  }
  const currentBytes=await storage.read(currentReference);
  const originalBytes=await storage.read(originalReference);
  if(!currentBytes||!originalBytes)throw new HttpError(502,"The stamped document or preserved original is missing.");
  const restoredBytes=await restoreOriginal(originalBytes,document.stampOriginalSha256);
  const restoredHash=await storage.hash(restoredBytes);
  let auditId;
  try {
    auditId=await writeAudit(ctx,user,documentId,"REMOVE_STAMP",currentBytes,restoredBytes);
    await meta.update("documents",documentId,{
      ...referencePatch(originalReference,document),
      hash:restoredHash,
      sha256:restoredHash,
      stampOriginalStorageRef:null,
      stampOriginalStorageProvider:null,
      stampOriginalStorageId:null,
      stampOriginalSha256:null,
      stampAppliedBy:null,
      stampAppliedAt:null
    });
  } catch(error) {
    if(auditId)await ctx.meta.delete("stampAudit",auditId).catch(()=>{});
    throw error;
  }
  // Removing the stamp restores the immutable original reference; neither object is deleted.
  return {ok:true,documentId,restoredSha256:restoredHash,verified:true,auditId,storageProvider:originalReference.provider};
}

async function cleanupFixture(ctx,user,documentId){
  let meta=documentMeta(ctx),document=await meta.get("documents",documentId);
  // Older stamp canaries wrote upload fixtures to the Durable Object metadata
  // store. Permit cleanup of those exact marked DOC-*-CANARY-* records only.
  if(!document&&ctx.meta&&ctx.meta!==meta){
    const legacy=await ctx.meta.get("documents",documentId);
    if(legacy){meta=ctx.meta;document=legacy;}
  }
  if(!document||!/^DOC-[A-Za-z0-9_-]*CANARY-[A-Za-z0-9_-]*$/.test(documentId)||document.ownerUid!==user.uid||document.fixture!==true){
    throw new HttpError(403,"Only a marked document-canary fixture owned by this ED account may be cleaned up.");
  }
  const refs=[document.storageReference,document.stampOriginalStorageRef,
    ...(Array.isArray(document.stampHistoryStorageRefs)?document.stampHistoryStorageRefs:[]),
    document.fileId?{provider:"drive",fileId:document.fileId}:null,
    document.primaryStorageId?legacyStorageReference(storageReferences(ctx),document.primaryStorageId,document.storageProvider):null,
    document.stampOriginalStorageId?legacyStorageReference(storageReferences(ctx),document.stampOriginalStorageId,document.stampOriginalStorageProvider):null,
    ...(Array.isArray(document.archives)?document.archives.map(item=>item?.id?{provider:"drive",fileId:item.id}:null):[])];
  const unique=new Map();
  for(const raw of refs){const ref=storageReferences(ctx).normalize(raw);if(ref)unique.set(ref.provider==="drive"?"drive:"+ref.fileId:"r2:"+ref.primaryStorageId,ref);}
  for(const ref of unique.values()){
    if(ref.provider==="drive")await ctx.storage.delete(ref.fileId);
    else if(ctx.r2Storage?.delete)await ctx.r2Storage.delete(ref.primaryStorageId);
  }
  for(const row of await ctx.meta.list("stampAudit"))if(row.documentId===documentId)await ctx.meta.delete("stampAudit",row.id);
  await meta.delete("documents",documentId);
  return{ok:true,documentId,cleaned:true,removedStorageObjects:unique.size};
}

async function cleanupOwnedStampCanaryFixtures(ctx,user){
  if(typeof ctx.meta?.list!=="function")throw new HttpError(503,"Stamp canary fixture index is unavailable.");
  const rows=await ctx.meta.list("documents");
  const targets=rows.filter(row=>
    /^DOC-STAMP-CANARY-[A-Za-z0-9_-]+$/.test(String(row.id||""))&&
    row.ownerUid===user.uid&&row.fixture===true
  );
  const cleaned=[];
  for(const row of targets)cleaned.push(await cleanupFixture(ctx,user,String(row.id)));
  return{ok:true,cleaned:cleaned.length,documentIds:cleaned.map(row=>row.documentId)};
}

export async function routeStampRequest(request, ctx) {
  const { pathname } = new URL(request.url);
  const bulkCleanup=pathname==="/api/documents/cleanup-stamp-canary-fixtures";
  const match = pathname.match(/^\/api\/documents\/([A-Za-z0-9_-]{3,64})\/(stamp|remove-stamp|cleanup-fixture)$/);
  if (!match&&!bulkCleanup) return null;
  if (request.method !== "POST") throw new HttpError(405, "Method not allowed.");
  const authenticatedUser=await requireUser(request,ctx);
  // Fixture cleanup is owner-scoped, not a stamp mutation: allow the authenticated
  // creator of an explicitly marked DOC-*-CANARY-* fixture to remove only that
  // fixture. STAMP and REMOVE_STAMP remain strictly Executive Director-only.
  if(match[2]==="cleanup-fixture")return Response.json(await cleanupFixture(ctx,authenticatedUser,match[1]));
  const user=await authorizeStampUser(authenticatedUser,ctx);
  if(bulkCleanup)return Response.json(await cleanupOwnedStampCanaryFixtures(ctx,user));
  if(match[2]==="stamp")return Response.json(await stampDocument(request,ctx,user,match[1]));
  return Response.json(await removeStamp(ctx,user,match[1]));
}
