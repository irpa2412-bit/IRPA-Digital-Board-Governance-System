"use strict";

const crypto = require("node:crypto");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldPath } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");

const db = getFirestore();
const workspaceSearchCursorSecret = defineSecret("WORKSPACE_SEARCH_CURSOR_SECRET");
const PAGE_SIZE = 25;
const RESULT_TYPES = new Set([
  "portal", "staff_profile", "document", "archive_category", "governance",
  "finance", "evidence", "funding", "communication", "field_record", "gis"
]);

function normalized(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function slug(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}
function addAuthority(authorities, role, record) {
  const cleanRole = String(role || "").trim();
  if (!cleanRole) return;
  const id = String(record?.accessAuthorityId || record?.authorityId || ("IRPA-AUTH-" + slug(cleanRole) + (record?.unit ? "-" + slug(record.unit) : ""))).trim();
  if (!id) return;
  authorities.set(id, { authorityId: id, role: cleanRole });
}
function rolesFrom(record, fields) {
  return [...new Set(fields.flatMap(field => {
    const value = record?.[field];
    return (Array.isArray(value) ? value : [value]).flatMap(item => String(item || "").split(",").map(role => role.trim()).filter(Boolean));
  }))];
}

async function resolveActiveAuthorities(store, uid) {
  // The authenticated Firebase UID is the sole identity key. Email matching is
  // deliberately excluded: an email collision or stale email must never attach
  // another person's register record to this principal.
  const [adminSnap, memberDirect, employeeDirect] = await Promise.all([
    store.collection("adminProfiles").doc(uid).get(),
    store.collection("members").doc(uid).get(),
    store.collection("employees").doc(uid).get()
  ]);
  const admin = adminSnap.exists ? { id: adminSnap.id, ...adminSnap.data() } : null;
  const memberRecords = memberDirect.exists ? [{ id: memberDirect.id, ...memberDirect.data() }] : [];
  const employeeRecords = employeeDirect.exists ? [{ id: employeeDirect.id, ...employeeDirect.data() }] : [];

  const inactiveStatuses = new Set(["inactive", "disabled", "suspended", "expired", "revoked", "terminated", "rejected"]);
  const activeStatuses = new Set(["active", "activated"]);
  const statusesOf = record => [record?.status, record?.employmentStatus, record?.registrationStatus]
    .filter(value => typeof value === "string" && value.trim())
    .map(value => value.trim().toLowerCase());
  const isActiveRegister = record => {
    const statuses = statusesOf(record);
    return statuses.length > 0 && !statuses.some(status => inactiveStatuses.has(status)) &&
      statuses.some(status => activeStatuses.has(status));
  };
  const isActiveAdministrator = record => {
    const statuses = statusesOf(record);
    return record?.active === true && !statuses.some(status => inactiveStatuses.has(status)) &&
      (!statuses.length || statuses.some(status => activeStatuses.has(status)));
  };
  const authorities = new Map();
  if (isActiveAdministrator(admin)) addAuthority(authorities, "Administrator", admin);

  memberRecords.filter(isActiveRegister).forEach(record => {
    const roles = rolesFrom(record, ["roles", "role", "boardPosition"]);
    (roles.length ? roles : [record.boardPosition || "Board Member"])
      .forEach(role => addAuthority(authorities, role, record));
  });
  employeeRecords.filter(isActiveRegister).forEach(record => {
    const roles = rolesFrom(record, ["roles", "role", "assignedRoles", "selectedRoles", "roleAssignments"]);
    const fallback = record.jobTitle || record.position || record.designation || record.title || record.department;
    (roles.length ? roles : [fallback]).filter(Boolean)
      .forEach(role => addAuthority(authorities, role, record));
  });
  return [...authorities.values()];
}

function safeInternalRoute(value) {
  const route = String(value || "").trim();
  if (!route.startsWith("/") || route.startsWith("//") || route.includes("\\") || /[\u0000-\u001f]/.test(route)) return "";
  try {
    const parsed = new URL(route, "https://irpa.invalid");
    return parsed.origin === "https://irpa.invalid" ? route : "";
  } catch {
    return "";
  }
}
function queryHash(query) {
  return crypto.createHash("sha256").update(normalized(query)).digest("hex");
}
function encodeCursor({ uid, authorityId, query, lastId, secret }) {
  if (!secret) throw new HttpsError("failed-precondition", "Server search cursor signing is not configured.");
  const payload = Buffer.from(JSON.stringify({ uid, authorityId, queryHash: queryHash(query), lastId })).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return payload + "." + signature;
}
function decodeCursor(cursor, expected, secret) {
  if (!cursor) return null;
  if (!secret) throw new HttpsError("failed-precondition", "Server search cursor signing is not configured.");
  try {
    const [payload, signature] = String(cursor).split(".");
    if (!payload || !signature) throw new Error("Malformed cursor");
    const expectedSignature = crypto.createHmac("sha256", secret).update(payload).digest();
    const actualSignature = Buffer.from(signature, "base64url");
    if (actualSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(actualSignature, expectedSignature)) {
      throw new Error("Invalid cursor signature");
    }
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (value.uid !== expected.uid || value.authorityId !== expected.authorityId ||
        value.queryHash !== queryHash(expected.query) || typeof value.lastId !== "string" || !value.lastId) {
      throw new Error("Cursor scope mismatch");
    }
    return value.lastId;
  } catch {
    throw new HttpsError("invalid-argument", "The search page cursor is invalid or belongs to a different authority. Start a new search.");
  }
}

async function searchWorkspaceIndex({ store = db, uid, token = {}, authorityId, query, cursor = null, pageSize = PAGE_SIZE, cursorSecret = process.env.WORKSPACE_SEARCH_CURSOR_SECRET }) {
  const q = normalized(query);
  const authorities = await resolveActiveAuthorities(store, uid);
  if (!authorities.some(item => item.authorityId === authorityId)) {
    throw new HttpsError("permission-denied", "The selected access authority is not active for this registered identity.");
  }
  const tokens = [...new Set(q.split(/\s+/).filter(token => token.length >= 2))].slice(0, 10);
  if (!tokens.length) return { groups: {}, results: [], nextCursor: null, hasMore: false };
  const collection = store.collection("workspaceSearchIndex").doc(uid)
    .collection("authorities").doc(authorityId).collection("entries");
  const lastId = decodeCursor(cursor, { uid, authorityId, query: q }, cursorSecret);
  const boundedPageSize = Math.min(Math.max(Math.floor(Number(pageSize) || PAGE_SIZE), 1), PAGE_SIZE);
  let request = collection.where("searchTokens", "array-contains-any", tokens)
    .orderBy(FieldPath.documentId()).limit(boundedPageSize + 1);
  if (lastId) {
    const last = await collection.doc(lastId).get();
    if (!last.exists || last.data()?.principalUid !== uid || last.data()?.authorityId !== authorityId) {
      throw new HttpsError("invalid-argument", "The search page cursor is no longer valid. Start a new search.");
    }
    request = request.startAfter(last);
  }
  const snapshot = await request.get();
  const docs = snapshot.docs.slice(0, boundedPageSize);
  const results = [];
  for (const item of docs) {
    const data = item.data() || {};
    // Defence in depth: the path and every projection must agree with the verified principal and authority.
    if (data.principalUid !== uid || data.authorityId !== authorityId || data.approvedForSearch !== true) continue;
    if (!RESULT_TYPES.has(data.resultType)) continue;
    const title = String(data.title || "").trim();
    const route = safeInternalRoute(data.route);
    if (!title || !route) continue;
    results.push({
      type: data.resultType,
      title: title.slice(0, 180),
      snippet: String(data.approvedSnippet || "").slice(0, 240),
      route
    });
  }
  const hasMore = snapshot.docs.length > docs.length;
  const nextCursor = hasMore && docs.length
    ? encodeCursor({ uid, authorityId, query: q, lastId: docs[docs.length - 1].id, secret: cursorSecret })
    : null;
  const groups = results.reduce((all, result) => {
    (all[result.type] ||= []).push(result);
    return all;
  }, {});
  return { groups, results, nextCursor, hasMore };
}

exports.searchWorkspace = onCall({ region: "us-central1", timeoutSeconds: 20, maxInstances: 20, secrets: [workspaceSearchCursorSecret] }, async request => {
  const uid = String(request.auth?.uid || "").trim();
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to IRPA-DBGS before searching.");
  const authorityId = String(request.data?.activeAuthorityId || "").trim();
  const query = String(request.data?.query || "").trim().slice(0, 160);
  if (!authorityId || !query) throw new HttpsError("invalid-argument", "A search query and active access authority are required.");
  return searchWorkspaceIndex({
    uid,
    token: request.auth?.token || {},
    authorityId,
    query,
    cursor: request.data?.cursor || null,
    pageSize: request.data?.pageSize || PAGE_SIZE,
    cursorSecret: workspaceSearchCursorSecret.value()
  });
});

exports._test = { normalized, resolveActiveAuthorities, searchWorkspaceIndex, encodeCursor, decodeCursor, safeInternalRoute };
