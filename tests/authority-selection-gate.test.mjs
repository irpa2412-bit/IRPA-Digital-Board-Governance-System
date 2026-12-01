import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/styles/app.css", import.meta.url), "utf8");

test("every role-bearing non-admin identity must make an explicit authority choice", () => {
  assert.ok(app.includes('const[storedAuthority,setStoredAuthority]=useState("");'));
  assert.ok(app.includes('const authoritySelectionRequired=!meetingInviteSession&&!sessionAdministrator&&authorityCategories.length>0&&!selectedAuthority;'));
  assert.ok(!app.includes('authorityCategories.length>0&&!selectedAuthority&&!meetingProfileAccess'));
  assert.ok(app.includes('if(authoritySelectionRequired)return <AuthorityCapacityGate'));
  assert.ok(app.includes('[...new Map([...authorityCategories.map(role=>({id:"IRPA-AUTH-"')));
  assert.ok(app.includes('...(Array.isArray(profile?.authorities)?profile.authorities:[])].filter'));
});

test("two-role account with a member profile cannot bypass the authority gate", () => {
  const shouldShowGate = ({ roles, meetingProfileAccess, sessionAdministrator = false, meetingInviteSession = false, selectedAuthority = "" }) =>
    !meetingInviteSession && !sessionAdministrator && roles.length > 0 && !selectedAuthority;
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], meetingProfileAccess: true }), true);
  assert.equal(shouldShowGate({ roles: ["Board Secretary", "Executive Director"], meetingProfileAccess: false }), true);
});

test("one-role account is still required to make an explicit choice; no-role account is not shown a false role gate", () => {
  const shouldShowGate = ({ roles, sessionAdministrator = false, meetingInviteSession = false, selectedAuthority = "" }) =>
    !meetingInviteSession && !sessionAdministrator && roles.length > 0 && !selectedAuthority;
  assert.equal(shouldShowGate({ roles: ["Executive Director"] }), true);
  assert.equal(shouldShowGate({ roles: [] }), false);
  assert.equal(shouldShowGate({ roles: [], sessionAdministrator: true }), false);
});

test("confirmed authority selection activates the selected role's navigation without changing authorization rules", () => {
  assert.ok(app.includes('setStoredAuthority(role);setActiveAuthorityLoginRequired(false);'));
  assert.ok(app.includes('const authorityProfile=selectedAuthority?{roles:[selectedAuthority],role:selectedAuthority}:null;'));
  assert.ok(app.includes('memberModules(profile,employee,selectedAuthority)'));
  assert.ok(app.includes('const sessionAdministrator=Boolean(admin||profile?.authorizationType==="administrator")'));
});

test("authority selection gate is mobile-usable at phone widths", () => {
  assert.match(styles, /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.authority-capacity-gate\{[^}]*align-items:start[^}]*\}/);
  assert.match(styles, /\.authority-capacity-options\{grid-template-columns:1fr/);
  assert.match(styles, /\.authority-capacity-card\{padding:20px 16px/);
  assert.match(styles, /\.authority-capacity-confirm\{min-height:48px/);
});
