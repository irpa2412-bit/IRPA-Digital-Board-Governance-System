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
  assert.ok(app.includes('const administratorIdentityAvailable=profile?.identityResolution!=="EXECUTIVE_DIRECTOR_APPOINTMENT"&&Boolean(admin||profile?.authorizationType==="administrator");const sessionAdministrator=administratorIdentityAvailable&&(authorityCategories.length<2||storedAuthority==="Administrator");'));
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


function extractAppStatement(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `Could not locate App.jsx statement: ${marker}`);
  const end = source.indexOf(";", start);
  assert.ok(end > start, `Could not locate statement terminator: ${marker}`);
  return source.slice(start, end + 1);
}

function resolvePrimaryAdministratorFromApp(email) {
  const identityStatement = extractAppStatement(app, "const isPrimaryAdministrator=String(u.email||\"\").trim().toLowerCase()===\"irpa2412@gmail.com\"");
  const administratorStatement = extractAppStatement(app, "const resolvedAdministrator=isPrimaryAdministrator?");
  return vm.runInNewContext(`${identityStatement}\n${administratorStatement}\n({ isPrimaryAdministrator, resolvedAdministrator })`, {
    u: { email, displayName: "Test User" }
  });
}

function resolveAdministratorGateFromApp({ admin = null, profile = null, authorityCategories = [], storedAuthority = "" }) {
  const identityStatement = extractAppStatement(app, "const administratorIdentityAvailable=");
  const sessionStatement = extractAppStatement(app, "const sessionAdministrator=");
  return vm.runInNewContext(`${identityStatement}\n${sessionStatement}\n({ administratorIdentityAvailable, sessionAdministrator })`, {
    admin, profile, authorityCategories, storedAuthority
  });
}

test("designated Primary Administrator is not blocked by an absent or delayed registry profile", () => {
  const primary = resolvePrimaryAdministratorFromApp("  IRPA2412@GMAIL.COM  ");
  assert.equal(primary.isPrimaryAdministrator, true);
  assert.equal(primary.resolvedAdministrator.active, true);
  assert.equal(primary.resolvedAdministrator.email, "  IRPA2412@GMAIL.COM  ");
  const primaryWithoutRegistryProfile = resolvePrimaryAdministratorFromApp("irpa2412@gmail.com");
  assert.equal(primaryWithoutRegistryProfile.resolvedAdministrator.active, true,
    "the designated account must resolve as Administrator without a registry profile");
  const ordinaryAccount = resolvePrimaryAdministratorFromApp("staff@irpa.or.tz");
  assert.equal(ordinaryAccount.isPrimaryAdministrator, false);
  assert.equal(ordinaryAccount.resolvedAdministrator, null,
    "an ordinary account must not receive the Primary Administrator fallback");
  assert.ok(app.includes('const assignedRoles=isPrimaryAdministrator?["Administrator"]:'),
    "the designated Primary Administrator must have exactly one declared capacity");
});

test("Primary Administrator profile excludes stale claims and unrelated registry capacities", () => {
  const profileStatement = extractAppStatement(app, "const accountProfile=isPrimaryAdministrator?");
  const assignedRolesStatement = extractAppStatement(app, 'const assignedRoles=isPrimaryAdministrator?["Administrator"]:');
  const resolvedAdministrator = { active: true, email: "irpa2412@gmail.com", name: "IRPA Primary Administrator" };
  const accountProfile = vm.runInNewContext(
    `${profileStatement}\naccountProfile`,
    {
      isPrimaryAdministrator: true,
      resolvedAdministrator,
      verifiedProfile: { role: "Board Secretary", roles: ["Board Secretary"], assignedRoles: ["Executive Director"] },
      verifiedEmployee: { role: "IT Specialist", roles: ["IT Specialist"] },
      verifiedAuditor: { role: "External Auditor" }
    }
  );
  const assignedRoles = vm.runInNewContext(
    `${assignedRolesStatement}\nassignedRoles`,
    {
      isPrimaryAdministrator: true,
      verifiedProfile: { roles: ["Board Secretary"] },
      verifiedEmployee: { roles: ["IT Specialist"] },
      claimsProfile: { roles: ["Authenticated User"] },
      resolvedAdministrator,
      serverRoles: ["Authenticated User"],
      resolveLoginCategories: () => ["Unrelated Capacity"]
    }
  );
  assert.equal(accountProfile.email, "irpa2412@gmail.com");
  assert.equal(accountProfile.name, "IRPA Primary Administrator");
  assert.deepEqual(Array.from(assignedRoles), ["Administrator"]);
  assert.ok(app.includes("setEmployee(isPrimaryAdministrator?null:verifiedEmployee);"),
    "the single-capacity Primary Administrator profile must not carry a separate employee capacity");
  assert.ok(app.includes("authorities:isPrimaryAdministrator?[]:(Array.isArray(loginContext?.authorities)?loginContext.authorities:[])"),
    "stale Gateway authority records must not repopulate the Primary Administrator's selector");
  const resolverStart = app.indexOf("function resolveLoginCategories(");
  const resolverEnd = app.indexOf("\nfunction LoginCategoryBadges", resolverStart);
  assert.ok(resolverStart >= 0 && resolverEnd > resolverStart);
  const categories = vm.runInNewContext(
    `${app.slice(resolverStart, resolverEnd)}\nresolveLoginCategories(profile, null, false)`,
    {
      profile: {
        ...resolvedAdministrator,
        role: "Administrator",
        roles: Array.from(assignedRoles),
        authorities: [],
        administratorAvailable: true,
        authorizationType: "administrator"
      }
    }
  );
  assert.deepEqual(Array.from(categories), ["Administrator"]);
  const gate = resolveAdministratorGateFromApp({
    admin: true,
    profile: { authorizationType: "administrator", administratorAvailable: true },
    authorityCategories: Array.from(categories)
  });
  assert.equal(gate.sessionAdministrator, true);
});

test("non-primary active Administrator context does not bypass the selected-authority gate",()=>{
  const ordinaryAccount = resolvePrimaryAdministratorFromApp("administrator@irpa.or.tz");
  assert.equal(ordinaryAccount.isPrimaryAdministrator, false);
  assert.equal(ordinaryAccount.resolvedAdministrator, null,
    "a non-primary account must not enter the designated-account fallback");
  assert.ok(!app.includes('const resolvedAdministrator=adminDirect?.active===true?adminDirect:'));
  assert.ok(!app.includes('loginContext?.administrator?.active===true'));

  const unselectedAdministrator = resolveAdministratorGateFromApp({
    admin: { active: true }, profile: { authorizationType: "administrator" },
    authorityCategories: ["Board Secretary", "Executive Director"], storedAuthority: ""
  });
  assert.equal(unselectedAdministrator.administratorIdentityAvailable, true);
  assert.equal(unselectedAdministrator.sessionAdministrator, false,
    "an Administrator identity with multiple capacities must not become the active Administrator session before selection");

  const selectedAdministrator = resolveAdministratorGateFromApp({
    admin: { active: true }, profile: { authorizationType: "administrator" },
    authorityCategories: ["Board Secretary", "Executive Director", "Administrator"], storedAuthority: "Administrator"
  });
  assert.equal(selectedAdministrator.sessionAdministrator, true,
    "the Administrator session is available after the Administrator authority is explicitly selected");
});

test("Primary Administrator bypasses application lockout but still authenticates with Firebase", async () => {
  const events = [];
  const user = {
    email: "irpa2412@gmail.com",
    getIdToken: async forceRefresh => {
      events.push(forceRefresh ? "forced-token-refresh" : "initial-token");
      return forceRefresh ? "refreshed-token" : "firebase-id-token";
    }
  };
  const { loginWithEmail } = loadPrimaryEmailLogin({
    user, events,
    signInImpl: async () => { events.push("firebase-credential-verification"); return { user }; },
    passwordSecurityRequestImpl: async path => { events.push(`password-security:${path}`); return { ok: true }; },
    fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) })
  });
  const signedInUser = await loginWithEmail("IRPA2412@GMAIL.COM", "valid-password");
  assert.equal(signedInUser, user, "successful Firebase authentication must return the authenticated user");
  assert.ok(events.includes("firebase-credential-verification"), "Firebase must verify the submitted credentials");
  assert.ok(events.includes("bootstrap-request"), "the designated account must attempt Gateway bootstrap");
  assert.ok(!events.some(event => event.startsWith("password-security:")),
    "the designated Primary Administrator must bypass application password-attempt lockout endpoints");
  assert.ok(events.indexOf("firebase-credential-verification") < events.indexOf("bootstrap-request"),
    "Gateway bootstrap must not run before Firebase credential verification");
  assert.ok(events.indexOf("bootstrap-request") < events.indexOf("forced-token-refresh"),
    "forced token refresh must occur only after successful Gateway bootstrap");

  const rejectedEvents = [];
  const rejectedLogin = loadPrimaryEmailLogin({
    user, events: rejectedEvents,
    signInImpl: async () => { rejectedEvents.push("firebase-credential-rejected"); throw Object.assign(new Error("Invalid Firebase credentials"), { code: "auth/invalid-credential" }); },
    fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) })
  });
  await assert.rejects(rejectedLogin.loginWithEmail("irpa2412@gmail.com", "invalid-password"), /Invalid Firebase credentials/);
  assert.ok(rejectedEvents.includes("firebase-credential-rejected"));
  assert.ok(!rejectedEvents.includes("bootstrap-request"), "failed Firebase credential verification must prevent Gateway bootstrap");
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

function loadPrimaryEmailLogin({
  fetchImpl, user, events = [], signInImpl = async () => ({ user }),
  passwordSecurityRequestImpl = async () => ({ ok: true })
}) {
  const auth = { currentUser: null };
  const timerDurations = [];
  const context = {
    auth,
    GOVERNANCE_GATEWAY_ORIGIN: "https://gateway.example",
    AbortController,
    fetch: async (...args) => { events.push("bootstrap-request"); return fetchImpl(...args); },
    setTimeout(callback, milliseconds) {
      timerDurations.push(milliseconds);
      return setTimeout(callback, milliseconds === 5000 ? 5 : milliseconds);
    },
    clearTimeout,
    console: { warn() {} },
    signInWithEmailAndPassword: async (...args) => {
      const result = await signInImpl(...args);
      if (result?.user) auth.currentUser = result.user;
      return result;
    },
    passwordSecurityRequest: async (...args) => passwordSecurityRequestImpl(...args),
    firebaseErrorMessage: error => error?.message || "Firebase sign-in failed."
  };
  const loaded = vm.runInNewContext(
    `${primaryBootstrapSource}\n${primaryEmailLoginSource}\n({ loginWithEmail, bootstrapPrimaryAdministrator })`,
    context
  );
  return { ...loaded, timerDurations, events };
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
  const events = [];
  const preRefreshClaims = { admin: false, irpaRoles: ["Authenticated User"] };
  const user = {
    email: "irpa2412@gmail.com",
    claims: preRefreshClaims,
    getIdToken: async forceRefresh => {
      if (forceRefresh) {
        events.push("forced-token-refresh");
        forcedRefreshStarted = true;
        return new Promise(() => {});
      }
      events.push("initial-token");
      return "firebase-id-token";
    }
  };
  const { loginWithEmail, timerDurations } = loadPrimaryEmailLogin({
    user, events,
    fetchImpl: async () => ({
      ok: true,
      json: async () => { events.push("bootstrap-succeeded"); return { ok: true }; }
    })
  });
  const signedInUser = await loginWithEmail("irpa2412@gmail.com", "valid-password");
  assert.equal(signedInUser, user, "token-refresh timeout must not invalidate the existing Firebase session");
  assert.equal(forcedRefreshStarted, true);
  assert.ok(events.indexOf("bootstrap-succeeded") >= 0 &&
    events.indexOf("bootstrap-succeeded") < events.indexOf("forced-token-refresh"),
    "forced token refresh must start only after Gateway bootstrap succeeds");
  assert.equal(user.claims, preRefreshClaims,
    "a timed-out refresh must retain the authenticated user's existing claims");
  assert.deepEqual(user.claims, { admin: false, irpaRoles: ["Authenticated User"] },
    "pre-refresh claims must remain unchanged when forced refresh times out");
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

  assert.match(emailSource, /try\s*\{\s*await bootstrapPrimaryAdministrator\(\);[\s\S]*?catch\s*\(bootstrapError\)/);
  assert.ok((googleSource.match(/try\s*\{\s*await bootstrapPrimaryAdministrator\(\);[\s\S]*?catch\s*\(bootstrapError\)/g) || []).length >= 2,
    "both Google Administrator popup and regular Google popup paths must catch bootstrap errors");
  assert.match(redirectSource, /try\s*\{\s*await bootstrapPrimaryAdministrator\(\);[\s\S]*?catch\s*\(bootstrapError\)/);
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

test("direct portal entry and Board Portal navigation cannot bypass the integrated authority-selection gate",()=>{
  const gate=app.indexOf("if(authoritySelectionRequired)return <AuthorityCapacityGate");
  const firstPortalContent=app.indexOf("return <><FieldEntryDataGate");
  const boardPortal=app.indexOf('active==="Board Members Registration"');
  const employeePortal=app.indexOf('active==="Members & Personnel"');
  const approvalPortal=app.indexOf('active==="Authorization & Approvals"');
  assert.ok(gate>=0&&firstPortalContent>gate,"the authority gate must return before rendering the authenticated portal shell");
  assert.ok(boardPortal>gate&&employeePortal>gate&&approvalPortal>gate,"Board, personnel and approval portals must all remain behind the same gate");
  assert.ok(app.includes("const authoritySelectionRequired=!meetingInviteSession&&!sessionAdministrator&&authorityCategories.length>0&&!selectedAuthority;"));
  assert.ok(!app.includes('(authorityCategories.length===1?authorityCategories[0]:"")'),"a single available capacity must not be auto-selected");
  assert.ok(app.includes('setStoredAuthority(role);')&&app.includes("const session=await selectAccessAuthoritySession(role);"),"the selected authority must be server-verified before the gate is released");
  assert.ok(app.includes('session?.uid!==user?.uid||session?.authorityRole!==role'),"a session for another UID or authority must not unlock the portal");
});


test("authenticated requester return route is dispatched before the general authority gate can mount the Shell",()=>{
  const appSource=app;
  const accessDenied=appSource.indexOf("if(!profile)return <AccessDenied");
  const requesterDispatch=appSource.indexOf('if(shouldOpenPaymentSheetRequesterEntry(window.location.search,{user,profile,invitationState:invitationRouteState}))return <><FieldEntryDataGate portal="Signature Platform"/>');
  const gatewaySigning=appSource.indexOf("if(gatewaySigningToken)return <GatewaySigningPortal token={gatewaySigningToken}/>");
  const shell=appSource.indexOf("return <Shell buttonFeedback=");
  assert.ok(accessDenied>=0&&requesterDispatch>accessDenied,
    "requester route is not opened until Firebase auth and application profile resolution have completed");
  assert.ok(gatewaySigning>requesterDispatch&&shell>requesterDispatch,
    "the requester portal mounts before the general Shell authority gate is evaluated");
  assert.ok(appSource.includes('import {shouldOpenPaymentSheetRequesterEntry} from "./utils/signature/paymentSheetRoute.mjs";'));
  assert.ok(appSource.includes('<FieldEntryDataGate portal="Signature Platform"/>'),
    "the requester entry retains the Signature Portal TRIAL/ACTUAL field-entry control");
  assert.ok(appSource.includes('data-active-portal-content="Signature Platform"'),
    "the requester deep link mounts within the Signature Portal workspace context");
  assert.ok(appSource.includes("const authoritySelectionRequired=!meetingInviteSession&&!sessionAdministrator&&authorityCategories.length>0&&!selectedAuthority;"),
    "ordinary portal navigation retains the existing explicit authority selection gate");
  assert.ok(appSource.includes("if(authoritySelectionRequired)return <AuthorityCapacityGate"),
    "the shared authority gate remains active for all non-requester routes");
});
