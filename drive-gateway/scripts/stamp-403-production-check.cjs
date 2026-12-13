const { initializeApp, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

const projectId = "irpa-digital-board-governance";
const gateway = String(process.env.GATEWAY_URL || "").replace(/\\/+$/, "");
const apiKey = process.env.FIREBASE_WEB_API_KEY;
const edUid = "zz-test-profile-owner";
const nonEdUid = "zz-test-member-noncanary";

function summary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY) {
    require("node:fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }
}
async function signIn(auth, uid) {
  const customToken = await auth.createCustomToken(uid);
  const response = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=" + encodeURIComponent(apiKey),
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }) }
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.idToken) throw new Error("CUSTOM_TOKEN_EXCHANGE_FAILED_HTTP_" + response.status);
  return body.idToken;
}
async function postUploadAuthorization(token) {
  const response = await fetch(gateway + "/api/admin-profile/upload-stamp-image", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/octet-stream" },
    body: Buffer.from("read-only-invalid-image-probe")
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, code: body.code || body.reasonCode || body.error?.code || null };
}
async function main() {
  if (!gateway || !apiKey || !process.env.FIREBASE_SERVICE_ACCOUNT) {
    throw new Error("REQUIRED_PROBE_CONFIGURATION_MISSING");
  }
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  if (serviceAccount.project_id !== projectId) throw new Error("FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH");
  initializeApp({ credential: cert(serviceAccount), projectId });
  const auth = getAuth();
  const db = getFirestore();

  const expectedCommit = String(process.env.EXPECTED_COMMIT || "").trim();
  let healthResponse;
  let health = {};
  let matched = false;
  for (let attempt = 1; attempt <= 60; attempt += 1) {
    healthResponse = await fetch(gateway + "/health", { cache: "no-store" });
    health = await healthResponse.json().catch(() => ({}));
    if (healthResponse.ok && health.ok === true && health.environment !== "staging" &&
        (!expectedCommit || health.commit === expectedCommit)) {
      matched = true;
      break;
    }
    if (attempt < 60) await new Promise(resolve => setTimeout(resolve, 10000));
  }
  if (!matched) {
    throw new Error("PRODUCTION_HEALTH_OR_EXPECTED_COMMIT_NOT_VERIFIED_HTTP_" +
      String(healthResponse?.status || "NO_RESPONSE") + "_COMMIT_" + String(health.commit || "MISSING"));
  }
  summary(["### Stamp authorization production read-only check",
    "- Production health: PASS (HTTP " + healthResponse.status + ", commit " + health.commit + ")",
    "- No Firestore or Storage writes/deletes were performed."]);

  let edStatus = "SKIPPED";
  try {
    const user = await auth.getUser(edUid);
    const profileSnap = await db.collection("adminProfiles").doc(edUid).get();
    const profile = profileSnap.exists ? profileSnap.data() : null;
    const roles = [
      profile?.role,
      ...(Array.isArray(profile?.roles) ? profile.roles : []),
      ...(Array.isArray(profile?.assignedRoles) ? profile.assignedRoles : [])
    ].map(value => String(value || "").trim().toLowerCase());
    const validFixture = user.disabled === false && user.emailVerified === true &&
      profile?.fixture === true && profile?.environment === "TRIAL" &&
      profile?.active === true && roles.includes("executive director");
    if (validFixture) {
      const token = await signIn(auth, edUid);
      const result = await postUploadAuthorization(token);
      if (result.status !== 415) {
        throw new Error("EXISTING_ED_FIXTURE_AUTHORIZATION_UNEXPECTED_HTTP_" + result.status +
          "_CODE_" + String(result.code || "MISSING"));
      }
      edStatus = "PASS";
      summary(["- Synthetic ED fixture: PASS (authorized; invalid image rejected HTTP 415 before any storage write)."]);
    } else {
      summary(["- Synthetic ED fixture: SKIPPED — zz-test-profile-owner is not already present as an active, verified, TRIAL fixture with an ED admin profile."]);
    }
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      summary(["- Synthetic ED fixture: SKIPPED — no existing zz-test-profile-owner Auth account; no account/profile was created."]);
    } else {
      throw error;
    }
  }

  let nonEdStatus = "SKIPPED";
  try {
    const user = await auth.getUser(nonEdUid);
    const memberSnap = await db.collection("members").doc(nonEdUid).get();
    const member = memberSnap.exists ? memberSnap.data() : null;
    const roleValues = [
      member?.role,
      ...(Array.isArray(member?.roles) ? member.roles : []),
      ...(Array.isArray(member?.assignedRoles) ? member.assignedRoles : [])
    ].map(value => String(value || "").trim().toLowerCase());
    const hasEdClaim = (user.customClaims?.irpaRoles || []).some(value =>
      String(value).trim().toLowerCase() === "executive director");
    const validFixture = user.disabled === false && user.emailVerified === true &&
      member?.fixture === true && member?.recordOrigin === "TRIAL" &&
      member?.status === "Active" && member?.registrationStatus === "Activated" &&
      !hasEdClaim && !roleValues.includes("executive director");
    if (validFixture) {
      const token = await signIn(auth, nonEdUid);
      const result = await postUploadAuthorization(token);
      if (result.status !== 403 || result.code !== "STAMP_ED_ROLE_REQUIRED") {
        throw new Error("NON_ED_STAMP_AUTHORIZATION_MISMATCH_HTTP_" + result.status +
          "_CODE_" + String(result.code || "MISSING"));
      }
      nonEdStatus = "PASS";
      summary(["- Synthetic non-ED fixture: PASS (HTTP 403, reason code STAMP_ED_ROLE_REQUIRED)."]);
    } else {
      summary(["- Synthetic non-ED fixture: SKIPPED — zz-test-member-noncanary is not already present as an active, verified, TRIAL non-ED member fixture; no account/profile was created."]);
    }
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      summary(["- Synthetic non-ED fixture: SKIPPED — no existing zz-test-member-noncanary Auth account; no account/profile was created."]);
    } else {
      throw error;
    }
  }

  console.log(JSON.stringify({ productionHealth: "PASS", edFixture: edStatus, nonEdFixture: nonEdStatus,
    firestoreWrites: 0, storageWrites: 0, deletes: 0 }));
}
main().catch(error => {
  console.error("STAMP_AUTHORIZATION_PROD_CHECK=FAIL " + String(error?.message || error));
  process.exit(1);
});
