import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=async path=>readFile(new URL("../../"+path,import.meta.url),"utf8");
test("Approval portal mounts the same Finance and Procurement origin components in approvals-only mode",async()=>{
 const [app,portal,finance,procurement]=await Promise.all([
  source("src/App.jsx"),
  source("src/pages/AuthorizationApprovals.jsx"),
  source("src/pages/FinancePortfolio.jsx"),
  source("src/pages/ProcurementPortal.jsx")
 ]);
 assert.match(app,/initiatorOnly=\{documentsInitiatorPortalAccess&&!sessionAdministrator&&!RESEARCH_AUTHORITY_ROLES\.includes\(selectedAuthority\)\}/);
 assert.match(app,/initiatorOnly=\{financeInitiatorPortalAccess&&!sessionAdministrator&&!isFinancePortalMember\(authorityProfile,authorityEmployee\)&&!\["Executive Director","Director Internal Oversight","Internal Oversight Director"\]\.includes\(selectedAuthority\)\}/);
 assert.match(app,/initiatorOnly=\{initiatorPortals\.includes\("PROCUREMENT"\)&&!sessionAdministrator&&!isProcurementPortalMember\(authorityProfile,authorityEmployee\)\}/);
 assert.match(portal,/import FinancePortfolio from["']\.\/FinancePortfolio["']/);
 assert.match(portal,/FinancePortfolio[^>]+view="approvals"/);
 assert.match(portal,/import ProcurementPortal from["']\.\/ProcurementPortal["']/);
 assert.match(portal,/ProcurementPortal[^>]+view="approvals"/);
 assert.match(finance,/view==="approvals"/);
 assert.match(finance,/decideFinanceTask/);
 assert.ok(finance.indexOf('if(view==="approvals"){const tasks=trialMode?[]:await getFinanceApprovalTasks()') < finance.indexOf("for(const r of REGISTERS)"), "approvals-only view must load assigned tasks before any Finance register reads");
 assert.match(procurement,/view==="approvals"/);
 assert.match(procurement,/procurementApproverRole\(role\)/);
 assert.match(procurement,/authorizeProcurementRequest/);
 assert.match(procurement,/reviewProcurementRequest/);
});
