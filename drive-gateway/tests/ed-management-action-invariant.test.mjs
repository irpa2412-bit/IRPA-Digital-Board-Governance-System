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
test("Approval portal remounts the same Finance and Procurement origin components in approvals-only mode",async()=>{
 const [portal,finance,procurement]=await Promise.all([
  source("src/pages/AuthorizationApprovals.jsx"),
  source("src/pages/FinancePortfolio.jsx"),
  source("src/pages/ProcurementPortal.jsx")
 ]);
 assert.match(portal,/import FinancePortfolio from["']\.\/FinancePortfolio["']/);
 assert.match(portal,/FinancePortfolio[^>]+view="approvals"/);
 assert.match(portal,/import ProcurementPortal from["']\.\/ProcurementPortal["']/);
 assert.match(portal,/ProcurementPortal[^>]+view="approvals"/);
 assert.match(finance,/view==="approvals"/);
 assert.match(finance,/decideFinanceTask/);
 assert.match(procurement,/view==="approvals"/);
 assert.match(procurement,/procurementApproverRole\(role\)/);
 assert.match(procurement,/authorizeProcurementRequest/);
 assert.match(procurement,/reviewProcurementRequest/);
});
