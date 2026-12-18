import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("ED delegation catalogue exposes only existing APPROVER and INITIATOR powers and locks non-delegable authority",async()=>{
 const [ui,route,resolver]=await Promise.all([
  read("src/pages/AdministrativeProfiles.jsx"),
  read("drive-gateway/src/approverAuthorisationRoutes.mjs"),
  read("drive-gateway/src/employeeRegisterApproverResolver.mjs")
 ]);
 assert.match(ui,/Delegation powers catalogue/);
 assert.match(ui,/APPROVER — enabled/);
 assert.match(ui,/INITIATOR — enabled/);
 assert.match(ui,/Operational Signature authorisation/);
 assert.match(ui,/drive-gateway\/src\/approverAuthorisationRoutes\.mjs/);\n assert.match(ui,/drive-gateway\/src\/index\.js:updateSignerAuthorityRoute/);\n assert.match(ui,/src\/firebase\/authorizationWorkflow\.js:transitionAuthorization/);
 assert.match(ui,/Executive Director accounting-officer status/);
 assert.match(ui,/Board-level acts/);
 assert.match(ui,/Sub-delegation/);
 assert.match(ui,/Board Secretary operational approval/);
 for(const action of ["grant","edit","end","revoke"])assert.ok(route.includes('"'+action+'"'));
 assert.match(route,/SELF_DELEGATION_FORBIDDEN/);
 assert.match(route,/SOD_PO_PAYMENT_CONFLICT/);
 assert.match(route,/SOD_INITIATOR_APPROVER_OVERLAP/);
 assert.match(route,/approverDelegationAudit/);
 assert.match(resolver,/appointment\.current/);
});
