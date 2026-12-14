import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/styles/app.css", import.meta.url), "utf8");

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
    const hasExecutiveDirectorAuthority = roles.some(role => String(role).trim().toLowerCase() === "executive director");
    const sessionAdministrator = administratorIdentityAvailable && (effectiveAuthority === "Administrator" || (roles.length < 2 && !hasExecutiveDirectorAuthority));
    return !meetingInviteSession && !sessionAdministrator && roles.length > 0 && !effectiveAuthority;
  };
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: true, meetingProfileAccess: true }), true);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: false }), true);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: true, selectedAuthority: "Administrator" }), false);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], administratorIdentityAvailable: true, selectedAuthority: "Board Secretary" }), false);
  assert.equal(shouldShowGate({ roles: ["Executive Director"], administratorIdentityAvailable: false }), true);
  assert.equal(shouldShowGate({ roles: ["Executive Director"], administratorIdentityAvailable: true }), true);
  assert.equal(shouldShowGate({ roles: ["Executive Director"], administratorIdentityAvailable: true, selectedAuthority: "Administrator" }), false);
});

test("one-role non-admin account must explicitly choose; administrator-only and no-role paths remain distinct", () => {
  const shouldShowGate = ({ roles, administratorIdentityAvailable = false, meetingInviteSession = false, selectedAuthority = "" }) => {
    const effectiveAuthority = selectedAuthority;
    const hasExecutiveDirectorAuthority = roles.some(role => String(role).trim().toLowerCase() === "executive director");
    const sessionAdministrator = administratorIdentityAvailable && (effectiveAuthority === "Administrator" || (roles.length < 2 && !hasExecutiveDirectorAuthority));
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
  assert.ok(app.includes('setStoredAuthority(role);setActiveAuthorityLoginRequired(false);'));
  assert.ok(app.includes('const authorityProfile=selectedAuthority?{roles:[selectedAuthority],role:selectedAuthority}:null;'));
  assert.ok(app.includes('memberModules(profile,employee,selectedAuthority)'));
  assert.ok(app.includes('const administratorIdentityAvailable=Boolean(admin||profile?.authorizationType==="administrator");const executiveDirectorAuthorityAvailable=authorityCategories.some(role=>String(role||"").trim().toLowerCase()==="executive director");const sessionAdministrator=administratorIdentityAvailable&&(storedAuthority==="Administrator"||(authorityCategories.length<2&&!executiveDirectorAuthorityAvailable));'));
  assert.ok(app.includes('administratorIdentityAvailable||admin?.active===true'));
  assert.ok(app.includes('<Meetings onNavigate={navigateWithWorkflowContext} admin={sessionAdministrator?admin:null}/>'));
  assert.ok(app.includes('const canRecover=sessionAdministrator||!recoverySnapshot.authority||recoverySnapshot.authority===selectedAuthority;'));
});

test("authority selection gate is mobile-usable at phone widths", () => {
  assert.match(styles, /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.authority-capacity-gate\{[^}]*align-items:start[^}]*\}/);
  assert.match(styles, /\.authority-capacity-options\{grid-template-columns:1fr/);
  assert.match(styles, /\.authority-capacity-card\{padding:20px 16px/);
  assert.match(styles, /\.authority-capacity-confirm\{min-height:48px/);
});
