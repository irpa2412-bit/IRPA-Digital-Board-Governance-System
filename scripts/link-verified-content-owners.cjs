"use strict";
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { createRequire } = require("node:module");
const req = createRequire(path.resolve(process.cwd(), "functions/package.json"));
const { initializeApp, applicationDefault, getApps } = req("firebase-admin/app");
const { getAuth } = req("firebase-admin/auth");
const { getFirestore } = req("firebase-admin/firestore");

const PROJECT = "irpa-digital-board-governance";
const TARGET_EMAIL = "molleld@irpa.or.tz";
const ALLOWED = new Set(["documents.ownerUid", "documentTranslationRequests.documentOwnerUid"]);
const PLAN = "reports/link-contents-plan.json";
const BACKUP = "reports/link-contents-backup.enc";
const SUMMARY = process.env.GITHUB_STEP_SUMMARY;
function fail(message) { throw new Error(message); }
function norm(value) { return String(value ?? "").normalize("NFKC").trim().toLowerCase(); }
function first(obj, keys) { for (const key of keys) if (obj && obj[key] != null && String(obj[key]).trim()) return obj[key]; return null; }
function mask(uid) { const s = String(uid || ""); return s.length < 8 ? "***" : s.slice(0, 3) + "…" + s.slice(-3); }
function collectHistoricalUids(value, out = new Set()) {
  if (Array.isArray(value)) { for (const item of value) collectHistoricalUids(item, out); return out; }
  if (!value || typeof value !== "object") return out;
  for (const [key, child] of Object.entries(value)) {
    if (/(uid|userId|signerId|actorId|ownerId|memberId|employeeId)/i.test(key) && typeof child === "string" && child) out.add(child);
    if (child && typeof child === "object") collectHistoricalUids(child, out);
  }
  return out;
}
function hasUid(value, uid, pathName = "") {
  const found = [];
  if (Array.isArray(value)) { value.forEach((v, i) => found.push(...hasUid(v, uid, pathName + "[" + i + "]"))); return found; }
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    const p = pathName ? pathName + "." + key : key;
    if (/(^uid$|uid$|userId$|signerId$|actorId$|ownerId$|memberId$|employeeId$|acceptedUid$)/i.test(key) && String(child ?? "") === uid) found.push(p);
    if (child && typeof child === "object") found.push(...hasUid(child, uid, p));
  }
  return found;
}
function particulars(data) {
  return {
    name: first(data, ["ownerName", "documentOwnerName", "memberName", "employeeName", "fullName", "name"]),
    email: first(data, ["ownerEmail", "documentOwnerEmail", "memberEmail", "employeeEmail", "email"]),
    role: first(data, ["ownerRole", "documentOwnerRole", "memberRole", "employeeRole", "role", "position", "designation"]),
    phone: first(data, ["ownerPhone", "documentOwnerPhone", "phone", "phoneNumber", "mobile"]),
    nationalId: first(data, ["ownerNationalId", "documentOwnerNationalId", "nationalId", "nationalID", "national_id"]),
    institutionalNo: first(data, ["ownerMemberNumber", "memberNumber", "membershipNumber", "employeeNumber", "staffNumber"]),
    recordId: first(data, ["institutionalRecordId", "memberRecordId", "employeeRecordId", "memberId", "employeeId", "recordId"])
  };
}
function accountEvidence(account) {
  const i = account.institutionalIdentifiers || {};
  const linked = account.linkedRecords || [];
  return {
    name: account.name || linked.map(x => x.name).find(Boolean), email: account.email,
    role: account.role || linked.map(x => x.role).find(Boolean), phone: i.phone, nationalId: i.nationalId,
    institutionalNo: i.memberNumber || i.employeeNumber, recordIds: linked.map(x => String(x.recordId || "")).filter(Boolean)
  };
}
function compareEvidence(data, candidate) {
  const src = particulars(data), matches = [], differs = [], missing = [];
  for (const [label, a, b] of [
    ["full name", src.name, candidate.name], ["email", src.email, candidate.email],
    ["institutional role", src.role, candidate.role], ["phone", src.phone, candidate.phone],
    ["national ID", src.nationalId, candidate.nationalId],
    ["membership/employee number", src.institutionalNo, candidate.institutionalNo]
  ]) {
    if (!a || !b) missing.push(label);
    else if (norm(a) === norm(b)) matches.push(label);
    else differs.push(label);
  }
  if (src.recordId && candidate.recordIds.includes(String(src.recordId))) matches.push("institutional record ID");
  else if (src.recordId) differs.push("institutional record ID");
  return { matches: [...new Set(matches)], differs: [...new Set(differs)], missing: [...new Set(missing)] };
}
function canRead(identity, doc) {
  if (!doc || !String(doc.documentId || doc.id || "").trim()) return { allowed: false, reason: "Document registry record is required." };
  if (identity.actorType === "ADMINISTRATOR") return { allowed: true, reason: "Administrator" };
  const classification = String(doc.classification || "Internal").trim();
  if (classification === "Public" || classification === "Internal") return { allowed: true, reason: classification };
  if (String(doc.ownerUid || "") === identity.uid) return { allowed: true, reason: "Owner" };
  if ((Array.isArray(doc.authorizedUids) ? doc.authorizedUids : []).includes(identity.uid)) return { allowed: true, reason: "Explicit user authorization" };
  if ((Array.isArray(doc.authorizedDepartments) ? doc.authorizedDepartments : []).includes(identity.department)) return { allowed: true, reason: "Department authorization" };
  if ((Array.isArray(doc.authorizedRoles) ? doc.authorizedRoles : []).some(r => identity.roles.includes(r))) return { allowed: true, reason: "Role authorization" };
  return { allowed: false, reason: (classification || "Controlled") + " document is not authorized for this user." };
}
function identityFromProfiles(uid, email, member, employee, admin) {
  const activeMember = [member?.status, member?.registrationStatus].some(x => ["active", "activated"].includes(norm(x)));
  const activeEmployee = [employee?.status, employee?.employmentStatus, employee?.registrationStatus].some(x => ["active", "activated"].includes(norm(x)));
  const activeAdmin = admin?.active === true;
  const roles = [...(member?.roles || []), ...(member?.assignedRoles || []), ...(member?.selectedRoles || []), member?.role,
    ...(employee?.roles || []), ...(employee?.assignedRoles || []), ...(employee?.selectedRoles || []), employee?.role].filter(Boolean).map(String);
  return { uid, email, activeMember, activeEmployee, activeAdmin, actorType: activeAdmin ? "ADMINISTRATOR" : activeEmployee ? "EMPLOYEE" : "MEMBER",
    roles: [...new Set(roles)], department: String(employee?.department || member?.department || ""), unit: String(employee?.unit || member?.unit || "") };
}
async function allDocs(db, collection) {
  const snap = await db.collection(collection).get();
  return snap.docs.map(d => ({ id: d.id, data: d.data() || {} }));
}
function writeSummary(lines) { if (SUMMARY) fs.appendFileSync(SUMMARY, lines.join("\n") + "\n"); }
function encryptBackup(records, publicKey) {
  if (!publicKey || !publicKey.includes("BEGIN PUBLIC KEY")) fail("IRPA_MEMBER_AUDIT_REPORT_PUBLIC_KEY is missing or invalid.");
  const aesKey = crypto.randomBytes(32), iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), records }));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const wrappedKey = crypto.publicEncrypt({ key: publicKey, oaepHash: "sha256", padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, aesKey);
  return JSON.stringify({ algorithm: "RSA-OAEP-SHA256+A256GCM", wrappedKey: wrappedKey.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") }) + "\n";
}
async function initialize() {
  const cred = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!cred || !fs.existsSync(cred)) fail("Dedicated OIDC credentials are unavailable.");
  const cfg = JSON.parse(fs.readFileSync(cred, "utf8"));
  if (cfg.type !== "external_account" || !String(cfg.service_account_impersonation_url || "").includes("irpa-member-recovery@irpa-digital-board-governance.iam.gserviceaccount.com")) fail("Dedicated recovery service account identity mismatch.");
  if (!getApps().length) initializeApp({ credential: applicationDefault(), projectId: PROJECT });
  return { auth: getAuth(), db: getFirestore() };
}
async function prepare() {
  if (process.env.IRPA_LINK_CONTENTS_CONFIRMATION !== "I_AUTHORIZE_LINK_VERIFIED_CONTENT_OWNERS") fail("LINK_CONTENTS_CONFIRMATION_REQUIRED");
  const { auth, db } = await initialize();
  const { canRead: gatewayCanRead, resolveIdentity } = await import("../drive-gateway/src/documentPolicy.mjs");
  // This operation is deliberately scoped to one exact Auth email. The six-account
  // audit is informational only and is not an eligibility gate or candidate pool.
  let authUsers = [], pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    authUsers.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  const targetMatches = authUsers.filter(u => norm(u.email) === norm(TARGET_EMAIL));
  if (targetMatches.length !== 1) fail("Expected exactly one Firebase Auth account for the exact target email; found " + targetMatches.length + ".");
  const target = targetMatches[0];
  const collections = new Map();
  for (const ref of await db.listCollections()) collections.set(ref.id, await allDocs(db, ref.id));
  const memberRows = collections.get("members") || [];
  const employeeRows = collections.get("employees") || [];
  const member = memberRows.find(r => r.id === target.uid || r.data.uid === target.uid) || null;
  const employee = employeeRows.find(r => r.id === target.uid || r.data.uid === target.uid) || null;
  const claims = target.customClaims || {};
  const targetAccount = {
    uid: target.uid,
    email: TARGET_EMAIL,
    name: target.displayName || first(member?.data, ["fullName","name"]) || first(employee?.data, ["fullName","name"]),
    role: first(claims, ["role","institutionalRole"]) || first(member?.data, ["role","position","designation"]) || first(employee?.data, ["role","position","designation"]),
    institutionalIdentifiers: {
      phone: target.phoneNumber || first(member?.data, ["phone","phoneNumber","mobile"]) || first(employee?.data, ["phone","phoneNumber","mobile"]),
      nationalId: first(claims, ["nationalId","nationalID"]) || first(member?.data, ["nationalId","nationalID","national_id"]) || first(employee?.data, ["nationalId","nationalID","national_id"]),
      memberNumber: first(member?.data, ["memberNumber","membershipNumber","membershipNo"]),
      employeeNumber: first(employee?.data, ["employeeNumber","staffNumber","personnelNumber"])
    },
    linkedRecords: [
      ...(member ? [{recordId:member.id,name:first(member.data,["fullName","name"]),role:first(member.data,["role","position","designation"])}] : []),
      ...(employee ? [{recordId:employee.id,name:first(employee.data,["fullName","name"]),role:first(employee.data,["role","position","designation"])}] : [])
    ]
  };
  const verifiedByUid = new Map([[target.uid, {
    uid: target.uid, email: TARGET_EMAIL, name: targetAccount.name, role: targetAccount.role,
    evidence: accountEvidence(targetAccount)
  }]]);
  const currentUids = new Set(authUsers.map(u => u.uid));
  const historical = new Map();
  for (const [collection, rows] of collections) for (const row of rows) {
    const oldUids = [...collectHistoricalUids(row.data)].filter(uid => !currentUids.has(uid));
    for (const oldUid of oldUids) { const list = historical.get(oldUid) || []; list.push({ collection, id: row.id, data: row.data }); historical.set(oldUid, list); }
  }
  function candidatesFor(oldUid, sourceData) {
    const trails = historical.get(oldUid) || [], candidates = [];
    for (const account of verifiedByUid.values()) {
      let clearUidTrail = false;
      for (const trail of trails) {
        const uidPaths = hasUid(trail.data, account.uid);
        const inviteAccepted = trail.collection.toLowerCase().includes("invitation") &&
          String(trail.data.acceptedUid || "") === account.uid;
        const registryJoin = ["members", "employees", "boardMembers"].includes(trail.collection) &&
          (String(trail.data.uid || "") === account.uid || trail.id === account.uid);
        if (inviteAccepted || registryJoin || (uidPaths.length && /invitation|registry|member|employee/i.test(trail.collection))) clearUidTrail = true;
      }
      const evidence = compareEvidence(sourceData, account.evidence);
      if (clearUidTrail || evidence.matches.length >= 2) candidates.push({ account, evidence, clearUidTrail });
    }
    return candidates;
  }
  const documents = collections.get("documents") || [], translations = collections.get("documentTranslationRequests") || [];
  const targetDocs = documents.filter(r => r.data.ownerUid === target.uid);
  const memberProfile = member?.data || null;
  const employeeProfile = employee?.data || null;
  const admin = (collections.get("adminProfiles") || []).find(r => r.id === target.uid)?.data || null;
  let identity = null, identityError = "";
  try { identity = resolveIdentity({ uid: target.uid, email: target.email, member: memberProfile, employee: employeeProfile, admin }); }
  catch (error) { identityError = error?.message || "Gateway identity resolution failed."; }
  const visibility = targetDocs.map(r => {
    const result = identity ? gatewayCanRead(identity, { ...r.data, id: r.id }) : { allowed: false, reason: identityError };
    const hidden = Boolean(r.data.ownerProfileHiddenAt);
    return { id: r.id, allowed: result.allowed && !hidden, canReadAllowed: result.allowed, hidden,
      reason: result.reason, profileVisible: !hidden, identityResolved: Boolean(identity) };
  });
  const matched = [], unmatched = [];
  function inspect(collection, field, rows) {
    for (const row of rows) {
      const oldUid = String(row.data[field] || "");
      if (!oldUid || currentUids.has(oldUid)) continue;
      const possible = candidatesFor(oldUid, row.data);
      const winner = possible.length === 1 ? possible[0] : null;
      if (winner && (winner.clearUidTrail || winner.evidence.matches.length >= 2)) {
        matched.push({ collection, id: row.id, field, oldUid, newUid: winner.account.uid, evidence: winner.evidence, clearUidTrail: winner.clearUidTrail, before: row.data });
      } else {
        const best = possible.sort((a,b) => b.evidence.matches.length-a.evidence.matches.length)[0];
        unmatched.push({ collection, id: row.id, oldUid: mask(oldUid), best: best?.account.email || "none",
          matched: best?.evidence.matches || [], notMatched: best?.evidence.differs || [], missing: best?.evidence.missing || [],
          reason: possible.length > 1 ? "ambiguous account candidates" : possible.length === 1 ? "insufficient evidence" : "no verified UID/evidence link" });
      }
    }
  }
  inspect("documents", "ownerUid", documents);
  inspect("documentTranslationRequests", "documentOwnerUid", translations);
  const backupRecords = matched.map(x => ({ collection: x.collection, id: x.id, fullRecord: x.before, field: x.field, previousValue: x.oldUid, replacementValue: x.newUid }));
  fs.mkdirSync("reports", { recursive: true });
  fs.writeFileSync(BACKUP, encryptBackup(backupRecords, process.env.IRPA_MEMBER_AUDIT_REPORT_PUBLIC_KEY), { mode: 0o600 });
  const plan = { schemaVersion: 2, generatedAt: new Date().toISOString(), targetEmail: TARGET_EMAIL, targetUid: target.uid, approvedTargetUids: [target.uid],
    matched: matched.map(({ before, ...x }) => x), unmatched, currentDocumentCount: targetDocs.length, visibility };
  fs.writeFileSync(PLAN, JSON.stringify(plan, null, 2) + "\n", { mode: 0o600 });
  const lines = ["## Link-contents preflight", "", "- Target account: " + TARGET_EMAIL, "- Current-UID documents: " + targetDocs.length,
    "- Gateway canRead allowed: " + visibility.filter(x => x.canReadAllowed).length, "- Gateway canRead denied: " + visibility.filter(x => !x.canReadAllowed).length,
    "- Owner-profile hidden flag set: " + visibility.filter(x => x.hidden).length,
    "- Approved target accounts: 1 (exact email " + TARGET_EMAIL + ")", "- Matched records prepared: " + matched.length, "- Unmatched records: " + unmatched.length,
    "- Encrypted backup: created; workflow artifact upload must succeed before apply.", "", "### Existing-UID document visibility"];
  for (const row of visibility) lines.push("- " + row.id + ": Gateway canRead " + (row.canReadAllowed ? "ALLOW" : "DENY") + " — " + row.reason + (row.hidden ? "; excluded from listing because ownerProfileHiddenAt is set" : ""));
  for (const row of unmatched) lines.push("- UNMATCHED " + row.collection + "/" + row.id + " | old UID " + row.oldUid + " | best " + row.best + " | matched " + (row.matched.join(", ") || "none") + " | did not match " + ([...row.notMatched, ...row.missing].join(", ") || row.reason));
  writeSummary(lines);
  console.log("LINK_CONTENTS_PREPARED matched=" + matched.length + " unmatched=" + unmatched.length + " currentUidDocuments=" + targetDocs.length);
}
async function apply() {
  if (process.env.IRPA_LINK_CONTENTS_CONFIRMATION !== "I_AUTHORIZE_LINK_VERIFIED_CONTENT_OWNERS") fail("LINK_CONTENTS_CONFIRMATION_REQUIRED");
  const { auth, db } = await initialize();
  if (!fs.existsSync(BACKUP) || !fs.existsSync(PLAN)) fail("Encrypted backup or prepared plan is missing.");
  const plan = JSON.parse(fs.readFileSync(PLAN, "utf8"));
  if (plan.schemaVersion !== 2 || plan.targetEmail !== TARGET_EMAIL ||
      !Array.isArray(plan.approvedTargetUids) || plan.approvedTargetUids.length !== 1 ||
      plan.approvedTargetUids[0] !== plan.targetUid) fail("Prepared plan is not scoped to the single approved target.");
  const targetMatches = (await auth.getUserByEmail(TARGET_EMAIL));
  if (!targetMatches || targetMatches.uid !== plan.targetUid) fail("Exact approved target email no longer resolves to the prepared UID.");
  let updated = 0, conflicts = 0;
  for (const row of plan.matched) {
    if (row.newUid !== plan.targetUid) fail("Plan contains a replacement UID outside the single approved target.");
    if (!ALLOWED.has(row.collection + "." + row.field)) fail("Disallowed owner field in plan.");
    const ref = db.collection(row.collection).doc(row.id);
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get(row.field) !== row.oldUid) { conflicts++; return; }
      tx.update(ref, { [row.field]: row.newUid });
      updated++;
    });
  }
  writeSummary(["", "### Link-contents result", "- Owner-field updates committed: " + updated, "- Concurrent-change/missing-record skips: " + conflicts,
    "- Fields changed: documents.ownerUid; documentTranslationRequests.documentOwnerUid only."]);
  console.log("LINK_CONTENTS_APPLIED updated=" + updated + " conflicts=" + conflicts);
}
(async () => {
  if (process.argv[2] === "prepare") await prepare();
  else if (process.argv[2] === "apply") await apply();
  else fail("Usage: node scripts/link-verified-content-owners.cjs prepare|apply");
})().catch(error => { console.error("LINK_CONTENTS_FAILED: " + (error?.message || String(error))); process.exitCode = 1; });
