import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root=process.cwd();
const app=fs.readFileSync(path.join(root,"src","App.jsx"),"utf8");
const rules=fs.readFileSync(path.join(root,"firestore.rules"),"utf8");

 fix/ed-systemwide-authorization-routing-and-checks
test("administrator identity is resolved from verified profile and selected administrator authority",()=>{
  assert.match(app,/const administratorIdentityAvailable=Boolean\(admin\|\|profile\?\.authorizationType==="administrator"\)/);
  assert.match(app,/const sessionAdministrator=administratorIdentityAvailable&&\(authorityCategories\.length<2\|\|storedAuthority==="Administrator"\)/);

test("administrator and authority-specific portal access remain distinct and server enforced",()=>{
  assert.match(app,/const administratorIdentityAvailable=Boolean\(admin\|\|profile\?\.authorizationType==="administrator"\);const sessionAdministrator=administratorIdentityAvailable&&\(authorityCategories\.length<2\|\|storedAuthority==="Administrator"\);/);
 main
  assert.match(app,/const itPortalAccess=sessionAdministrator\|\|IT_ROLES\.includes\(selectedAuthority\)\|\|supervisionViewTarget==="IT Operations";/);
  assert.match(app,/supervisoryView=\{supervisionViewTarget==="IT Operations"\}/);
  assert.match(app,/inert=\{supervisionViewTarget\?"":undefined\}/);
  assert.match(app,/active==="IT Operations"&&itPortalAccess&&<ITOperationsPortal/);
  assert.match(app,/active==="Finance Portfolio"&&\(financePortalAccess\?<FinancePortfolio/);
  assert.match(app,/active==="Procurement"&&\(procurementPortalAccess\?<ProcurementPortal/);
});

 fix/ed-systemwide-authorization-routing-and-checks
test("Firestore administrator and research-authority boundaries remain distinct and server enforced",()=>{
  assert.match(rules,/function admin\(\)\{return primaryAdmin\(\)\|\|\(adminProfileExists\(\)&&/);
  assert.match(rules,/function researchAuthority\(\)\{return signedIn\(\)&&researchAuthorityRecordActive\(request\.auth\.uid\);\}/);
  assert.match(rules,/function researchToolAllowed\(tool,studyId,uid\)\{return researchAuthority\(\)&&/);
  assert.match(rules,/function researchPortalReviewer\(portal\)\{[\s\S]*portal=="Finance Portfolio" && anyInstitutionalRole\(\["Executive Director"/);

test("Firestore Administrator authority remains distinct from separately appointed Research Authority",()=>{
  assert.match(rules,/function admin\(\)\{return primaryAdmin\(\)\|\|\(adminProfileExists\(\)&&get\(\/databases\/\$\(database\)\/documents\/adminProfiles\/\$\(request\.auth\.uid\)\)\.data\.active==true\);\}/);
  assert.match(rules,/function researchAuthority\(\)\{return signedIn\(\)&&researchAuthorityRecordActive\(request\.auth\.uid\);\}/);
  assert.match(rules,/function researchToolAllowed\(tool,studyId,uid\)\{return researchAuthority\(\)&&/);
  assert.match(rules,/function researchPortalReviewer\(portal\)\{\s*return\s*\(portal=="Finance Portfolio" && anyInstitutionalRole\(\["Executive Director"/);
  assert.doesNotMatch(rules,/function researchAuthority\(\)\{return admin\(\)\|\|/);
  assert.doesNotMatch(rules,/function researchToolAllowed\(tool,studyId,uid\)\{return admin\(\)\|\|/);
 main
});
