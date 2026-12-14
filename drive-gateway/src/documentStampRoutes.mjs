import { HttpError, randomHex, requireUser } from "./util.mjs";
import { buildStampAuditEntry } from "./documentStamp.mjs";
import { authorizeStampUser } from "./stampAudit.mjs";
import { stampPdf, stampDocx, detectFormat, sha256, restoreOriginal } from "./stampCore.mjs";

const ASSET_ID = "executive-director";
const isPng = bytes => bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
const isJpeg = bytes => bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
const eatTimestamp = date => new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
}).format(date) + " EAT";
const safeFileName = value => String(value || "document").replace(/[\\/:*?"<>|\r\n]/g, "-").slice(0, 160);
const assetPath = (suffix, name) => "executive-director-stamp/" + suffix + "/" + name;

async function readStampImage(request) {
  let form;
  try { form = await request.formData(); } catch { throw new HttpError(400, "A stamp image file is required."); }
  const file = form.get("file") || form.get("stampImage");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") throw new HttpError(400, "A stamp image file is required.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPng(bytes) && !isJpeg(bytes)) throw new HttpError(415, "The stamp image must be a PNG or JPEG file.");
  return { bytes, contentType: isPng(bytes) ? "image/png" : "image/jpeg", fileName: safeFileName(file.name) };
}

async function writeAudit(ctx, user, documentId, action, beforeBytes, afterBytes) {
  const now = ctx.now();
  const entry = await buildStampAuditEntry({ user, documentId, action, beforeBytes, afterBytes, now });
  const auditId = "stamp-" + randomHex(12);
  await ctx.meta.create("stampAudit", auditId, { ...entry, timestampEAT: eatTimestamp(now) });
  return auditId;
}

async function stampDocument(request, ctx, user, documentId) {
  const document = await ctx.meta.get("documents", documentId);
  if (!document || document.status !== "Stored" || !document.primaryStorageId) throw new HttpError(404, "Stored document not found.");
  const currentBytes = await ctx.storage.get(document.primaryStorageId);
  if (!currentBytes) throw new HttpError(502, "The stored document bytes are missing.");
  const existingOriginalId = document.stampOriginalStorageId || null;
  if (!existingOriginalId && document.hash && await sha256(currentBytes) !== String(document.hash).toLowerCase()) {
    throw new HttpError(409, "The stored document failed SHA-256 verification before stamping.");
  }
  const originalBytes = existingOriginalId ? await ctx.storage.get(existingOriginalId) : currentBytes;
  if (!originalBytes) throw new HttpError(502, "The preserved original document bytes are missing.");
  const originalHash = await sha256(originalBytes);
  if (existingOriginalId && originalHash !== String(document.stampOriginalSha256 || "")) throw new HttpError(409, "The preserved original document failed SHA-256 verification.");
  const asset = await ctx.meta.get("stampAssets", ASSET_ID);
  if (!asset?.storageId || asset.enabled !== true) throw new HttpError(409, "The Executive Director stamp image is not available or is disabled.");
  if (!asset.inkStorageId) throw new HttpError(409, "Save the Executive Director stamp ink setting before stamping this document.");
  const selectedStampStorageId = asset.inkStorageId;
  const stampImage = await ctx.storage.get(selectedStampStorageId);
  if (!stampImage) throw new HttpError(502, "The stored Executive Director stamp image is missing.");
  if (asset.inkStorageId && asset.inkSha256 && await sha256(stampImage) !== String(asset.inkSha256).toLowerCase()) throw new HttpError(409, "The derived stamp ink image failed SHA-256 verification.");
  const body = await request.json().catch(() => ({}));
  const placement = body?.placement && typeof body.placement === "object" ? body.placement : {};
  const format = detectFormat(originalBytes, document.fileName);
  const stampedBytes = format === "pdf"
    ? await stampPdf(originalBytes, stampImage, placement)
    : await stampDocx(originalBytes, stampImage, placement);
  const stampedHash = await sha256(stampedBytes);
  const originalStorage = existingOriginalId ? null : await ctx.storage.put({
    path: assetPath("originals", documentId + "-" + randomHex(10) + "-" + safeFileName(document.fileName)),
    bytes: originalBytes,
    contentType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    metadata: { documentId, purpose: "immutable-pre-stamp-original", sha256: originalHash, ownerUid: document.ownerUid || "" }
  });
  let stampedStorage;
  let auditId;
  try {
    stampedStorage = await ctx.storage.put({
      path: assetPath("documents", documentId + "-" + randomHex(10) + "-" + safeFileName(document.fileName)),
      bytes: stampedBytes,
      contentType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      metadata: { documentId, purpose: "executive-director-stamped-copy", sha256: stampedHash, ownerUid: document.ownerUid || "" }
    });
    auditId = await writeAudit(ctx, user, documentId, "STAMP", currentBytes, stampedBytes);
    await ctx.meta.update("documents", documentId, {
      primaryStorageId: stampedStorage.id,
      hash: stampedHash,
      stampOriginalStorageId: existingOriginalId || originalStorage.id,
      stampOriginalSha256: originalHash,
      stampAppliedBy: user.uid,
      stampAppliedAt: ctx.now().toISOString(),
      stampImageId: ASSET_ID
    });
  } catch (error) {
    if (auditId) await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    if (stampedStorage?.id) await ctx.storage.delete(stampedStorage.id).catch(() => {});
    if (originalStorage?.id) await ctx.storage.delete(originalStorage.id).catch(() => {});
    throw error;
  }
  if (document.primaryStorageId !== (existingOriginalId || originalStorage?.id)) await ctx.storage.delete(document.primaryStorageId).catch(() => {});
  return { ok: true, documentId, format, sha256: stampedHash, originalSha256: originalHash, auditId };
}

async function removeDocumentStamp(ctx, user, documentId) {
  const document = await ctx.meta.get("documents", documentId);
  if (!document || document.status !== "Stored" || !document.primaryStorageId) throw new HttpError(404, "Stored document not found.");
  if (!document.stampOriginalStorageId || !document.stampOriginalSha256) throw new HttpError(409, "This document has no removable Executive Director stamp.");
  const currentBytes = await ctx.storage.get(document.primaryStorageId);
  const originalBytes = await ctx.storage.get(document.stampOriginalStorageId);
  if (!currentBytes || !originalBytes) throw new HttpError(502, "The stamped document or preserved original is missing.");
  const restoredBytes = await restoreOriginal(originalBytes, document.stampOriginalSha256);
  const restoredHash = await sha256(restoredBytes);
  const auditId = await writeAudit(ctx, user, documentId, "REMOVE_STAMP", currentBytes, restoredBytes);
  try {
    await ctx.meta.update("documents", documentId, {
      primaryStorageId: document.stampOriginalStorageId,
      hash: restoredHash,
      stampOriginalStorageId: null,
      stampOriginalSha256: null,
      stampAppliedBy: null,
      stampAppliedAt: null,
      stampImageId: null
    });
  } catch (error) {
    await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    throw error;
  }
  await ctx.storage.delete(document.primaryStorageId).catch(() => {});
  return { ok: true, documentId, restoredSha256: restoredHash, verified: true, auditId };
}

async function manageStampImage(request, ctx, user, method, pathname) {
  if (pathname === "/api/stamp-image/disable") {
    if (method !== "POST") throw new HttpError(405, "Method not allowed.");
    const asset = await ctx.meta.get("stampAssets", ASSET_ID);
    if (!asset) throw new HttpError(404, "The Executive Director stamp image has not been uploaded.");
    await ctx.meta.update("stampAssets", ASSET_ID, { enabled: false, disabledAt: ctx.now().toISOString(), disabledBy: user.uid });
    return Response.json({ ok: true, enabled: false });
  }
  if (pathname !== "/api/stamp-image") return null;
  if (method === "GET") {
    const asset = await ctx.meta.get("stampAssets", ASSET_ID);
    if (!asset?.storageId) throw new HttpError(404, "The Executive Director stamp image has not been uploaded.");
    const bytes = await ctx.storage.get(asset.storageId);
    if (!bytes) throw new HttpError(502, "The stored Executive Director stamp image is missing.");
    return new Response(bytes, { status: 200, headers: {
      "content-type": asset.contentType || "application/octet-stream",
      "content-disposition": 'inline; filename="' + safeFileName(asset.fileName || "executive-director-stamp") + '"',
      "cache-control": "no-store, private", "x-content-type-options": "nosniff",
      "x-irpa-stamp-enabled": String(asset.enabled === true)
    }});
  }
  if (method === "POST" || method === "PUT") {
    const image = await readStampImage(request);
    const previous = await ctx.meta.get("stampAssets", ASSET_ID);
    const stored = await ctx.storage.put({
      path: assetPath("images", randomHex(12) + (image.contentType === "image/png" ? ".png" : ".jpg")),
      bytes: image.bytes, contentType: image.contentType,
      metadata: { purpose: "executive-director-stamp-image", uploadedBy: user.uid }
    });
    try {
      const record = {
        storageId: stored.id, contentType: image.contentType, fileName: image.fileName,
        sha256: await sha256(image.bytes), enabled: true,
        uploadedBy: user.uid, uploadedAt: ctx.now().toISOString(),
        replacedStorageId: previous?.storageId || null
      };
      if (previous) await ctx.meta.update("stampAssets", ASSET_ID, record);
      else await ctx.meta.create("stampAssets", ASSET_ID, record);
    } catch (error) {
      await ctx.storage.delete(stored.id).catch(() => {});
      throw error;
    }
    if (previous?.storageId) await ctx.storage.delete(previous.storageId).catch(() => {});
    return Response.json({ ok: true, enabled: true, contentType: image.contentType, sha256: await sha256(image.bytes) }, { status: previous ? 200 : 201 });
  }
  if (method === "DELETE") {
    const asset = await ctx.meta.get("stampAssets", ASSET_ID);
    if (!asset) throw new HttpError(404, "The Executive Director stamp image has not been uploaded.");
    await ctx.meta.delete("stampAssets", ASSET_ID);
    await ctx.storage.delete(asset.storageId).catch(() => {});
    return Response.json({ ok: true, removed: true });
  }
  throw new HttpError(405, "Method not allowed.");
}

export async function routeStampRequest(request, ctx) {
  const { pathname } = new URL(request.url);
  const documentMatch = pathname.match(/^\/api\/documents\/([A-Za-z0-9_-]{3,64})\/(stamp|remove-stamp)$/);
  const imageRoute = pathname === "/api/stamp-image" || pathname === "/api/stamp-image/disable";
  if (!documentMatch && !imageRoute) return null;
  const user = await authorizeStampUser(await requireUser(request, ctx), ctx, request);
  if (documentMatch) {
    if (request.method !== "POST") throw new HttpError(405, "Method not allowed.");
    return documentMatch[2] === "stamp"
      ? Response.json(await stampDocument(request, ctx, user, documentMatch[1]))
      : Response.json(await removeDocumentStamp(ctx, user, documentMatch[1]));
  }
  return manageStampImage(request, ctx, user, request.method, pathname);
}
