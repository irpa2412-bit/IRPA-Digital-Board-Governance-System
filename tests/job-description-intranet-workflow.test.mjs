import test from"node:test";
import assert from"node:assert/strict";
import fs from"node:fs";
const portal=fs.readFileSync("src/pages/RolesAssignmentPortal.jsx","utf8");
const portalCss=fs.readFileSync("src/pages/RolesAssignmentPortal.css","utf8");
const app=fs.readFileSync("src/App.jsx","utf8");
const profile=fs.readFileSync("src/pages/AdministrativeProfiles.jsx","utf8");
const authorizationPage=fs.readFileSync("src/pages/AuthorizationWorkflow.jsx","utf8");
const authorizationService=fs.readFileSync("src/firebase/authorizationWorkflow.js","utf8");
const eligibility=fs.readFileSync("src/authorization/roleAssignmentEligibility.mjs","utf8");
const rules=fs.readFileSync("firestore.rules","utf8");
const stagingRules=fs.readFileSync("firestore.staging.rules","utf8");

test("Roles Assignment is a dedicated, Administrator/ED-controlled portal",()=>{
 assert.match(app,/Roles Assignment Portal/);
 assert.match(app,/active==="Roles Assignment"/);
 assert.match(app,/sessionAdministrator\|\|selectedAuthority==="Executive Director"/);
 assert.match(portal,/data-testid="roles-assignment-portal"/);
});

test("ED releases versioned job descriptions to the Administrator",()=>{
 assert.match(portal,/RELEASED_TO_ADMINISTRATOR/);
 assert.match(portal,/releasedByCapacity:"Executive Director"/);
 assert.match(portal,/async function releaseRole/);
 assert.match(rules,/match \/jobDescriptionReleases\/{roleId}/);
 assert.match(rules,/jobDescriptionExecutiveDirector\(\).*RELEASED_TO_ADMINISTRATOR/s);
});

test("Administrator assigns only released Secretariat roles to active personnel",()=>{
 assert.match(portal,/async function assignRole/);
 assert.match(portal,/assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE"/);
 assert.match(portal,/assignedByCapacity:"Administrator"/);
 assert.match(portal,/sourceReleaseVersion:source.version/);
 assert.match(rules,/match \/roleAssignments\/{assignmentId}/);
 assert.match(rules,/roleAssignmentTargetActive\(request\.resource\.data\)/);
 assert.match(rules,/get\(\/databases\/\$\(database\)\/documents\/jobDescriptionReleases/);
});

test("Role assignment requires neither appointment references nor a Board resolution",()=>{
 assert.match(portal,/assignmentRequiresBoardResolution:false/);
 assert.doesNotMatch(portal,/appointmentReference|delegationReference|resolutionReference|boardResolutionReference/);
 assert.match(rules,/!request\.resource\.data\.keys\(\)\.hasAny\(\["appointmentReference","delegationReference","resolutionReference","boardResolutionReference"\]\)/);
});

test("Role assignments are separate from employment appointments and access claims",()=>{
 assert.match(portal,/appointmentAuthority:"Executive Director"/);
 assert.match(portal,/permissionsActivated:false/);
 assert.match(portal,/grantedClaims:\[\]/);
 assert.match(rules,/permissionsActivated",true\)==false/);
 assert.match(rules,/allow delete:if false/);
});

test("Personnel register receives the active assignment projection and history can be ended",()=>{
 assert.match(portal,/assignedRoleEntries:\[\.\.\.current,projection\]/);
 assert.match(portal,/status:"ENDED"/);
 assert.match(profile,/Secretariat role assignments/);
 assert.match(profile,/assignedRoleEntries/);
});

test("Authorization reviewer eligibility is sourced from current role assignments",()=>{
 assert.match(authorizationPage,/personOptions\(ROLES\.reviewer\)/);
 assert.match(authorizationPage,/reviewerRoleAssignmentId/);
 assert.match(authorizationPage,/current Secretariat role assignment/);
 assert.match(authorizationService,/hasActiveAssignmentId\(reviewerProfile\.data\(\),input\.reviewerRoleAssignmentId,ROLES\.reviewer\)/);
 assert.match(authorizationService,/hasActiveAssignmentId\(reviewerData,r\.reviewerRoleAssignmentId,ROLES\.reviewer\)/);
 assert.match(eligibility,/getActiveRoleAssignmentEntries/);
});

test("Approval authority remains sourced from ED delegation, not administrative role assignment",()=>{
 assert.match(authorizationService,/api\/authorization\/approver-options/);
 assert.match(authorizationService,/approverDelegationId/);
 assert.match(authorizationService,/self-approval is prohibited/i);
});

test("Administrative Profiles and Authorization share the personnel register projection",()=>{
 assert.match(profile,/assignedRoleEntries:Array\.isArray\(record\.assignedRoleEntries\)/);
 assert.match(authorizationPage,/roleEntries:getActiveRoleAssignmentEntries/);
});

test("Production and staging rules contain matching role assignment controls",()=>{
 for(const source of [rules,stagingRules]){
  assert.match(source,/match \/jobDescriptionReleases\/{roleId}/);
  assert.match(source,/match \/roleAssignments\/{assignmentId}/);
  assert.match(source,/assignmentRequiresBoardResolution/);
  assert.match(source,/allow delete:if false/);
 }
});

test("Roles Assignment Portal is responsive and keyboard operable",()=>{
 assert.match(portalCss,/@media\(max-width:700px\)/);
 assert.match(portalCss,/grid-template-columns:minmax\(0,1fr\)/);
 assert.match(portalCss,/:focus-visible/);
 assert.match(portalCss,/overflow-wrap:anywhere/);
});
