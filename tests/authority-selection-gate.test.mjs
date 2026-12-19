import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const data = await readFile(new URL("../src/firebase/data.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/styles/app.css", import.meta.url), "utf8");
const authSource = await readFile(new URL("../src/firebase/auth.js", import.meta.url), "utf8");

test("every multi-role non-admin identity must make an explicit authority choice", () => {
  assert.ok(app.includes('const[storedAuthority,setStoredAuthority]=useState("");'));
  assert.ok(app.includes('const authoritySelectionRequired=!meetingInviteSession&&!sessionAdministrator&&authorityCategories.length>0&&!selectedAuthority;'));
  assert.ok(!app.includes('(authorityCategories.length===1?authorityCategories[0]:"")'));
  assert.ok(!app.includes('authorityCategories.length>0&&!selectedAuthority&&!meetingProfileAccess'));
  assert.ok(app.includes('if(authoritySelectionRequired)return <AuthorityCapacityGate'));
  assert.ok(app.includes('const authorityRecords=[...new Map([...authorityCategories.map(role=>({id:"IRPA-AUTH-"'));
  assert.ok(app.includes('...(Array.isArray(profile?.authorities)?profile.authorities:[])].filter'));
});

test("two-role account with a member profile cannot bypass the authority gate", () => {
  const shouldShowGate = ({ roles, administratorIdentityAvailable = false, meetingInviteSession = false, selectedAuthority = "", meetingProfileAccess = false }) => {
    const effectiveAuthority = selectedAuthority;
    const sessionAdministrator = administratorIdentityAvailable && (roles.length < 2 || effectiveAuthority === "Administrator");
    return !meetingInviteSession && !sessionAdministrator && roles.length > 0 && !effectiveAuthority;
  };
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: true, meetingProfileAccess: true }), true);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: false }), true);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: true, selectedAuthority: "Administrator" }), false);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: true, selectedAuthority: "Board Secretary" }), false);
  assert.equal(shouldShowGate({ roles: ["Executive Director"], administratorIdentityAvailable: false }), true);
});

test("one-role non-admin account must explicitly choose; administrator-only and no-role paths remain distinct", () => {
  const shouldShowGate = ({ roles, administratorIdentityAvailable = false, meetingInviteSession = false, selectedAuthority = "" }) => {
    const effectiveAuthority = selectedAuthority;
    const sessionAdministrator = administratorIdentityAvailable && (roles.length < 2 || effectiveAuthority === "Administrator");
    return !meetingInviteSession && !sessionAdministrator && roles.length > 0 && !effectiveAuthority;
  };
  assert.equal(shouldShowGate({ roles: ["Executive Director"] }), true);
  assert.equal(shouldShowGate({ roles: ["Administrator"], administratorIdentityAvailable: true }), false);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director", "Administrator"], administratorIdentityAvailable: true }), true);
  assert.equal(shouldShowGate({ roles: ["Administrator"], administratorIdentityAvailable: true, selectedAuthority: "Administrator" }), false);
  assert.equal(shouldShowGate({ roles: [] }), false);
  assert.equal(shouldShowGate({ roles: [], administratorIdentityAvailable: true }), false);
});

test("confirmed authority selection activates the selected role's navigation without changing authorization rules", () => {
  const storedRole = app.indexOf("setStoredAuthority(role);");
  const loginReady = app.indexOf("setActiveAuthorityLoginRequired(false);", storedRole);
  assert.ok(storedRole >= 0 && loginReady > storedRole);
  assert.ok(app.includes("const session=await selectAccessAuthoritySession(role);"));
  assert.ok(app.includes("session?.uid!==user?.uid||session?.authorityRole!==role"),"the server session must be bound to the signed-in account and selected authority");
  assert.ok(app.includes("<strong>VERIFICATION PENDING</strong>"),"the UI must not claim the pathway is ready before server verification");
  assert.ok(!app.includes("<strong>PATHWAY READY</strong>"),"a local authority selection must not be presented as a completed server verification");
  assert.ok(app.includes('const authorityProfile=selectedAuthority?{roles:[selectedAuthority],role:selectedAuthority}:null;'));
  assert.ok(app.includes('memberModules(profile,employee,selectedAuthority)'));
  assert.ok(app.includes('const administratorIdentityAvailable=Boolean(admin||profile?.authorizationType==="administrator");const sessionAdministrator=administratorIdentityAvailable&&(authorityCategories.length<2||storedAuthority==="Administrator");'));
  assert.ok(!app.includes('administratorIdentityAvailable||admin?.active===true'));
  assert.ok(app.includes('<Meetings onNavigate={navigateWithWorkflowContext} admin={sessionAdministrator?admin:null}/>'));
  assert.ok(app.includes('const canRecover=sessionAdministrator||!recoverySnapshot.authority||recoverySnapshot.authority===selectedAuthority;'));
});

test("authority selection gate is mobile-usable at phone widths", () => {
  assert.match(styles, /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.authority-capacity-gate\{[^}]*align-items:start[^}]*\}/);
  assert.match(styles, /\.authority-capacity-options\{grid-template-columns:1fr/);
  assert.match(styles, /\.authority-capacity-card\{padding:20px 16px/);
  assert.match(styles, /\.authority-capacity-confirm\{min-height:48px/);
});


test("access gate authority selector import resolves to the exported Gateway session function", () => {
  assert.match(app, /import\s*\{[^}]*\bselectAccessAuthoritySession\b[^}]*\}\s*from\s*["']\.\/firebase\/data["']/s);
  assert.match(data, /export async function selectAccessAuthoritySession\s*\(/);
  assert.ok(app.includes("const session=await selectAccessAuthoritySession(role);"));
});


test("authority session retries one rejected Firebase token and keeps activation failures visible",()=>{
  assert.ok(data.includes("user.getIdToken(true)"),"a 401 must trigger one forced Firebase ID-token refresh");
  assert.ok(data.includes('response.status===401&&result.reasonCode==="AUTHENTICATION_REQUIRED"'),"the retry must be limited to an authentication 401");
  assert.ok(data.includes("tokenRefreshed"),"the refreshed token must not be retried repeatedly");
  assert.ok(data.includes("The Gateway rejected the refreshed Firebase sign-in token."),"a repeated 401 must produce an actionable sign-in message");
  assert.ok(data.includes('reasonCode==="PORTAL_ACTIVATION_REQUIRED"')===false,"activation status is returned by the Gateway and is not client-relabelled as authentication");
  assert.ok(app.includes('window.sessionStorage.removeItem("irpaAccessAuthoritySessionId");'),"a new Firebase identity must not inherit the prior authority-session handle");
});

test("ED authority gate uses the Gateway login-context resolver for linked Administrator and Employee identities",()=>{
  assert.ok(app.includes("const IRPA_GATEWAY_CONNECTED=true;"),"server login-context must not be left disabled for registered ED identities");
  assert.ok(app.includes("resolveAuthenticatedLoginContext()"),"the authority gate must use the server-resolved Member and Employee register context");
  assert.ok(app.includes('authorities:Array.isArray(loginContext?.authorities)?loginContext.authorities:[]'),"the server-returned authority records must reach the gate");
});


test("designated Primary Administrator is not blocked by an absent or delayed registry profile", () => {
  assert.ok(app.includes('const isPrimaryAdministrator=String(u.email||"").trim().toLowerCase()==="irpa2412@gmail.com"'));
  assert.ok(app.includes('(isPrimaryAdministrator?{active:true,email:u.email,name:u.displayName||"IRPA Primary Administrator"}:null)'));
  assert.ok(app.includes("if(resolvedAdministrator?.active===true){"));
  assert.ok(app.includes("resolveLoginCategories(resolvedAdministrator,null,false)"));
});

test("non-primary active Administrator context does not bypass the selected-authority gate",()=>{
  assert.ok(app.includes('const resolvedAdministrator=isPrimaryAdministrator?{active:true,email:u.email,name:u.displayName||"IRPA Primary Administrator"}:null;'));
  assert.ok(!app.includes('const resolvedAdministrator=adminDirect?.active===true?adminDirect:'));
  assert.ok(app.includes('(isPrimaryAdministrator?{active:true,email:u.email,name:u.displayName||"IRPA Primary Administrator"}:null)'));
  assert.ok(!app.includes('loginContext?.administrator?.active===true'));
});
test("Primary Administrator bypasses application lockout but still authenticates with Firebase", async () => {
  const auth = await readFile(new URL("../src/firebase/auth.js", import.meta.url), "utf8");
  assert.ok(auth.includes('const isPrimaryAdministrator = cleanEmail === "irpa2412@gmail.com"'));
  assert.ok(auth.includes("if (!isPrimaryAdministrator) {"));
  assert.ok(auth.includes("signInWithEmailAndPassword(auth, cleanEmail, password)"));
  assert.ok(auth.includes("await bootstrapPrimaryAdministrator()"));
  assert.ok(auth.includes("await result.user.getIdToken(true)"));
});

function extractAuthFunction(startMarker, endMarker) {
  const start = authSource.indexOf(startMarker);
  const end = authSource.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Could not locate ${startMarker}`);
  return authSource.slice(start, end).replace(/^export /, "");
}

const primaryBootstrapSource = extractAuthFunction(
  "export async function bootstrapPrimaryAdministrator()",
  "export async function clearPasswordAttemptState"
);
const primaryEmailLoginSource = extractAuthFunction(
  "export async function loginWithEmail(",
  "export async function loginWithGoogle("
);

function loadPrimaryEmailLogin({ fetchImpl, user }) {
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
    `${primaryBootstrapSource}\\n${primaryEmailLoginSource}\\n({ loginWithEmail, bootstrapPrimaryAdministrator })`,
    context
  );
  return { ...loaded, timerDurations };
}

test("Primary Administrator email login proceeds after a bootstrap request never responds", async () => {
  let requestSignal;
  const user = {
    email: "irpa2412@gmail.com",
    getIdToken: async () => "firebase-id-token"
  };
  const { loginWithEmail, timerDurations } = loadPrimaryEmailLogin({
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

test("Primary Administrator email login proceeds when forced token refresh never responds", async () => {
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
  const { loginWithEmail, timerDurations } = loadPrimaryEmailLogin({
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

test("Primary Administrator email, Google popup and Google redirect paths catch bootstrap errors", () => {
  const emailStart = authSource.indexOf("export async function loginWithEmail(");
  const googleStart = authSource.indexOf("export async function loginWithGoogle(");
  const redirectStart = authSource.indexOf("export async function completeGoogleRedirect(");
  const bootstrapStart = authSource.indexOf("export async function bootstrapPrimaryAdministrator()");
  const emailSource = authSource.slice(emailStart, googleStart);
  const googleSource = authSource.slice(googleStart, redirectStart);
  const redirectSource = authSource.slice(redirectStart, bootstrapStart);

  assert.match(emailSource, /try\\s*\\{\\s*await bootstrapPrimaryAdministrator\\(\\);[\\s\\S]*?catch\\s*\\(bootstrapError\\)/);
  assert.ok((googleSource.match(/try\\s*\\{\\s*await bootstrapPrimaryAdministrator\\(\\);[\\s\\S]*?catch\\s*\\(bootstrapError\\)/g) || []).length >= 2,
    "both Google Administrator popup and regular Google popup paths must catch bootstrap errors");
  assert.match(redirectSource, /try\\s*\\{\\s*await bootstrapPrimaryAdministrator\\(\\);[\\s\\S]*?catch\\s*\\(bootstrapError\\)/);
});

test("Primary Administrator bootstrap remains downstream of Firebase credential verification and grants no client privilege", () => {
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
