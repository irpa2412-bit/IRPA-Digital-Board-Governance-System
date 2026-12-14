// @role-capability institutional-document-stamp
import { HttpError, randomHex, requireUser } from "./util.mjs";
import { authorizeStampUser, buildAuditEntry } from "./stampAudit.mjs";
import { detectFormat, stampPdf, stampDocx, sha256, restoreOriginal } from "./stampCore.mjs";

const ASSET_ID = "executive-director";
const safeName = value => String(value || "document").replace(/[\\/:*?"<>|\\r\\n]/g, "-").slice(0, 160);
const storagePath = (kind, documentId, fileName) =>
  "executive-director-stamp/" + kind + "/" + documentId + "-" + randomHex(10) + "-" + safeName(fileName);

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
  const document = await ctx.meta.get("documents", documentId);
  if (!document || document.status !== "Stored" || !document.primaryStorageId) {
    throw new HttpError(404, "Stored document not found.");
  }
  const currentBytes = await ctx.storage.get(document.primaryStorageId);
  if (!currentBytes) throw new HttpError(502, "The stored document bytes are missing.");

  const originalId = document.stampOriginalStorageId || null;
  const originalBytes = originalId ? await ctx.storage.get(originalId) : currentBytes;
  if (!originalBytes) throw new HttpError(502, "The preserved original document bytes are missing.");
  const format = detectFormat(originalBytes, document.fileName);
  const originalHash = await sha256(originalBytes);
  if (originalId && originalHash !== String(document.stampOriginalSha256 || "").toLowerCase()) {
    throw new HttpError(409, "The preserved original document failed SHA-256 verification.");
  }
  if (!originalId && document.hash && await sha256(currentBytes) !== String(document.hash).toLowerCase()) {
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
  const stampedHash = await sha256(stampedBytes);

  const savedOriginal = originalId ? null : await ctx.storage.put({
    path: storagePath("originals", documentId, document.fileName),
    bytes: originalBytes,
    contentType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    metadata: { documentId, purpose: "immutable-pre-stamp-original", sha256: originalHash, ownerUid: document.ownerUid || "" }
  });
  let stampedStorage;
  let auditId;
  try {
    stampedStorage = await ctx.storage.put({
      path: storagePath("documents", documentId, document.fileName),
      bytes: stampedBytes,
      contentType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      metadata: { documentId, purpose: "executive-director-stamped-copy", sha256: stampedHash, ownerUid: document.ownerUid || "" }
    });
    auditId = await writeAudit(ctx, user, documentId, "STAMP", currentBytes, stampedBytes);
    await ctx.meta.update("documents", documentId, {
      primaryStorageId: stampedStorage.id,
      hash: stampedHash,
      stampOriginalStorageId: originalId || savedOriginal.id,
      stampOriginalSha256: originalHash,
      stampAppliedBy: user.uid,
      stampAppliedAt: ctx.now().toISOString()
    });
  } catch (error) {
    if (auditId) await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    if (stampedStorage?.id) await ctx.storage.delete(stampedStorage.id).catch(() => {});
    if (savedOriginal?.id) await ctx.storage.delete(savedOriginal.id).catch(() => {});
    throw error;
  }
  await ctx.storage.delete(document.primaryStorageId).catch(() => {});
  return { ok: true, documentId, format, sha256: stampedHash, originalSha256: originalHash, auditId };
}

async function removeStamp(ctx, user, documentId) {
  const document = await ctx.meta.get("documents", documentId);
  if (!document || document.status !== "Stored" || !document.primaryStorageId) {
    throw new HttpError(404, "Stored document not found.");
  }
  if (!document.stampOriginalStorageId || !document.stampOriginalSha256) {
    throw new HttpError(409, "This document has no removable Executive Director stamp.");
  }
  const currentBytes = await ctx.storage.get(document.primaryStorageId);
  const originalBytes = await ctx.storage.get(document.stampOriginalStorageId);
  if (!currentBytes || !originalBytes) throw new HttpError(502, "The stamped document or preserved original is missing.");
  const restoredBytes = await restoreOriginal(originalBytes, document.stampOriginalSha256);
  const restoredHash = await sha256(restoredBytes);
  const restoredStorage = await ctx.storage.put({
    path: storagePath("restored", documentId, document.fileName),
    bytes: restoredBytes,
    contentType: detectFormat(restoredBytes, document.fileName) === "pdf"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    metadata: { documentId, purpose: "verified-restored-original", sha256: restoredHash, ownerUid: document.ownerUid || "" }
  });
  let auditId;
  try {
    auditId = await writeAudit(ctx, user, documentId, "REMOVE_STAMP", currentBytes, restoredBytes);
    await ctx.meta.update("documents", documentId, {
      primaryStorageId: restoredStorage.id,
      hash: restoredHash,
      stampOriginalStorageId: null,
      stampOriginalSha256: null,
      stampAppliedBy: null,
      stampAppliedAt: null
    });
  } catch (error) {
    if (auditId) await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    await ctx.storage.delete(restoredStorage.id).catch(() => {});
    throw error;
  }
  await ctx.storage.delete(document.primaryStorageId).catch(() => {});
  await ctx.storage.delete(document.stampOriginalStorageId).catch(() => {});
  return { ok: true, documentId, restoredSha256: restoredHash, verified: true, auditId };
}

async function cleanupFixture(ctx,user,documentId){
  // Cleanup is still behind the unchanged server-verified ED authority check above.
  // It may remove only fixture records owned by this exact authenticated canary user.
  const document=await ctx.meta.get("documents",documentId);
  if(!document||!documentId.startsWith("DOC-STAMP-CANARY-")||document.ownerUid!==user.uid||document.fixture!==true){
    throw new HttpError(403,"Only a marked stamp-canary fixture document may be cleaned up.");
  }
  const storageIds=new Set([document.primaryStorageId,document.stampOriginalStorageId,...(Array.isArray(document.archives)?document.archives.map(item=>item?.id):[])].filter(Boolean));
  for(const id of storageIds)await ctx.storage.delete(id);
  for(const row of await ctx.meta.list("stampAudit"))if(row.documentId===documentId)await ctx.meta.delete("stampAudit",row.id);
  await ctx.meta.delete("documents",documentId);
  return{ok:true,documentId,cleaned:true,removedStorageObjects:storageIds.size};
}

export async function routeStampRequest(request, ctx) {
  const { pathname } = new URL(request.url);
  const match = pathname.match(/^\/api\/documents\/([A-Za-z0-9_-]{3,64})\/(stamp|remove-stamp|cleanup-fixture)$/);
  if (!match) return null;
  if (request.method !== "POST") throw new HttpError(405, "Method not allowed.");
  const user = await authorizeStampUser(await requireUser(request, ctx), ctx);
  if(match[2]==="stamp")return Response.json(await stampDocument(request,ctx,user,match[1]));
  if(match[2]==="remove-stamp")return Response.json(await removeStamp(ctx,user,match[1]));
  return Response.json(await cleanupFixture(ctx,user,match[1]));
}
