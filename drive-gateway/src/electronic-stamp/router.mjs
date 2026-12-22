import { stampPdf, sha256 } from "../stampCore.mjs";
import { normalizeGatewayAuthority } from "../signatureAuthority.mjs";

const VERSION_COLLECTION = "stampVersions_versions";
const ENVELOPE_COLLECTION = "stampVersions_envelopes";
const AUDIT_COLLECTION = "stampVersions_audit";
const clean = value => String(value ?? "").trim();
const safeId = value => clean(value).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
const error = (status, message, code = "ELECTRONIC_STAMP_REQUEST_FAILED") =>
  Object.assign(new Error(message), { status, code });
const json = (status, body, headers = {}) => Response.json(body, {
  status,
  headers: { "cache-control": "no-store", ...headers }
});
const versionIdFor = (envelopeId, versionNumber) =>
  safeId(envelopeId) + "-v" + String(versionNumber).padStart(4, "0");
const myDocumentIdFor = (envelopeId, versionNumber) =>
  "STAMP-" + safeId(envelopeId) + "-V" + String(versionNumber).padStart(4, "0");

function validateRequestId(value) {
  const requestId = clean(value);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,119}$/.test(requestId)) {
    throw error(400, "A requestId of 8–120 safe characters is required.", "STAMP_REQUEST_ID_INVALID");
  }
  return requestId;
}

function validatePlacement(body = {}) {
  const page = Number(body.page ?? 1);
  const x = Number(body.x ?? 36);
  const y = Number(body.y ?? 36);
  const width = Number(body.width ?? 120);
  const height = Number(body.height ?? 48);
  const rotation = Number(body.rotation ?? 0);
  const opacity = Number(body.opacity ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > 500 ||
      ![x, y, width, height, rotation, opacity].every(Number.isFinite) ||
      width <= 0 || height <= 0 || rotation < -3600 || rotation > 3600 ||
      opacity < 0 || opacity > 1) {
    throw error(400, "Stamp page, position, size, rotation or opacity is invalid.", "STAMP_PLACEMENT_INVALID");
  }
  return { page, x, y, width, height, rotation, opacity };
}

async function readOriginal(context, envelopeId, user) {
  const original = await context.signedDocuments.readCompletedPdf(envelopeId, user);
  if (original?.sealVerified !== true) throw error(409, "The completed signed PDF seal has not been verified.", "SIGNED_ORIGINAL_SEAL_UNVERIFIED");
  if (!(original?.bytes instanceof Uint8Array) || !original.bytes.length) {
    throw error(409, "The verified completed signed PDF is unavailable.", "SIGNED_ORIGINAL_UNAVAILABLE");
  }
  const originalHash = await sha256(original.bytes);
  if (originalHash !== String(original.hash || "").toLowerCase()) {
    throw error(409, "The signed original failed SHA-256 verification.", "SIGNED_ORIGINAL_HASH_MISMATCH");
  }
  const sealFinalHash = String(original.sealFinalHash || "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sealFinalHash) || originalHash !== sealFinalHash) {
    throw error(409, "The signed original does not match the verified canonical signature seal.", "SIGNED_ORIGINAL_SEAL_HASH_MISMATCH");
  }
  if (String(original.envelope?.id || "") !== envelopeId) {
    throw error(409, "The completed signed PDF envelope identity does not match the request.", "SIGNED_ORIGINAL_ENVELOPE_MISMATCH");
  }
  if (!original.envelope?.ownerUid) {
    throw error(409, "The completed envelope has no verified owner UID.", "SIGNED_ORIGINAL_OWNER_MISSING");
  }
  return { ...original, originalHash };
}

async function readStampImage(context, user) {
  const stamp = await context.stampImages.readEnabled(user);
  if (stamp?.enabled !== true || !(stamp.bytes instanceof Uint8Array) || !stamp.bytes.length) {
    throw error(409, "An enabled Executive Director stamp image with saved ink settings is required.", "STAMP_IMAGE_NOT_ENABLED");
  }
  const actualHash = await sha256(stamp.bytes);
  if (actualHash !== String(stamp.sha256 || "").toLowerCase()) {
    throw error(409, "The stored Executive Director stamp image failed SHA-256 verification.", "STAMP_IMAGE_HASH_MISMATCH");
  }
  return { ...stamp, sha256: actualHash };
}

async function getVersions(context, envelopeId) {
  const rows = await context.firestore.list(VERSION_COLLECTION, "envelopeId", envelopeId, 100);
  return (Array.isArray(rows) ? rows : [])
    .filter(row => row.envelopeId === envelopeId)
    .sort((a, b) => Number(a.versionNumber || 0) - Number(b.versionNumber || 0));
}

async function getOrCreateEnvelope(context, original, now) {
  const envelopeId = original.envelope.id;
  const ownerUid = original.envelope.ownerUid;
  let record = await context.firestore.get(ENVELOPE_COLLECTION, envelopeId);
  if (record) {
    if (record.ownerUid !== ownerUid || record.originalSha256 !== original.originalHash) {
      throw error(409, "The stamp-version record does not match the verified signed original.", "STAMP_ENVELOPE_INTEGRITY_CONFLICT");
    }
    return record;
  }
  const initial = {
    envelopeId,
    ownerUid,
    sourceDocumentId: original.envelope.documentId || null,
    originalSha256: original.originalHash,
    originalCompletedAt: original.completedAt || original.envelope.completedAt || null,
    currentVersion: 0,
    activeVersionId: null,
    createdAt: now,
    updatedAt: now
  };
  try {
    await context.firestore.create(ENVELOPE_COLLECTION, envelopeId, initial);
  } catch (cause) {
    record = await context.firestore.get(ENVELOPE_COLLECTION, envelopeId);
    if (!record) throw cause;
    if (record.ownerUid !== ownerUid || record.originalSha256 !== original.originalHash) {
      throw error(409, "The stamp-version record conflicts with the verified signed original.", "STAMP_ENVELOPE_INTEGRITY_CONFLICT");
    }
    return record;
  }
  return initial;
}

async function writeAudit(context, version, action, user) {
  const auditId = version.auditId || (version.versionId + "-audit");
  const fields = {
    auditId,
    envelopeId: version.envelopeId,
    versionId: version.versionId,
    versionNumber: version.versionNumber,
    requestId: version.requestId,
    actorUid: user.uid,
    action,
    originalSha256: version.originalSha256,
    stampedSha256: version.stampedSha256,
    stampImageSha256: version.stampImageSha256 || null,
    position: version.position || null,
    occurredAt: version.createdAt,
    occurredAtEAT: new Date(new Date(version.createdAt).getTime() + 3 * 60 * 60 * 1000).toISOString().replace("Z", "+03:00"),
    timezone: "Africa/Dar_es_Salaam"
  };
  const matches = existing => Boolean(existing) && Object.entries(fields).every(([key, value]) =>
    JSON.stringify(existing[key] ?? null) === JSON.stringify(value ?? null)
  );
  const existing = await context.firestore.get(AUDIT_COLLECTION, auditId);
  if (existing) {
    if (!matches(existing)) throw error(409, "The deterministic stamp audit ID is occupied by different evidence.", "STAMP_AUDIT_ID_CONFLICT");
    return auditId;
  }
  try {
    await context.audit.write(auditId, fields);
  } catch (cause) {
    const raced = await context.firestore.get(AUDIT_COLLECTION, auditId);
    if (!matches(raced)) throw cause;
  }
  return auditId;
}
async function ensureMyDocument(context, version, user) {
  const documentId = myDocumentIdFor(version.envelopeId, version.versionNumber);
  await context.myDocuments.createStampedVersionRecord({
    documentId,
    envelopeId: version.envelopeId,
    versionId: version.versionId,
    versionNumber: version.versionNumber,
    ownerUid: version.ownerUid,
    storageId: version.storageId,
    storagePath: version.storagePath,
    fileName: version.fileName,
    title: version.title,
    contentType: "application/pdf",
    fileSize: Number(version.fileSize || 0),
    sha256: version.stampedSha256,
    originalSha256: version.originalSha256,
    stampImageSha256: version.stampImageSha256 || null,
    position: version.position || null,
    createdAt: version.createdAt,
    operation: version.operation
  }, user);
  return documentId;
}

async function completeVersionSideEffects(context, version, user) {
  await ensureMyDocument(context, version, user);
  await writeAudit(context, version, version.operation === "RESTORE" ? "STAMP_VERSION_RESTORED" : "STAMP_VERSION_APPLIED", user);
}

async function updateEnvelopeCurrent(context, envelopeRecord, version, now) {
  const currentVersion = Number(envelopeRecord.currentVersion || 0);
  if (version.versionNumber <= currentVersion) return;
  await context.firestore.update(ENVELOPE_COLLECTION, version.envelopeId, {
    currentVersion: version.versionNumber,
    activeVersionId: version.versionId,
    lastRequestId: version.requestId,
    updatedAt: now
  });
}

async function markPreviousSuperseded(context, versions, nextVersion, now) {
  const active = [...versions].reverse().find(item => item.status === "Active");
  if (!active || active.versionId === nextVersion.versionId) return;
  await context.firestore.update(VERSION_COLLECTION, active.versionId, {
    status: "Superseded",
    supersededBy: nextVersion.versionId,
    supersededAt: now
  });
}

function findIdempotentVersion(versions, requestId) {
  return versions.find(version => version.requestId === requestId) || null;
}

async function persistNewVersion(context, {
  original, stamp, user, requestId, placement, operation, now, envelopeRecord, versions, outputBytes
}) {
  const versionNumber = Math.max(
    Number(envelopeRecord.currentVersion || 0),
    ...versions.map(version => Number(version.versionNumber || 0)),
    0
  ) + 1;
  const versionId = versionIdFor(original.envelope.id, versionNumber);
  const stampedHash = await sha256(outputBytes);
  const fileName = "signed-" + safeId(original.envelope.id) + "-stamped-v" + versionNumber + ".pdf";
  const storagePath = "electronic-stamp/versions/" + versionId + ".pdf";
  const storage = await context.storage.put({
    path: storagePath,
    bytes: outputBytes,
    contentType: "application/pdf",
    metadata: {
      purpose: "immutable-electronic-stamp-version",
      envelopeId: original.envelope.id,
      versionId,
      versionNumber,
      requestId,
      idempotencyKey: original.envelope.id + ":" + requestId,
      originalSha256: original.originalHash,
      stampedSha256: stampedHash,
      stampImageSha256: operation === "APPLY" ? stamp.sha256 : ""
    }
  });
  const readBack = await context.storage.get("electronic-stamp/versions/", storage.id);
  if (!(readBack instanceof Uint8Array) || await sha256(readBack) !== stampedHash) {
    throw error(502, "The newly stored stamped PDF failed SHA-256 read-back verification.", "STAMP_VERSION_READBACK_FAILED");
  }
  const version = {
    envelopeId: original.envelope.id,
    ownerUid: original.envelope.ownerUid,
    versionId,
    versionNumber,
    requestId,
    operation,
    status: "Active",
    storageId: storage.id,
    storagePath,
    fileName,
    title: (original.envelope.title || original.fileName || "Signed document") + " — stamped version " + versionNumber,
    contentType: "application/pdf",
    fileSize: outputBytes.length,
    originalSha256: original.originalHash,
    stampedSha256: stampedHash,
    stampImageSha256: operation === "APPLY" ? stamp.sha256 : null,
    stampImageId: operation === "APPLY" ? (stamp.imageId || "executive-director") : null,
    position: operation === "APPLY" ? placement : null,
    actorUid: user.uid,
    createdAt: now,
    auditId: versionId + "-audit",
    myDocumentId: myDocumentIdFor(original.envelope.id, versionNumber),
    sealVerified: true
  };
  try {
    await context.firestore.create(VERSION_COLLECTION, versionId, version);
  } catch (cause) {
    const existing = await context.firestore.get(VERSION_COLLECTION, versionId);
    if (!existing || existing.requestId !== requestId || existing.stampedSha256 !== stampedHash) throw cause;
    return existing;
  }
  await completeVersionSideEffects(context, version, user);
  await markPreviousSuperseded(context, versions, version, now);
  await updateEnvelopeCurrent(context, envelopeRecord, version, now);
  return version;
}

async function replayExistingVersion(context, version, user, envelopeRecord, versions, now) {
  await completeVersionSideEffects(context, version, user);
  await markPreviousSuperseded(context, versions, version, now);
  await updateEnvelopeCurrent(context, envelopeRecord, version, now);
  return version;
}

async function applyStamp(context, envelopeId, request, user) {
  const body = await request.json().catch(() => ({}));
  const requestId = validateRequestId(body.requestId);
  const placement = validatePlacement(body);
  const now = context.clock().toISOString();
  const existingEnvelope = await context.firestore.get(ENVELOPE_COLLECTION, envelopeId);
  const versions = await getVersions(context, envelopeId);
  const prior = findIdempotentVersion(versions, requestId);
  if (prior) {
    if (existingEnvelope && (existingEnvelope.ownerUid !== prior.ownerUid || existingEnvelope.originalSha256 !== prior.originalSha256)) {
      throw error(409, "The idempotent stamp request no longer matches its envelope record.", "STAMP_ENVELOPE_INTEGRITY_CONFLICT");
    }
    const envelopeRecord = existingEnvelope || {
      envelopeId, ownerUid: prior.ownerUid, originalSha256: prior.originalSha256, currentVersion: 0
    };
    return json(200, { ok: true, idempotent: true, version: await replayExistingVersion(context, prior, user, envelopeRecord, versions, now) });
  }
  const original = await readOriginal(context, envelopeId, user);
  const stamp = await readStampImage(context, user);
  const envelopeRecord = await getOrCreateEnvelope(context, original, now);
  const outputBytes = await stampPdf(original.bytes, stamp.bytes, placement);
  const version = await persistNewVersion(context, {
    original, stamp, user, requestId, placement, operation: "APPLY", now, envelopeRecord, versions, outputBytes
  });
  return json(201, { ok: true, idempotent: false, version });
}

async function previewStamp(context, envelopeId, request, user) {
  const body = await request.json().catch(() => ({}));
  const placement = validatePlacement(body);
  const original = await readOriginal(context, envelopeId, user);
  const stamp = await readStampImage(context, user);
  const bytes = await stampPdf(original.bytes, stamp.bytes, placement);
  const stampedHash = await sha256(bytes);
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": 'inline; filename="stamp-preview.pdf"',
      "cache-control": "no-store, private",
      "x-content-type-options": "nosniff",
      "x-irpa-original-sha256": original.originalHash,
      "x-irpa-stamped-sha256": stampedHash,
      "x-irpa-stamp-preview": "true"
    }
  });
}

async function restoreStamp(context, envelopeId, request, user) {
  const body = await request.json().catch(() => ({}));
  const requestId = validateRequestId(body.requestId);
  const now = context.clock().toISOString();
  const existingEnvelope = await context.firestore.get(ENVELOPE_COLLECTION, envelopeId);
  const versions = await getVersions(context, envelopeId);
  const prior = findIdempotentVersion(versions, requestId);
  if (prior) {
    if (existingEnvelope && (existingEnvelope.ownerUid !== prior.ownerUid || existingEnvelope.originalSha256 !== prior.originalSha256)) {
      throw error(409, "The idempotent stamp request no longer matches its envelope record.", "STAMP_ENVELOPE_INTEGRITY_CONFLICT");
    }
    const envelopeRecord = existingEnvelope || {
      envelopeId, ownerUid: prior.ownerUid, originalSha256: prior.originalSha256, currentVersion: 0
    };
    return json(200, { ok: true, idempotent: true, version: await replayExistingVersion(context, prior, user, envelopeRecord, versions, now) });
  }
  const active = [...versions].reverse().find(version => version.status === "Active");
  if (!active) throw error(409, "There is no active electronic stamp version to restore.", "STAMP_VERSION_NOT_ACTIVE");
  const original = await readOriginal(context, envelopeId, user);
  const envelopeRecord = await getOrCreateEnvelope(context, original, now);
  const version = await persistNewVersion(context, {
    original, stamp: { sha256: null }, user, requestId, placement: null,
    operation: "RESTORE", now, envelopeRecord, versions, outputBytes: original.bytes
  });
  return json(201, { ok: true, idempotent: false, restored: true, version });
}

async function downloadVersion(context, envelopeId, versionId) {
  const version = await context.firestore.get(VERSION_COLLECTION, versionId);
  if (!version || version.envelopeId !== envelopeId) {
    throw error(404, "The stamped document version was not found for this owner.", "STAMP_VERSION_NOT_FOUND");
  }
  const bytes = await context.storage.get("electronic-stamp/versions/", version.storageId);
  if (!(bytes instanceof Uint8Array) || !bytes.length ||
      await sha256(bytes) !== String(version.stampedSha256 || "").toLowerCase()) {
    throw error(409, "The stored stamped PDF failed SHA-256 verification.", "STAMP_VERSION_DOWNLOAD_HASH_MISMATCH");
  }
  const fileName = String(version.fileName || ("stamped-" + versionId + ".pdf")).replace(/[\\r\\n"]/g, "_");
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": 'attachment; filename="' + fileName + '"',
      "cache-control": "no-store",
      "x-irpa-stamp-sha256": version.stampedSha256
    }
  });
}

export async function handleElectronicStampRoute(request, context) {
  if (!context || typeof context.authenticate !== "function" ||
      typeof context.verifyExecutiveDirector !== "function" ||
      typeof context.verifyStampSessionAuthority !== "function" ||
      typeof context.firestore?.get !== "function" ||
      typeof context.firestore?.list !== "function" ||
      typeof context.firestore?.create !== "function" ||
      typeof context.firestore?.update !== "function" ||
      typeof context.storage?.get !== "function" ||
      typeof context.storage?.put !== "function" ||
      typeof context.audit?.write !== "function" ||
      typeof context.clock !== "function" ||
      typeof context.signedDocuments?.readCompletedPdf !== "function" ||
      typeof context.signedDocuments?.listCompleted !== "function" ||
      typeof context.stampImages?.readEnabled !== "function" ||
      typeof context.myDocuments?.createStampedVersionRecord !== "function") {
    return json(503, { ok: false, error: "Electronic stamp module context is unavailable." });
  }
  try {
    const user = await context.authenticate(request);
    const sessionId = clean(request.headers.get("x-irpa-access-session") || request.headers.get("x-irpa-session-id"));
    if (!sessionId) throw error(403, "Select Executive Director access authority before using the electronic stamp.", "STAMP_ED_AUTHORITY_REQUIRED");
    const session = await context.verifyStampSessionAuthority(user, sessionId);
    if (normalizeGatewayAuthority(session?.authorityRole) !== "executive director") {
      throw error(403, "The active access-authority session is not Executive Director.", "STAMP_ED_AUTHORITY_REQUIRED");
    }
    const authority = await context.verifyExecutiveDirector(user);
    if (authority?.verified !== true) throw error(403, "Executive Director identity and authority could not be verified.", "ED_AUTHORITY_REQUIRED");
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/api/electronic-stamp/completed" && request.method === "GET") {
      const requestedLimit = Number(searchParams.get("limit") || 50);
      const requestedOffset = Number(searchParams.get("offset") || 0);
      if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 50 ||
          !Number.isInteger(requestedOffset) || requestedOffset < 0 || requestedOffset > 10000) {
        throw error(400, "Completed-document list limit or offset is invalid.", "STAMP_DOCUMENT_LIST_QUERY_INVALID");
      }
      const result = await context.signedDocuments.listCompleted({ limit: requestedLimit, offset: requestedOffset }, user);
      return json(200, { ok: true, ...result });
    }
    const match = pathname.match(/^\/api\/electronic-stamp\/envelopes\/([A-Za-z0-9_-]{3,120})(?:\/(apply|preview|remove|versions|original)(?:\/([A-Za-z0-9_-]{3,120})\/download)?)?$/);
    if (!match) return json(404, { ok: false, error: "Electronic stamp route not found." });
    const envelopeId = match[1];
    const action = match[2] || "versions";
    const versionId = match[3] || "";
    if (action === "original" && request.method === "GET") {
      const original = await readOriginal(context, envelopeId, user);
      return new Response(original.bytes, {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'inline; filename="completed-signed-original.pdf"',
          "cache-control": "no-store, private",
          "x-content-type-options": "nosniff",
          "x-irpa-original-sha256": original.originalHash
        }
      });
    }
    if (action === "versions" && versionId && request.method === "GET") return await downloadVersion(context, envelopeId, versionId);
    if (action === "versions" && request.method === "GET") {
      const rows = await getVersions(context, envelopeId);
      return json(200, { ok: true, envelopeId, versions: rows });
    }
    if (action === "apply" && request.method === "POST") return await applyStamp(context, envelopeId, request, user);
    if (action === "preview" && request.method === "POST") return await previewStamp(context, envelopeId, request, user);
    if (action === "remove" && request.method === "POST") return await restoreStamp(context, envelopeId, request, user);
    throw error(405, "Method not allowed.", "METHOD_NOT_ALLOWED");
  } catch (cause) {
    return json(Number(cause?.status) >= 400 && Number(cause.status) < 600 ? Number(cause.status) : 500, {
      ok: false,
      error: String(cause?.message || "Electronic stamp request failed.").slice(0, 240),
      code: String(cause?.code || "ELECTRONIC_STAMP_REQUEST_FAILED").slice(0, 80)
    });
  }
}
