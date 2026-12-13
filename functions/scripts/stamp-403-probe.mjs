import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { requireExecutiveDirector } from "../../drive-gateway/src/documentStamp.mjs";
import { gatewayAuthorityCandidates, normalizeGatewayAuthority } from "../../drive-gateway/src/signatureAuthority.mjs";

const ACCOUNT_EMAIL = "molled@irpa.or.tz";
const PROJECT_ID = "irpa-digital-board-governance";
const FIELDS = [
  "role", "roles", "assignedRoles", "selectedRoles", "roleAssignments",
  "boardPosition", "designation", "jobTitle", "position", "title", "authorityRole",
  "status", "employmentStatus", "registrationStatus", "active", "accountActivated",
  "emailVerified", "disabled"
];
const IDENTIFIER_FIELDS = ["uid", "userId", "user_id", "email", "emailAddress", "firebaseUid", "authUid", "memberUid"];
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
function recordSummary(collection, doc, source) {
  const data = doc.data() || {};
  return {
    collection,
    source,
    documentIdIsUid: doc.id === authUser.uid,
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
let authUser;
try {
  authUser = await auth.getUserByEmail(ACCOUNT_EMAIL);
} catch (error) {
  const result = {
    schemaVersion: 1,
    projectId: PROJECT_ID,
    accountEmail: ACCOUNT_EMAIL,
    auth: { exists: false, lookupError: String(error?.code || error?.message || "lookup_failed").slice(0, 120) },
    collections: [],
    failures: 1,
    failureDetails: ["Firebase Auth lookup by email failed."],
    generatedAt: new Date().toISOString()
  };
  await writeResult(result);
  console.log("Firebase Auth lookup result:", result.auth.lookupError);
  process.exit(0);
}
const customClaims = authUser.customClaims || {};
const claimsRoleValues = roleStrings(customClaims);
const authSummary = {
  exists: true,
  disabled: authUser.disabled === true,
  emailVerified: authUser.emailVerified === true,
  providerIds: [...new Set((authUser.providerData || []).map(item => item.providerId).filter(Boolean))],
  customClaimsKeys: Object.keys(customClaims).sort(),
  customClaimRoleValues: claimsRoleValues
};
const collectionRefs = await db.listCollections();
const discovered = new Set([
  "adminProfiles", "members", "employees", "signatureProfiles", "signerIdentities",
  "administrativeProfiles", "roles", "permissions", "rolePermissions", "userRoles",
  "userPermissions", "roleAssignments", "boardMembers", "boardOfDirectors", "staff"
]);
for (const ref of collectionRefs) if (SAFE_COLLECTION.test(ref.id)) discovered.add(ref.id);
const collections = [];
const byIdentity = new Map();
for (const collection of [...discovered].sort()) {
  const matches = new Map();
  try {
    const direct = await db.collection(collection).doc(authUser.uid).get();
    if (direct.exists) matches.set(direct.id, recordSummary(collection, direct, "document_id_uid"));
  } catch (error) {
    failures.push({ collection, operation: "direct_uid_read", code: String(error?.code || "read_failed") });
  }
  for (const field of IDENTIFIER_FIELDS) {
    const value = field.toLowerCase().includes("email") ? ACCOUNT_EMAIL : authUser.uid;
    try {
      const snap = await db.collection(collection).where(field, "==", value).limit(20).get();
      for (const doc of snap.docs) matches.set(doc.id, recordSummary(collection, doc, "field_query:" + field));
    } catch (error) {
      failures.push({ collection, operation: "query:" + field, code: String(error?.code || "query_failed") });
    }
  }
  const records = [...matches.values()];
  collections.push({
    collection,
    exists: records.length > 0,
    recordCount: records.length,
    records
  });
  for (const row of records) byIdentity.set(collection + "/" + row.documentIdIsUid + "/" + row.source + "/" + JSON.stringify(row.values), row);
}
const allRecords = [...byIdentity.values()];
const aggregate = {};
for (const row of allRecords) {
  const values = row.values || {};
  for (const key of FIELDS) {
    if (!Object.hasOwn(values, key)) continue;
    if (!aggregate[key]) aggregate[key] = [];
    aggregate[key].push(...(Array.isArray(values[key]) ? values[key] : [values[key]]));
  }
}
for (const key of Object.keys(aggregate)) aggregate[key] = [...new Set(aggregate[key].map(value => JSON.stringify(value)))].map(value => JSON.parse(value));
const directData = Object.fromEntries(["adminProfiles", "members", "employees"].map(collection => {
  const found = allRecords.find(row => row.collection === collection && row.documentIdIsUid && row.source === "document_id_uid");
  return [collection, found?.values || {}];
}));
const ownerProfile = { ...directData.adminProfiles, ...directData.members, ...directData.employees };
const actualRoleValues = [directData.adminProfiles, directData.members, directData.employees]
  .flatMap(record => [record.role, record.roles, record.assignedRoles])
  .flatMap(value => Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [])
  .map(value => String(value || "").trim()).filter(Boolean);
const syntheticUser = {
  uid: authUser.uid,
  email: authUser.email || ACCOUNT_EMAIL,
  role: ownerProfile.role || "",
  roles: [...new Set(actualRoleValues)],
  assignedRoles: [...new Set(actualRoleValues)]
};
let stampResolver = { allowed: false, status: null, message: null };
try {
  requireExecutiveDirector(syntheticUser);
  stampResolver = { allowed: true, status: 200, message: "Existing stamp resolver allowed actual verifyUser-shaped role values." };
} catch (error) {
  stampResolver = { allowed: false, status: Number(error?.status || 500), message: String(error?.message || "resolver_failed") };
}
const gatewayAuthorityValues = [...new Set(allRecords.flatMap(row => gatewayAuthorityCandidates(row.values || {})))];
const gatewayResolver = {
  roleCandidates: gatewayAuthorityValues,
  executiveDirectorResolved: gatewayAuthorityValues.some(value => normalizeGatewayAuthority(value) === "executive director")
};
const result = {
  schemaVersion: 1,
  projectId: PROJECT_ID,
  accountEmail: ACCOUNT_EMAIL,
  auth: authSummary,
  recordsSearched: collections.length,
  collections,
  authorizationSimulation: {
    stampResolverFunction: "requireExecutiveDirector",
    stampResolverFile: "drive-gateway/src/documentStamp.mjs",
    actualVerifyUserRoleInputs: { role: syntheticUser.role, roles: syntheticUser.roles, assignedRoles: syntheticUser.assignedRoles },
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
if (failures.length) process.exitCode = 1;

async function writeResult(value) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../docs/probe/stamp-403/result.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
}
