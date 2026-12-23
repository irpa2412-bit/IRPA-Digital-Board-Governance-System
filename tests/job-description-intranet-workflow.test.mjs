import test from"node:test";
import assert from"node:assert/strict";
import fs from"node:fs";
const portal=fs.readFileSync("src/pages/RolesAssignmentPortal.jsx","utf8");
const portalCss=fs.readFileSync("src/pages/RolesAssignmentPortal.css","utf8");
const oldPage=fs.readFileSync("src/pages/JobDescriptionWorkflowPortal.jsx","utf8");
const app=fs.readFileSync("src/App.jsx","utf8");
const profile=fs.readFileSync("src/pages/AdministrativeProfiles.jsx","utf8");
const authorizationPage=fs.readFileSync("src/pages/AuthorizationWorkflow.jsx","utf8");
const authorizationService=fs.readFileSync("src/firebase/authorizationWorkflow.js","utf8");
const eligibility=fs.readFileSync("src/authorization/roleAssignmentEligibility.mjs","utf8");
const rules=fs.readFileSync("firestore.rules","utf8");
const stagingRules=fs.readFileSync("firestore.staging.rules","utf8");

test("Executive Director has a dedicated Roles Assignment administration route",()=>{
 assert.match(app,/Roles Assignment Portal/);
 assert.match(app,/active==="Roles Assignment"/);
 assert.match(app,/sessionAdministrator\|\|selectedAuthority==="Executive Director"/);
 assert.match(app,/Roles Assignment is restricted to the Administrator and Executive Director/);
 assert.match(portal,/data-testid="roles-assignment-portal"/);
});

test("Executive Director alone releases versioned job descriptions to the Administrator",()=>{
 assert.match(portal,/if\(!isExecutiveDirector\|\|!uid\)return/);
 assert.match(portal,/RELEASED_TO_ADMINISTRATOR/);
 assert.match(portal,/releasedByCapacity:"Executive Director"/);
 assert.match(portal,/async function releaseRole/);
 assert.match(rules,/match \/jobDescriptionReleases\/{roleId}/);
 assert.match(rules,/jobDescriptionExecutiveDirector\(\).*RELEASED_TO_ADMINISTRATOR/s);
});

test("Administrator assigns only released Secretariat roles to active personnel",()=>{
 assert.match(portal,/if\(!isAdmin\|\|!uid\)return/);
 assert.match(portal,/async function assignRole/);
 assert.match(portal,/assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE"/);
 assert.match(portal,/assignedByCapacity:"Administrator"/);
 assert.match(portal,/sourceReleaseVersion:source.version/);
 assert.match(rules,/match \/roleAssignments\/{assignmentId}/);
 assert.match(rules,/roleAssignmentTargetActive\(request\.resource\.data\)/);
 assert.match(rules,/get\(\/databases\/\$\(database\)\/documents\/jobDescriptionReleases/);
});

test("Administrator cannot change the released job description and assignment preserves its snapshot",()=>{
 assert.match(portal,/roleSnapshot:source\.roleSnapshot/);
 assert.match(portal,/sourceReleaseVersion:source\.version/);assert.match(portal,/sourceRecordId:person\.id/);
 assert.match(portal,/The approved job description is read-only here/);
 assert.match(rules,/get\(\/databases\/\$\(database\)\/documents\/jobDescriptionReleases/);
 assert.match(rules,/roleSnapshot",null\)==request\.resource\.data\.get\("roleSnapshot",null\)/);assert.match(rules,/get\("roleTitle",""\)==request\.resource\.data\.get\("roleTitle",""\)/);assert.match(stagingRules,/get\("roleTitle",""\)==request\.resource\.data\.get\("roleTitle",""\)/);
});

test("Secretariat assignment has no Board resolution, appointment or delegation prerequisite",()=>{
 assert.match(portal,/assignmentRequiresBoardResolution:false/);
 assert.doesNotMatch(portal,/appointmentReference|delegationReference|resolutionReference|boardResolutionReference/);
 assert.match(rules,/!request\.resource\.data\.keys\(\)\.hasAny\(\["appointmentReference","delegationReference","resolutionReference","boardResolutionReference"\]\)/);
});

test("Reserved Board, ED and Administrator roles cannot be assigned",()=>{
 assert.match(portal,/RESERVED_ROLE_IDS/);
 assert.match(portal,/!RESERVED_ROLE_IDS\.has\(role\.id\)/);
 assert.match(portal,/!RESERVED_ROLE_IDS\.has\(item\.roleId\)/);
 assert.match(rules,/jobDescriptionReservedRole\(request\.resource\.data\.get\("roleId"/);assert.match(rules,/"interim-sole-approver"/);assert.match(stagingRules,/"interim-sole-approver"/);
});

test("Administrator cannot self-assign a Secretariat role",()=>{
 assert.match(portal,/person\.uid===uid/);
 assert.match(rules,/request\.resource\.data\.get\("assignedToUid",""\)!=request\.auth\.uid/);
});

test("Assignment remains separate from employment appointment, approval powers and Firebase claims",()=>{
 assert.match(portal,/appointmentAuthority:"Executive Director"/);
 assert.match(portal,/permissionsActivated:false/);
 assert.match(portal,/grantedClaims:\[\]/);
 assert.match(rules,/permissionsActivated",true\)==false/);
 assert.match(rules,/allow delete:if false/);
});

test("Delegate sees only assignment records linked to the authenticated UID",()=>{
 assert.match(portal,/where\("assignedToUid","==",uid\)/);
 assert.match(portal,/const activeMine=assignments\.filter\(item=>activeOn\(item\)\)/);
 assert.match(portal,/My assigned roles/);
});

test("Ended assignments retain history and update the personnel-register projection",()=>{
 assert.match(portal,/status:"ENDED"/);
 assert.match(portal,/endedByUid:uid/);
 assert.match(portal,/assignedRoleEntries/);
 assert.match(rules,/request\.resource\.data\.get\("status",""\)=="ENDED"/);
});

test("Administrative Profiles displays current assignments from the personnel register",()=>{
 assert.match(profile,/assignedRoleEntries:Array\.isArray\(record\.assignedRoleEntries\)/);
 assert.match(profile,/Secretariat role assignments/);
 assert.match(profile,/assignedRoleEntries/);
});

test("Authorization reviewer eligibility is sourced from active role assignments",()=>{
 assert.match(authorizationPage,/personOptions\(ROLES\.reviewer\)/);
 assert.match(authorizationPage,/reviewerRoleAssignmentId/);
 assert.match(authorizationPage,/current Secretariat role assignment/);
 assert.match(authorizationService,/hasActiveAssignmentId\(reviewerProfile\.data\(\),input\.reviewerRoleAssignmentId,ROLES\.reviewer\)/);
 assert.match(authorizationService,/hasActiveAssignmentId\(reviewerData,r\.reviewerRoleAssignmentId,ROLES\.reviewer\)/);
 assert.match(eligibility,/getActiveRoleAssignmentEntries/);
});

test("Authorization rechecks exact reviewer and implementer assignments when they act",()=>{
 assert.match(authorizationService,/reviewerAllowed=/);
 assert.match(authorizationService,/r\.implementerRoleAssignmentId\?hasActiveAssignmentId/);
 assert.match(authorizationService,/approverDelegationId/);
});

test("Approver authority remains sourced from ED delegation, not Secretariat assignment",()=>{
 assert.match(authorizationService,/api\/authorization\/approver-options/);
 assert.match(authorizationService,/Self-approval is prohibited/i);
});

test("Role Descriptions reads current assigned roles and retains legacy profile fallback only for unmigrated records",()=>{
 assert.match(oldPage,/export \{ default \} from "\.\/RolesAssignmentPortal"/);
 const roleDescriptions=fs.readFileSync("src/pages/RoleJobDescriptionPortal.jsx","utf8");
 assert.match(roleDescriptions,/getActiveRoleAssignmentEntries/);
 assert.match(roleDescriptions,/assignmentRegisterPresent/);
});

test("The workflow stays intranet-only and has no email-dispatch dependency",()=>{
 assert.match(portal,/from"firebase\/firestore"/);
 assert.doesNotMatch(portal,/sendEmployeeRegistrationEmail|mailto:|sendEmail\(/);
});

test("Production and staging rules enforce the same release and assignment controls",()=>{
 for(const source of [rules,stagingRules]){
  assert.match(source,/match \/jobDescriptionReleases\/{roleId}/);
  assert.match(source,/match \/roleAssignments\/{assignmentId}/);
  assert.match(source,/assignmentRequiresBoardResolution/);
  assert.match(source,/roleAssignmentTargetActive\(request\.resource\.data\)/);
  assert.match(source,/allow delete:if false/);
  assert.match(source,/allow create,update,delete:if false/);
 }
});

test("Roles Assignment Portal is responsive and keyboard operable",()=>{
 assert.match(portalCss,/@media\(max-width:700px\)/);
 assert.match(portalCss,/grid-template-columns:minmax\(0,1fr\)/);
 assert.match(portalCss,/:focus-visible/);
 assert.match(portalCss,/overflow-wrap:anywhere/);
});
