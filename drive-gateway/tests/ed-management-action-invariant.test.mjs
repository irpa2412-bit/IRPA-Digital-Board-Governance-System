import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=async path=>readFile(new URL("../../"+path,import.meta.url),"utf8");
test("ED management precedence is enforced in every server and client decision guard",async()=>{
 const [documentRouter,documentDomain,finance,workflow,resolver]=await Promise.all([
  source("drive-gateway/src/documentGovernanceRouter.mjs"),
  source("drive-gateway/src/documentGovernance.mjs"),
  source("drive-gateway/src/financialApprovalRoutes.mjs"),
  source("src/pages/AuthorizationWorkflow.jsx"),
  source("drive-gateway/src/employeeRegisterApproverResolver.mjs")
 ]);
 assert.match(documentRouter,/!edRole\(actor\.authorityRole\)&&record\.assigneeUid!==actor\.uid/);
 assert.match(documentDomain,/!executiveDirector&&uid\(actor\.uid\)!==uid\(record\.assigneeUid\)/);
 assert.match(documentDomain,/if\(uid\(actor\.uid\)===uid\(record\.requesterUid\)\)/);
 assert.match(finance,/clean\(eligible\.authorityRole\).*executivedirector/);
 assert.match(finance,/!isExecutiveDirector&&record\.assignedApproverUid&&record\.assignedApproverUid!==uid/);
 assert.match(workflow,/isExecutiveDirector/);
 assert.match(workflow,/r\.requestedByUid!==p\?\.uid/);
 assert.match(resolver,/isExecutiveDirector/);
 assert.match(resolver,/conflict && !\(isExecutiveDirector && conflict !== "SELF_APPROVAL"\)/);
 assert.match(documentRouter,/boardReadOnly/);
});
