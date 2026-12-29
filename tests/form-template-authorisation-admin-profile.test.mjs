import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("form-template use approval is located in Administrative Profiles, not the generic approvals queue",()=>{
 const admin=source("src/pages/AdministrativeProfiles.jsx");
 const approvals=source("src/pages/AuthorizationApprovals.jsx");
 assert.match(admin,/FormTemplateAuthorisationPanel/);
 assert.match(admin,/<FormTemplateAuthorisationPanel\/>/);
 assert.doesNotMatch(approvals,/FormTemplateAuthorisationPanel/);
 assert.doesNotMatch(approvals,/form-template-authorisation/);
});

test("Administrative Profile provides non-authorising copies for every registered template",()=>{
 const panel=source("src/authorization/FormTemplateAuthorisationPanel.jsx");
 assert.match(panel,/downloadReviewCopies/);
 assert.match(panel,/Download all review copies/);
 assert.match(panel,/NOT AUTHORISED FOR USE/);
 assert.match(panel,/templateFingerprint/);
 assert.match(panel,/forms\.length/);
 assert.match(panel,/Downloading, viewing, or forwarding this pack does not approve/);
});

test("form-template copies still use the dedicated Gateway authority route",()=>{
 const panel=source("src/authorization/FormTemplateAuthorisationPanel.jsx");
 const router=source("drive-gateway/src/formTemplateAuthorisationRoutes.mjs");
 assert.match(panel,/\/api\/admin-profile\/form-template-authorisations/);
 assert.match(router,/FORM_TEMPLATE_APPROVAL_SCOPE/);
 assert.match(router,/FORM_TEMPLATE_AUTHORITY_REQUIRED/);
 assert.match(router,/Board Secretary authority does not qualify/);
 assert.match(router,/reviewConfirmed!==true/);
});
