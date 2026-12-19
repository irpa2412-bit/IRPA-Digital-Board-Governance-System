import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const authSource = await readFile(new URL("../src/firebase/auth.js", import.meta.url), "utf8");

function extractFunction(startMarker, endMarker) {
  const start = authSource.indexOf(startMarker);
  const end = authSource.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Could not locate ${startMarker}`);
  return authSource.slice(start, end).replace(/^export /, "");
}

const bootstrapSource = extractFunction(
  "export async function bootstrapPrimaryAdministrator()",
  "export async function clearPasswordAttemptState"
);
const emailLoginSource = extractFunction(
  "export async function loginWithEmail(",
  "export async function loginWithGoogle("
);

function loadEmailLogin({ fetchImpl, user }) {
  const auth = { currentUser: null };
  const timerDurations = [];
  const context = {
    auth,
    GOVERNANCE_GATEWAY_ORIGIN: "https://gateway.example",
    AbortController,
    fetch: fetchImpl,
    setTimeout(callback, milliseconds) {
      timerDurations.push(milliseconds);
      return setTimeout(callback, milliseconds === 5000 ? 5 : milliseconds);
    },
    clearTimeout,
    console: { warn() {} },
    signInWithEmailAndPassword: async () => {
      auth.currentUser = user;
      return { user };
    },
    passwordSecurityRequest: async () => ({ ok: true }),
    firebaseErrorMessage: error => error?.message || "Firebase sign-in failed."
  };
  const loaded = vm.runInNewContext(
    `${bootstrapSource}\n${emailLoginSource}\n({ loginWithEmail, bootstrapPrimaryAdministrator })`,
    context
  );
  return { ...loaded, timerDurations };
}

test("email login proceeds after a bootstrap request never responds", async () => {
  let requestSignal;
  const user = {
    email: "irpa2412@gmail.com",
    getIdToken: async () => "firebase-id-token"
  };
  const { loginWithEmail, timerDurations } = loadEmailLogin({
    user,
    fetchImpl: async (_url, options) => {
      requestSignal = options.signal;
      return new Promise(() => {});
    }
  });

  const signedInUser = await loginWithEmail("irpa2412@gmail.com", "valid-password");

  assert.equal(signedInUser, user, "Firebase-authenticated user must be returned after bootstrap timeout");
  assert.equal(requestSignal.aborted, true, "bootstrap fetch must be aborted at timeout");
  assert.ok(timerDurations.includes(5000), "bootstrap timeout must be configured for five seconds");
});

test("email login proceeds when post-bootstrap forced token refresh never responds", async () => {
  let forcedRefreshStarted = false;
  const user = {
    email: "irpa2412@gmail.com",
    getIdToken: async forceRefresh => {
      if (forceRefresh) {
        forcedRefreshStarted = true;
        return new Promise(() => {});
      }
      return "firebase-id-token";
    }
  };
  const { loginWithEmail, timerDurations } = loadEmailLogin({
    user,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ ok: true })
    })
  });

  const signedInUser = await loginWithEmail("irpa2412@gmail.com", "valid-password");

  assert.equal(signedInUser, user, "token-refresh timeout must not invalidate the existing Firebase session");
  assert.equal(forcedRefreshStarted, true);
  assert.ok(timerDurations.filter(value => value === 5000).length >= 2,
    "both bootstrap fetch and forced token refresh must have five-second bounds");
});

test("email, Google popup and Google redirect paths catch bootstrap errors", () => {
  const emailStart = authSource.indexOf("export async function loginWithEmail(");
  const googleStart = authSource.indexOf("export async function loginWithGoogle(");
  const redirectStart = authSource.indexOf("export async function completeGoogleRedirect(");
  const bootstrapStart = authSource.indexOf("export async function bootstrapPrimaryAdministrator()");
  const emailSource = authSource.slice(emailStart, googleStart);
  const googleSource = authSource.slice(googleStart, redirectStart);
  const redirectSource = authSource.slice(redirectStart, bootstrapStart);

  assert.match(emailSource, /try\s*\{\s*await bootstrapPrimaryAdministrator\(\);[\s\S]*?catch\s*\(bootstrapError\)/);
  assert.ok((googleSource.match(/try\s*\{\s*await bootstrapPrimaryAdministrator\(\);[\s\S]*?catch\s*\(bootstrapError\)/g) || []).length >= 2,
    "both Google Administrator popup and regular Google popup paths must catch bootstrap errors");
  assert.match(redirectSource, /try\s*\{\s*await bootstrapPrimaryAdministrator\(\);[\s\S]*?catch\s*\(bootstrapError\)/);
});

test("bootstrap remains downstream of Firebase credential verification", () => {
  const emailStart = authSource.indexOf("export async function loginWithEmail(");
  const emailEnd = authSource.indexOf("export async function loginWithGoogle(", emailStart);
  const emailSource = authSource.slice(emailStart, emailEnd);
  assert.ok(emailSource.indexOf("signInWithEmailAndPassword(auth, cleanEmail, password)") <
    emailSource.indexOf("await bootstrapPrimaryAdministrator()"));
  const bootstrapStart = authSource.indexOf("export async function bootstrapPrimaryAdministrator()");
  const bootstrapEnd = authSource.indexOf("export async function clearPasswordAttemptState", bootstrapStart);
  const bootstrapBody = authSource.slice(bootstrapStart, bootstrapEnd);
  assert.ok(!bootstrapBody.includes("admin: true"));
  assert.ok(!bootstrapBody.includes("setCustomUserClaims"));
});
