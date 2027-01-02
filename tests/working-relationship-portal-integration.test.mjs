import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const app=read("../src/App.jsx");
const support=read("../src/components/OrganisationalRelationshipSupport.jsx");
const auth=read("../src/pages/AuthorizationWorkflow.jsx");
const links=read("../src/firebase/workflowLinks.js");
const rules=read("../firestore.rules");
test("relationship support is mounted in the shared authenticated shell for all portals",()=>{
 assert.match(app,/OrganisationalRelationshipSupport/);
 assert.match(app,/<OrganisationalRelationshipSupport user=\{user\} profile=\{profile\} employee=\{employee\} isAdmin=\{sessionAdministrator\}/);
 assert.match(support,/OrganisationalWorkingRelationships/);
});
test("authorisation reviewer and approver choices include active member and employee records",()=>{
 assert.match(auth,/getDocs\(collection\(db,"members"\)\)/);
 assert.match(auth,/const memberPeople=members\.docs\.map/);
 assert.match(auth,/const employeePeople=e\.filter\(isEligibleIdentity\)/);
 assert.match(auth,/sourceCollection:"members"/);
 assert.match(auth,/sourceCollection:"employees"/);
});
test("authorisation requests can reference only a relationship visible to the authenticated requester",()=>{
 assert.match(auth,/where\("supervisorUid","==",auth\.currentUser\.uid\)/);
 assert.match(auth,/where\("subordinateUid","==",auth\.currentUser\.uid\)/);
 assert.match(auth,/Working Relationship/);
 assert.match(auth,/workingRelationshipId:""/);
 assert.match(links,/workingRelationshipId/);
 assert.match(rules,/function validAuthorizationRelationshipLink\(\)/);
 assert.match(rules,/validAuthorizationRelationshipLink\(\)/);
});
test("relationship context never provisions portal roles or Firebase claims",()=>{
 assert.match(rules,/permissionsActivated",true\)==false/);
 assert.match(rules,/grantedClaims",\[\]\)==\[\]/);
 assert.match(support,/Authenticated supervisory context/);
 assert.doesNotMatch(support,/setCustomUserClaims|adminClaims|grantRole/);
});

const portalRegister=JSON.parse(read("../docs/portal-protection/portal-register.json"));
const portalScopes=[
 ["board-members-portal","Board Members Portal"],
 ["communication-and-media-portal","Communication and Media Portal"],
 ["grants-intelligence-and-funding-opportunities-portal","Grants Intelligence and Funding Opportunities Portal"],
 ["invitation-portal","Invitation Portal"],
 ["meeting-portal","Meeting Portal"],
 ["members-and-employees-portal","Members and Employees Portal"],
 ["signature-portal","Signature Portal"]
];
const sharedDependencies=[
 "src/App.jsx",
 "src/components/OrganisationalRelationshipSupport.jsx",
 "firestore.rules",
 "scripts/meeting-portal-fixture-isolation-guard.sh",
 "src/pages/OrganisationalWorkingRelationships.jsx",
 "src/governance/organisationalRelationships.js",
 "src/pages/AuthorizationWorkflow.jsx",
 "src/firebase/authorizationWorkflow.js",
 "src/firebase/workflowLinks.js"
];
test("all seven protected portals register and authorize every shared relationship dependency",()=>{
 const expectedOwners=portalScopes.map(([,name])=>name).sort();
 for(const path of sharedDependencies){
  const entry=portalRegister.shared.find(item=>item.path===path);
  assert.ok(entry,`shared dependency not registered: ${path}`);
  const actualOwners = [...entry.portals].sort();
  const allowed = path === "src/App.jsx"
    ? [[...expectedOwners, "GIS Mapping"].sort()]
    : [expectedOwners];
  assert.ok(
    allowed.some((e) => JSON.stringify(e) === JSON.stringify(actualOwners)),
    `wrong portal owners for ${path}: ${JSON.stringify(actualOwners)}`
  );
  for(const [slug] of portalScopes){
   const window=JSON.parse(read(`../docs/portal-protection/windows/${slug}.json`));
   const record=JSON.parse(read(`../docs/portal-protection/records/${slug}.json`));
   assert.ok(window.scope.includes(path),`${slug} repair window omits ${path}`);
   assert.ok(record.activeAmendment?.files?.includes(path),`${slug} Change Record omits ${path}`);
  }
 }
});

test("activated registrations from both identity registers are eligible for reviewer and approver selection",()=>{
 assert.match(auth,/const isEligibleIdentity=x=>\[x\.status,x\.employmentStatus,x\.registrationStatus\]\.some\(v=>\["active","activated"\]\.includes\(String\(v\|\|""\)\.trim\(\)\.toLowerCase\(\)\)\)/);
 assert.match(auth,/sourceCollection:"members"/);
 assert.match(auth,/sourceCollection:"employees"/);
 assert.match(auth,/recordOrigin\|\|"PRODUCTION"/);
});
test("ambiguous Research Director title remains unresolved and cannot grant research-authority navigation",()=>{
 assert.match(app,/UNRESOLVED_ROLE_TITLES=\[[^;]*"Research Director"/);
 assert.match(app,/RESEARCH_AUTHORITY_ROLES=\[[^;]*"Director Research"/);
 assert.doesNotMatch(app,/RESEARCH_AUTHORITY_ROLES=\[[^;]*"Research Director"/);
 assert.doesNotMatch(read("../src/firebase/authorizationWorkflow.js"),/"Research Director"/);
});;

test("GIS Mapping is an independently protected owner of only its approved contrast shared paths",()=>{
 const paths=["src/App.jsx","src/firebase/auth.js","src/styles/tokens.css"];
 const gisWindow=JSON.parse(read("../docs/portal-protection/windows/gis-mapping.json"));
 const gisRecord=JSON.parse(read("../docs/portal-protection/records/gis-mapping.json"));
 for(const path of paths){
  const entry=portalRegister.shared.find(item=>item.path===path);
  assert.ok(entry,`shared path not registered: ${path}`);
  assert.ok(entry.portals.includes("GIS Mapping"),`GIS Mapping is not registered for ${path}`);
  assert.ok(gisWindow.scope.includes(path),`GIS repair window omits ${path}`);
  assert.ok(gisRecord.declaration.files.includes(path),`GIS Change Record omits ${path}`);
 }
 assert.deepEqual(portalRegister.portals["GIS Mapping"].lockTests,["tests/gis-mapping-portal.test.mjs","tests/gis-plot-extractor.test.mjs","tests/gis-plot-extractor-files.test.mjs","tests/gis-workspace-integration.test.mjs"]);
});


test("Signature Portal repair amendment preserves inherited shared dependency coverage",()=>{
 const signatureRecord=JSON.parse(read("../docs/portal-protection/records/signature-portal.json"));
 for(const path of sharedDependencies){
  assert.ok(signatureRecord.activeAmendment?.files?.includes(path),`Signature Portal repair amendment omits inherited shared dependency: ${path}`);
 }
});

test("Grants Funding Portal discovery amendment preserves shared-shell history and exact review-queue scope", () => {
 const slug="grants-intelligence-and-funding-opportunities-portal";
 const record=JSON.parse(read(`../docs/portal-protection/records/${slug}.json`));
 const window=JSON.parse(read(`../docs/portal-protection/windows/${slug}.json`));
 const required=[
  "src/App.jsx",
  "src/pages/GrantIntelligencePortal.jsx",
  "docs/portal-protection/records/"+slug+".json",
  "docs/portal-protection/windows/"+slug+".json"
 ];
 for(const path of required){
  assert.ok(record.activeAmendment?.files?.includes(path),`Grants active amendment omits ${path}`);
  assert.ok(record.declaration?.files?.includes(path),`Grants declaration omits ${path}`);
  assert.ok(window.scope.includes(path),`Grants repair window omits ${path}`);
 }
 assert.ok(record.amendmentHistory?.some(entry=>entry.id==="FUNDING-DISCOVERY-2027-01-01"));
 assert.equal(window.status,"open");
 assert.equal(window.expiresAt,"2027-01-02T06:33:18.030Z");
});
