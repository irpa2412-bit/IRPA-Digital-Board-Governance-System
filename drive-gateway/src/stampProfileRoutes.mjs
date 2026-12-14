// @role-capability institutional-stamp-profile
import { HttpError, json, randomHex, requireUser } from "./util.mjs";
import { authorizeStampUser, buildAuditEntry } from "./stampAudit.mjs";
import { sha256 } from "./stampCore.mjs";

const ASSET_ID = "executive-director";
const PROFILE_ID = "ADMIN_PROFILE";
const PNG = [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];
const JPEG = [0xff,0xd8,0xff];
const matches = (bytes, signature) => signature.every((value, index) => bytes[index] === value);
function sniffImage(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (matches(bytes, PNG)) return { bytes, contentType: "image/png", extension: "png" };
  if (matches(bytes, JPEG)) return { bytes, contentType: "image/jpeg", extension: "jpg" };
  throw new HttpError(415, "Stamp image must be a valid PNG or JPEG image.");
}
async function audit(ctx, user, action, beforeHash, afterHash) {
  const entry = buildAuditEntry({
    user, documentId: PROFILE_ID, action,
    sha256Before: beforeHash, sha256After: afterHash
  });
  const id = "stamp-profile-" + randomHex(12);
  await ctx.meta.create("stampAudit", id, entry);
  return id;
}
async function upload(request, ctx, user) {
  const bytes = new Uint8Array(await request.arrayBuffer());
  const image = sniffImage(bytes);
  if (!image.bytes.length || image.bytes.length > 2 * 1024 * 1024) {
    throw new HttpError(413, "Stamp image must not exceed 2 MB.");
  }
  const current = await ctx.meta.get("stampAssets", ASSET_ID);
  const oldBytes = current?.storageId ? await ctx.storage.get(current.storageId) : new Uint8Array();
  const beforeHash = oldBytes ? await sha256(oldBytes) : await sha256(new Uint8Array());
  const afterHash = await sha256(image.bytes);
  const stored = await ctx.storage.put({
    path: "executive-director-stamp/profile/" + randomHex(16) + "." + image.extension,
    bytes: image.bytes,
    contentType: image.contentType,
    metadata: { purpose: "executive-director-stamp-image", sha256: afterHash, ownerUid: user.uid }
  });
  let auditId;
  try {
    auditId = await audit(ctx, user, "UPLOAD_STAMP_IMAGE", beforeHash, afterHash);
    const record = {
      storageId: stored.id, contentType: image.contentType,
      sha256: afterHash, enabled: true, updatedBy: user.uid,
      updatedAuthorityRole: user.role,
      updatedAt: ctx.now().toISOString()
    };
    if (current) await ctx.meta.update("stampAssets", ASSET_ID, record);
    else await ctx.meta.create("stampAssets", ASSET_ID, record);
  } catch (error) {
    if (auditId) await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    await ctx.storage.delete(stored.id).catch(() => {});
    throw error;
  }
  if (current?.storageId) await ctx.storage.delete(current.storageId).catch(() => {});
  return json(200, { ok: true, enabled: true, contentType: image.contentType, sha256: afterHash, auditId });
}
async function disable(ctx, user) {
  const current = await ctx.meta.get("stampAssets", ASSET_ID);
  if (!current?.storageId) throw new HttpError(404, "institutional stamp image not found.");
  const bytes = await ctx.storage.get(current.storageId);
  if (!bytes) throw new HttpError(502, "The stored institutional stamp image is missing.");
  const hash = await sha256(bytes);
  const auditId = await audit(ctx, user, "DISABLE_STAMP_IMAGE", hash, hash);
  try {
    await ctx.meta.update("stampAssets", ASSET_ID, {
      ...current, enabled: false, updatedBy: user.uid,
      updatedAt: ctx.now().toISOString()
    });
  } catch (error) {
    await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    throw error;
  }
  return json(200, { ok: true, enabled: false, auditId });
}
async function setInk(request, ctx, user) {
  const current = await ctx.meta.get("stampAssets", ASSET_ID);
  if (!current?.storageId || current.enabled !== true) throw new HttpError(409, "An enabled institutional stamp image is required before setting ink colour.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  const image = sniffImage(bytes);
  if (!image.bytes.length || image.bytes.length > 4 * 1024 * 1024) throw new HttpError(413, "Rendered stamp ink image must not exceed 4 MB.");
  const mode = String(request.headers.get("x-irpa-stamp-ink-mode") || "light-blue");
  const color = String(request.headers.get("x-irpa-stamp-ink-color") || "#5AA9E6");
  if (!["light-blue", "original", "custom"].includes(mode) || !/^#[0-9a-f]{6}$/i.test(color)) throw new HttpError(400, "Stamp ink settings are invalid.");
  const hash = await sha256(image.bytes);
  const stored = await ctx.storage.put({
    path: "executive-director-stamp/ink/" + randomHex(16) + "." + image.extension,
    bytes: image.bytes,
    contentType: image.contentType,
    metadata: { purpose: "derived-stamp-ink-image", sourceSha256: current.sha256, sha256: hash, ownerUid: user.uid, inkMode: mode, inkColor: color }
  });
  const auditId = await audit(ctx, user, "UPDATE_STAMP_INK", current.sha256 || "", hash);
  await ctx.meta.update("stampAssets", ASSET_ID, {
    ...current, inkStorageId: stored.id, inkContentType: image.contentType,
    inkSha256: hash, inkMode: mode, inkColor: color,
    inkUpdatedBy: user.uid, inkUpdatedAuthorityRole: user.role, inkUpdatedAt: ctx.now().toISOString()
  });
  return json(200, { ok: true, mode, color, sha256: hash, auditId });
}
async function getImage(ctx) {
  const current = await ctx.meta.get("stampAssets", ASSET_ID);
  if (!current?.storageId) throw new HttpError(404, "institutional stamp image not found.");
  const bytes = await ctx.storage.get(current.storageId);
  if (!bytes) throw new HttpError(502, "The stored institutional stamp image is missing.");
  const hash = await sha256(bytes);
  if (current.sha256 && hash !== current.sha256) throw new HttpError(409, "The stored stamp image failed SHA-256 verification.");
  return new Response(bytes, { status: 200, headers: {
    "content-type": current.contentType || sniffImage(bytes).contentType,
    "content-length": String(bytes.length),
    "cache-control": "no-store, private",
    "x-content-type-options": "nosniff",
    "x-irpa-stamp-enabled": current.enabled === true ? "true" : "false",
    "x-irpa-stamp-sha256": hash,
    "x-irpa-stamp-ink-mode": current.inkMode || "light-blue",
    "x-irpa-stamp-ink-color": current.inkColor || "#5AA9E6",
    "x-irpa-stamp-ink-saved": current.inkStorageId ? "true" : "false"
  }});
}
async function remove(ctx, user) {
  const current = await ctx.meta.get("stampAssets", ASSET_ID);
  if (!current?.storageId) throw new HttpError(404, "institutional stamp image not found.");
  const bytes = await ctx.storage.get(current.storageId);
  if (!bytes) throw new HttpError(502, "The stored institutional stamp image is missing.");
  const beforeHash = await sha256(bytes);
  const emptyHash = await sha256(new Uint8Array());
  const auditId = await audit(ctx, user, "REMOVE_STAMP_IMAGE", beforeHash, emptyHash);
  try {
    await ctx.meta.delete("stampAssets", ASSET_ID);
  } catch (error) {
    await ctx.meta.delete("stampAudit", auditId).catch(() => {});
    throw error;
  }
  await ctx.storage.delete(current.storageId).catch(() => {});
  return json(200, { ok: true, removed: true, auditId });
}
export async function routeStampProfileRequest(request, ctx) {
  const { pathname } = new URL(request.url);
  const routes = new Map([
    ["/api/admin-profile/upload-stamp-image", "upload"],
    ["/api/admin-profile/set-stamp-ink", "ink"],
    ["/api/admin-profile/disable-stamp-image", "disable"],
    ["/api/admin-profile/stamp-image", "get"],
    ["/api/admin-profile/remove-stamp-image", "remove"]
  ]);
  const action = routes.get(pathname);
  if (!action) return null;
  const expected = action === "get" ? "GET" : "POST";
  if (request.method !== expected) throw new HttpError(405, "Method not allowed.");
  const user = await authorizeStampUser(await requireUser(request, ctx), ctx);
  if (action === "upload") return upload(request, ctx, user);
  if (action === "ink") return setInk(request, ctx, user);
  if (action === "disable") return disable(ctx, user);
  if (action === "get") return getImage(ctx);
  return remove(ctx, user);
}
