import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {authorityGateMode} from "../drive-gateway/src/authorityRegistry.mjs";

const app=await readFile(new URL("../src/App.jsx",import.meta.url),"utf8");
const data=await readFile(new URL("../src/firebase/data.js",import.meta.url),"utf8");
const styles=await readFile(new URL("../src/styles.css",import.meta.url),"utf8").catch(()=> "");
const gate=app.slice(app.indexOf("function AuthorityCapacityGate"),app.indexOf("class ResearchPortalRuntimeBoundary"));
const shell=app.slice(app.indexOf("function Shell("),app.indexOf("const NAV_ICONS"));

test("the gate displays only the Gateway-returned registry authorities and has no browser-derived fallback",()=>{
 assert.match(app,/getVerifiedAccessAuthorities\(\)/);
 assert.match(shell,/const authorityRecords=verifiedAuthorityRecords/);
 assert.match(shell,/const authorityCategories=authorityRecords\.map\(authority=>authority\.title\)/);
 assert.doesNotMatch(gate,/fallback|categories/);
 assert.match(gate,/authority\.description/);
 assert.match(gate,/authority\.capabilities/);
});

test("zero, one and multiple verified authorities have distinct fail-closed gate modes",()=>{
 assert.equal(authorityGateMode([]),"REFUSED");
 assert.equal(authorityGateMode([{title:"Employee"}]),"AUTO");
 assert.equal(authorityGateMode([{title:"Employee"},{title:"Programme Officer"}]),"SELECT");
 assert.match(shell,/authorityGateMode\(authorityRecords\)/);
 assert.match(shell,/authorities\.length===1/);
 assert.match(shell,/authorityAccessRefused/);
 assert.match(gate,/Access Authority Unavailable/);
});

test("a single verified authority is established through the same Gateway session without showing the selection gate",()=>{
 assert.match(shell,/if\(!session&&authorities\.length===1\)/);
 assert.match(shell,/selectAccessAuthoritySession\(authorities\[0\]\.title\)/);
 assert.match(shell,/if\(session&&authorities\.some\(authority=>authority\.title===session\.authorityRole\)\)/);
 assert.match(shell,/authoritySelectionRequired=!meetingInviteSession&&gateMode==="SELECT"/);
});

test("the browser adopts a selected authority only after the Gateway confirms it",()=>{
 const confirm=shell.slice(shell.indexOf("const confirmInitialAuthority"),shell.indexOf("useEffect(()=>{if\(sessionAdministrator",shell.indexOf("const confirmInitialAuthority")));
 assert.match(confirm,/selectAccessAuthoritySession\(role\)/);
 assert.match(confirm,/session\?\.authorityRole!==role/);
 assert.ok(confirm.indexOf("session?.authorityRole!==role")<confirm.indexOf("setStoredAuthority(role)"));
 assert.match(data,/export async function selectAccessAuthoritySession/);
 assert.match(data,/result\.session\?\.authorityRole!==role/);
});

test("every authority description is programmatically associated with its option",()=>{
 assert.match(gate,/aria-describedby=\{descriptionId\}/);
 assert.match(gate,/id=\{descriptionId\} className="authority-capacity-office-description"/);
 assert.match(gate,/authority\.description/);
 assert.match(gate,/aria-labelledby="authority-gate-title" aria-describedby="authority-gate-description"/);
});

test("role duties and session context never silently add a second office",()=>{
 const duties=app.slice(app.indexOf("function PinnedRoleDuties"),app.indexOf("function Dashboard"));
 assert.match(duties,/const candidates=\[selectedAuthority\]/);
 assert.doesNotMatch(duties,/roles\.push\(secretary\)|isExecutiveDirector&&!roles/);
 assert.match(shell,/roles:\[selectedAuthority\]/);
});

test("administrator access is a registry capability, not an identity-count exception",()=>{
 assert.match(shell,/authorityHasCapability\(selectedAuthority,"administrator"\)/);
 assert.doesNotMatch(shell,/administratorIdentityAvailable/);
 assert.doesNotMatch(shell,/authorityCategories\.length<2/);
});

test("the authority switch uses the same server-side session function",()=>{
 assert.match(shell,/const confirmInitialAuthority=async authority/);
 assert.match(shell,/selectAccessAuthoritySession\(role\)/);
 assert.match(shell,/onConfirm=\{confirmInitialAuthority\}/);
 assert.match(shell,/onSwitchAuthority=!sessionAdministrator&&Boolean\(selectedAuthority\)&&authorityCategories\.length>1/);
});

test("authority selector remains mobile-usable at phone widths",()=>{
 assert.match(styles,/@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.authority-capacity-gate\{[^}]*align-items:start[^}]*\}/);
 assert.match(styles,/\.authority-capacity-options\{grid-template-columns:1fr/);
 assert.match(styles,/\.authority-capacity-card\{padding:20px 16px/);
 assert.match(styles,/\.authority-capacity-confirm\{min-height:48px/);
});
