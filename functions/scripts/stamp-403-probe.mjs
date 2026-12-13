import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { requireExecutiveDirector } from "../../drive-gateway/src/documentStamp.mjs";
import { gatewayAuthorityCandidates, normalizeGatewayAuthority } from "../../drive-gateway/src/signatureAuthority.mjs";
import { isCurrentSigningAuthorityRecord } from "../../drive-gateway/src/signingAuthorityPolicy.mjs";

const ACCOUNT_EMAILS = ["molled@irpa.or.tz", "molleld@irpa.or.tz"];
const PROJECT_ID = "irpa-digital-board-governance";
const FIELDS = [
  "role", "roles", "assignedRoles", "selectedRoles", "roleAssignments",
  "boardPosition", "designation", "jobTitle", "position", "title", "authorityRole",
  "status", "employmentStatus", "registrationStatus", "active", "accountActivated",
  "emailVerified", "disabled"
];
const EMAIL_FIELDS = ["email", "emailAddress"];
const UID_FIELDS = ["uid", "userId", "user_id", "firebaseUid", "authUid", "memberUid"];
const SAFE_COLLECTION = /profile|role|permission|member|employee|admin|board|staff|user|authority|governance/i;

function scalar(value) {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return value;
  if (Array.isArray(value)) return value.map(scalar);
  if (value && typeof value === "object") {
    const picked = {};
    for (const key of ["role", "title", "designation", "position", "name", "value"]) {
      if (Object.hasOwn(value, key)) picked[key] = scalar(value[key]);
    }
    return Object.keys(picked).length ? picked : "[structured value omitted]";
  }
  return String(value);
}
function selectedValues(data = {}) {
  const out = {};
  for (const key of FIELDS) if (Object.hasOwn(data, key)) out[key] = scalar(data[key]);
  return out;
}
function roleStrings(data = {}) {
  const values = [];
  for (const key of ["role", "boardPosition", "designation", "jobTitle", "position", "title", "authorityRole",
    "roles", "assignedRoles", "selectedRoles", "roleAssignments"]) {
    const value = data[key];
    const list = Array.isArray(value) ? value : value == null ? [] : [value];
    for (const item of list) {
      if (typeof item === "string" || typeof item === "number") values.push(String(item).trim());
      else if (item && typeof item === "object") {
        for (const k of ["role", "title", "designation", "position"]) if (item[k]) values.push(String(item[k]).trim());
      }
    }
  }
  return [...new Set(values.filter(Boolean))];
}
function recordSummary(collection, doc, source, targetUid) {
  const data = doc.data() || {};
  return {
    collection,
    source,
    documentIdIsUid: targetUid ? doc.id === targetUid : null,
    uidFieldMatchesAuthUid: targetUid ? String(data.uid || data.userId || data.user_id || data.firebaseUid || data.authUid || "") === targetUid : null,
    fieldNames: Object.keys(data).sort(),
    values: selectedValues(data),
    roleValues: roleStrings(data)
  };
}
const failures = [];
const appCredential = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!appCredential) throw new Error("Required GitHub secret FIREBASE_SERVICE_ACCOUNT_IRPA_DIGITAL_BOARD_GOVERNANCE is unavailable.");
const serviceAccount = JSON.parse(appCredential);
if (serviceAccount.project_id !== PROJECT_ID) throw new Error("Service-account project does not match production.");
const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount), projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app);
let authUser = null;
let matchedEmail = null;
const authLookups = [];
for (const email of ACCOUNT_EMAILS) {
  try {
    authUser = await auth.getUserByEmail(email);
    matchedEmail = email;
    authLookups.push({ email, exists: true });
    break;
  } catch (error) {
    authLookups.push({ email, exists: false, reason: String(error?.code || "auth_lookup_failed").slice(0, 120) });
  }
}
let targetUid = authUser?.uid || null;
const collectionRefs = await db.listCollections();
const discovered = new Set([
  "adminProfiles", "members", "employees", "signatureProfiles", "signerIdentities",
  "administrativeProfiles", "roles", "permissions", "rolePermissions", "userRoles",
  "userPermissions", "roleAssignments", "boardMembers", "boardOfDirectors", "staff"
]);
for (const ref of collectionRefs) if (SAFE_COLLECTION.test(ref.id)) discovered.add(ref.id);
const collections = [];
const rawMatchedDocs = new Map();
for (const collection of [...discovered].sort()) {
  const matches = new Map();
  if (targetUid) {
    try {
      const direct = await db.collection(collection).doc(targetUid).get();
      if (direct.exists) {
        matches.set(direct.id, recordSummary(collection, direct, "document_id_uid", targetUid));
        rawMatchedDocs.set(collection + "/" + direct.id, direct);
      }
    } catch (error) {
      failures.push({ collection, operation: "direct_uid_read", code: String(error?.code || "read_failed") });
    }
  }
  for (const field of EMAIL_FIELDS) {
    for (const email of ACCOUNT_EMAILS) {
      try {
        const snap = await db.collection(collection).where(field, "==", email).limit(20).get();
        for (const doc of snap.docs) {
          matches.set(doc.id, recordSummary(collection, doc, "email_query:" + field, targetUid));
          rawMatchedDocs.set(collection + "/" + doc.id, doc);
          const data = doc.data() || {};
          const foundUid = String(data.uid || data.userId || data.user_id || data.firebaseUid || data.authUid || "").trim();
          if (!targetUid && foundUid) targetUid = foundUid;
        }
      } catch (error) {
        failures.push({ collection, operation: "query:" + field, code: String(error?.code || "query_failed") });
      }
    }
  }
  collections.push({ collection, exists: matches.size > 0, recordCount: matches.size, records: [...matches.values()] });
}
if (targetUid) {
  for (const collection of [...discovered].sort()) {
    try {
      const direct = await db.collection(collection).doc(targetUid).get();
      if (direct.exists) rawMatchedDocs.set(collection + "/" + direct.id, direct);
    } catch (error) {
      failures.push({ collection, operation: "uid_backfill_read", code: String(error?.code || "read_failed") });
    }
    for (const field of UID_FIELDS) {
      try {
        const snap = await db.collection(collection).where(field, "==", targetUid).limit(20).get();
        for (const doc of snap.docs) rawMatchedDocs.set(collection + "/" + doc.id, doc);
      } catch (error) {
        failures.push({ collection, operation: "query:" + field, code: String(error?.code || "query_failed") });
      }
    }
  }
}
let uidAuthUser = authUser;
let uidAuthLookupError = null;
if (!uidAuthUser && targetUid) {
  try { uidAuthUser = await auth.getUser(targetUid); }
  catch (error) { uidAuthLookupError = String(error?.code || "auth_uid_lookup_failed").slice(0, 120); }
}
const authSummary = uidAuthUser ? {
  exists: true,
  lookupByEmail: authUser !== null,
  lookupAttempts: authLookups,
  uidMatchesFirestoreIdentity: authUser ? authUser.uid === targetUid : uidAuthUser.uid === targetUid,
  disabled: uidAuthUser.disabled === true,
  emailVerified: uidAuthUser.emailVerified === true,
  authEmail: uidAuthUser.email || null,
  providerIds: [...new Set((uidAuthUser.providerData || []).map(item => item.providerId).filter(Boolean))],
  customClaimsKeys: Object.keys(uidAuthUser.customClaims || {}).sort(),
  customClaimRoleValues: [...new Set([...roleStrings(uidAuthUser.customClaims || {}), ...(Array.isArray(uidAuthUser.customClaims?.irpaRoles) ? uidAuthUser.customClaims.irpaRoles : typeof uidAuthUser.customClaims?.irpaRoles === "string" ? uidAuthUser.customClaims.irpaRoles.split(",") : [])].map(value => String(value || "").trim()).filter(Boolean))]
} : {
  exists: false,
  lookupByEmail: false,
  lookupAttempts: authLookups,
  uidLookupError: uidAuthLookupError
};
const recordsByCollection = new Map();
for (const [key, doc] of rawMatchedDocs) {
  const collection = key.split("/")[0];
  const summary = recordSummary(collection, doc, "uid_or_email_query", targetUid);
  if (!recordsByCollection.has(collection)) recordsByCollection.set(collection, new Map());
  recordsByCollection.get(collection).set(doc.id, summary);
}
for (const item of collections) {
  const map = recordsByCollection.get(item.collection);
  if (map) {
    item.records = [...map.values()];
    item.exists = item.records.length > 0;
    item.recordCount = item.records.length;
  }
}
const allRecords = collections.flatMap(item => item.records);
const directData = Object.fromEntries(["adminProfiles", "members", "employees"].map(collection => {
  const found = allRecords.find(row => row.collection === collection && row.documentIdIsUid === true);
  return [collection, found?.values || {}];
}));
const ownerProfile = { ...directData.adminProfiles, ...directData.members, ...directData.employees };
const actualRoleValues = [directData.adminProfiles, directData.members, directData.employees]
  .flatMap(record => [record.role, record.roles, record.assignedRoles])
  .flatMap(value => Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [])
  .map(value => String(value || "").trim()).filter(Boolean);
let stampResolver = { allowed: false, status: null, message: "Not run: no UID-keyed admin/member/employee records were resolved." };
if (targetUid) {
  const syntheticUser = {
    uid: targetUid,
    email: uidAuthUser?.email || matchedEmail || ACCOUNT_EMAILS[0],
    role: ownerProfile.role || "",
    roles: [...new Set(actualRoleValues)],
    assignedRoles: [...new Set(actualRoleValues)]
  };
  try {
    requireExecutiveDirector(syntheticUser);
    stampResolver = { allowed: true, status: 200, message: "Existing stamp resolver allowed the actual verifyUser-shaped role inputs." };
  } catch (error) {
    stampResolver = { allowed: false, status: Number(error?.status || 500), message: String(error?.message || "resolver_failed") };
  }
}
const gatewayAuthorityValues = [...new Set(allRecords.flatMap(row => gatewayAuthorityCandidates(row.values || {})))];
const gatewayRegisterRecords = allRecords
  .filter(row => ["members", "employees"].includes(row.collection))
  .map(row => ({ ...(row.values || {}), uid: targetUid, matchedByEmail: false, sourceCollection: row.collection }));
const gatewayActiveMatches = gatewayRegisterRecords.filter(record =>
  isCurrentSigningAuthorityRecord(record, targetUid) &&
  gatewayAuthorityCandidates(record).includes(normalizeGatewayAuthority("Executive Director"))
);
const gatewayResolver = {
  function: "verifyGatewaySigningAuthority",
  file: "drive-gateway/src/index.js",
  roleCandidates: gatewayAuthorityValues,
  activeRegisterMatches: gatewayActiveMatches.map(record => ({
    collection: record.sourceCollection,
    role: record.role || "",
    boardPosition: record.boardPosition || "",
    status: record.status || record.employmentStatus || "",
    authorityStatus: record.authorityStatus || null
  })),
  executiveDirectorResolved: gatewayActiveMatches.length > 0
};
const result = {
  schemaVersion: 1,
  projectId: PROJECT_ID,
  accountEmailsChecked: ACCOUNT_EMAILS,
  auth: authSummary,
  targetUidResolved: Boolean(targetUid),
  collections,
  authorizationSimulation: {
    stampResolverFunction: "requireExecutiveDirector",
    stampResolverFile: "drive-gateway/src/documentStamp.mjs",
    actualVerifyUserRoleInputs: targetUid ? { role: ownerProfile.role || "", roles: [...new Set(actualRoleValues)], assignedRoles: [...new Set(actualRoleValues)] } : null,
    stampResolver,
    gatewayRoleResolverFunction: "gatewayAuthorityCandidates",
    gatewayRoleResolverFile: "drive-gateway/src/signatureAuthority.mjs",
    gatewayResolver
  },
  failures: failures.length,
  failureDetails: failures,
  generatedAt: new Date().toISOString()
};
await writeResult(result);
console.log("Stamp 403 probe complete:", JSON.stringify({ authExists: authSummary.exists, targetUidResolved: Boolean(targetUid), collectionsWithRecords: collections.filter(x => x.exists).map(x => x.collection), failures: failures.length }));
if (failures.length) process.exitCode = 1;

async function writeResult(value) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../docs/probe/stamp-403/result.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
}
