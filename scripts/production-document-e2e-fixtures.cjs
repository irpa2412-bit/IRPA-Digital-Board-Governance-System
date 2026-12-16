const crypto = require("node:crypto");
const fs = require("node:fs");
const { initializeApp, cert, deleteApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

const PROJECT_ID = "irpa-digital-board-governance";
const RUN_ID = String(process.env.GITHUB_RUN_ID || "");
if (!/^\d{1,20}$/.test(RUN_ID)) throw new Error("INVALID_E2E_FIXTURE_RUN_ID");
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
if (serviceAccount.project_id !== PROJECT_ID) throw new Error("E2E_FIXTURE_SERVICE_ACCOUNT_PROJECT_MISMATCH");
const app = initializeApp({ credential: cert(serviceAccount), projectId: PROJECT_ID }, "irpa-document-e2e-" + RUN_ID);
const auth = getAuth(app);
const db = getFirestore(app);

const identities = [
  { key: "ED", uid: "zz-document-e2e-" + RUN_ID + "-ed", email: "zz-document-e2e-" + RUN_ID + "-ed@example.invalid", role: "Executive Director", admin: false },
  { key: "BOARD_SECRETARY", uid: "zz-document-e2e-" + RUN_ID + "-board-secretary", email: "zz-document-e2e-" + RUN_ID + "-board-secretary@example.invalid", role: "Board Secretary", admin: false },
  { key: "FINANCE_OFFICER", uid: "zz-document-e2e-" + RUN_ID + "-finance-officer", email: "zz-document-e2e-" + RUN_ID + "-finance-officer@example.invalid", role: "Finance Officer", admin: false },
  { key: "GOVERNANCE_REQUESTER", uid: "zz-document-e2e-" + RUN_ID + "-governance-requester", email: "zz-document-e2e-" + RUN_ID + "-governance-requester@example.invalid", role: "Programme Officer", admin: false },
  { key: "SECOND_DIRECTOR", uid: "zz-document-e2e-" + RUN_ID + "-second-director", email: "zz-document-e2e-" + RUN_ID + "-second-director@example.invalid", role: "Director Internal Oversight", seniorityRank: 1, admin: false },
  { key: "THIRD_DIRECTOR", uid: "zz-document-e2e-" + RUN_ID + "-third-director", email: "zz-document-e2e-" + RUN_ID + "-third-director@example.invalid", role: "Director Finance & Administration", seniorityRank: 2, admin: false }
];

function fixtureData(identity) {
  return {
    uid: identity.uid,
    email: identity.email,
    displayName: "IRPA production E2E " + identity.role,
    role: identity.role,
    ...(Number.isSafeInteger(Number(identity.seniorityRank)) ? {seniorityRank:Number(identity.seniorityRank)} : {}),
    roles: [identity.role],
    assignedRoles: [identity.role],
    status: "Active",
    registrationStatus: "Activated",
    fixture: true,
    recordOrigin: "TRIAL",
    environment: "TRIAL",
    fixtureRunId: RUN_ID,
    createdFor: "documents-go-live-production-e2e"
  };
}

async function provision(identity) {
  const memberRef = db.collection("members").doc(identity.uid);
  const memberSnap = await memberRef.get();
  if (memberSnap.exists) {
    const existing = memberSnap.data();
    if (existing.email !== identity.email || existing.fixture !== true || existing.recordOrigin !== "TRIAL" || existing.fixtureRunId !== RUN_ID) {
      throw new Error(identity.key + "_MEMBER_FIXTURE_CONFLICT");
    }
  }

  const adminRef = db.collection("adminProfiles").doc(identity.uid);
  const adminSnap = await adminRef.get();
  if (identity.admin && adminSnap.exists) {
    const existing = adminSnap.data();
    if (existing.email !== identity.email || existing.fixture !== true || existing.recordOrigin !== "TRIAL" || existing.fixtureRunId !== RUN_ID) {
      throw new Error(identity.key + "_ADMIN_PROFILE_FIXTURE_CONFLICT");
    }
  }
  if (!identity.admin && adminSnap.exists) throw new Error(identity.key + "_UNEXPECTED_ADMIN_PROFILE");

  let user;
  try {
    user = await auth.getUser(identity.uid);
    if (user.email !== identity.email || user.disabled || user.customClaims?.irpaE2EFixture !== true || user.customClaims?.irpaFixtureRunId !== RUN_ID) {
      throw new Error(identity.key + "_AUTH_FIXTURE_CONFLICT");
    }
    await auth.updateUser(identity.uid, { password: identity.password, emailVerified: true, disabled: false, displayName: "IRPA production E2E " + identity.role });
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    user = await auth.createUser({ uid: identity.uid, email: identity.email, password: identity.password, emailVerified: true, disabled: false, displayName: "IRPA production E2E " + identity.role });
  }
  await auth.setCustomUserClaims(identity.uid, { ...(user.customClaims || {}), irpaE2EFixture: true, irpaFixtureRunId: RUN_ID, irpaFixtureRole: identity.role, irpaRoles: [identity.role] });
  await memberRef.set(fixtureData(identity), { merge: false });
  if (identity.admin) await adminRef.set({ ...fixtureData(identity), active: true, isOwner: true, accountActivated: true, ownerAuthorization: "TRIAL_FIXTURE_ONLY" }, { merge: false });
}

async function cleanup(identity) {
  const memberRef = db.collection("members").doc(identity.uid);
  const memberSnap = await memberRef.get();
  if (memberSnap.exists) {
    const row = memberSnap.data();
    if (row.email === identity.email && row.fixture === true && row.recordOrigin === "TRIAL" && row.fixtureRunId === RUN_ID) await memberRef.delete();
  }
  const adminRef = db.collection("adminProfiles").doc(identity.uid);
  const adminSnap = await adminRef.get();
  if (adminSnap.exists) {
    const row = adminSnap.data();
    if (row.email === identity.email && row.fixture === true && row.recordOrigin === "TRIAL" && row.fixtureRunId === RUN_ID) await adminRef.delete();
  }
  try {
    const user = await auth.getUser(identity.uid);
    if (user.email === identity.email && user.displayName === "IRPA production E2E " + identity.role && (user.customClaims?.irpaE2EFixture === true || user.customClaims?.irpaFixtureRunId === RUN_ID)) await auth.deleteUser(identity.uid);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
  }
}

async function main() {
  const mode = process.argv[2];
  try {
    if (mode === "setup") {
      for (const identity of identities) {
        identity.password = crypto.randomBytes(32).toString("base64url") + "Aa1!";
        await provision(identity);
      }
      for (const identity of identities) console.log("::add-mask::" + identity.password);
      const env = [
        ["IRPA_E2E_ED_EMAIL", identities[0].email],
        ["IRPA_E2E_ED_PASSWORD", identities[0].password],
        ["IRPA_E2E_BOARD_SECRETARY_EMAIL", identities[1].email],
        ["IRPA_E2E_BOARD_SECRETARY_PASSWORD", identities[1].password],
        ["IRPA_E2E_FINANCE_OFFICER_EMAIL", identities[2].email],
        ["IRPA_E2E_FINANCE_OFFICER_PASSWORD", identities[2].password],
        ["IRPA_E2E_GOVERNANCE_REQUESTER_EMAIL", identities[3].email],
        ["IRPA_E2E_GOVERNANCE_REQUESTER_PASSWORD", identities[3].password],
        ["IRPA_E2E_SECOND_DIRECTOR_EMAIL", identities[4].email],
        ["IRPA_E2E_SECOND_DIRECTOR_PASSWORD", identities[4].password]
      ].map(([key, value]) => key + "=" + value).join("\n") + "\n";
      if (!process.env.GITHUB_ENV) throw new Error("GITHUB_ENV_NOT_AVAILABLE");
      fs.appendFileSync(process.env.GITHUB_ENV, env, { mode: 0o600 });
      console.log("PRODUCTION_DOCUMENT_E2E_FIXTURES=READY; roles=Executive Director,Board Secretary,Programme Officer,Director Internal Oversight,Director Finance & Administration; scope=TRIAL; run=" + RUN_ID);
      return;
    }
    if (mode === "cleanup") {
      const errors = [];
      for (const identity of identities) {
        try { await cleanup(identity); }
        catch (error) { errors.push(identity.key + ":" + error.message); }
      }
      if (errors.length) throw new Error("E2E_FIXTURE_CLEANUP_FAILED " + errors.join(" | "));
      console.log("PRODUCTION_DOCUMENT_E2E_FIXTURES=CLEANED; only run-scoped TRIAL identities and profiles were eligible.");
      return;
    }
    throw new Error("USAGE: production-document-e2e-fixtures.cjs setup|cleanup");
  } finally {
    await deleteApp(app);
  }
}

main().catch(error => {
  console.error("PRODUCTION_DOCUMENT_E2E_FIXTURES=FAIL " + error.message);
  process.exitCode = 1;
});
