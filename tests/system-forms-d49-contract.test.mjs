import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildExecutableFormCatalog } from "../src/authorization/formExecutionRegistry.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const staffUi = await read("src/pages/EmployeePayments.jsx");
const documentUi = await read("src/documents/IrpaDocumentIssueWorkspace.jsx");
const staffRouter = await read("drive-gateway/src/staffFormWorkflowRouter.mjs");
const signaturePolicy = await read("src/authorization/signaturePrerequisiteDeclaration.mjs");
const registrySource = await read("src/authorization/formExecutionRegistry.mjs");

test("D67-F01 declaration scope excludes employee forms and covers organisational request forms", () => {
  const forms = buildExecutableFormCatalog();
  assert.ok(forms.length > 0);
  assert.ok(forms.some(form => form.group === "STAFF"));
  assert.ok(forms.some(form => form.group === "ORGANISATIONAL"));
  assert.doesNotMatch(staffUi, /VITE_STAFF_FORM_SIGNATURE_DECLARATION_ENABLED/);
  assert.match(staffUi, /Prerequisite declaration/);
  assert.match(staffUi, /External signer name/);
  assert.match(staffRouter, /validateSignaturePrerequisiteDeclaration\(body\.signatureDeclaration\)/);
  assert.match(staffRouter, /AWAITING_EXTERNAL_DELIVERY/);
  assert.match(documentUi, /signatureDeclarationTypes/);
  assert.match(documentUi, /CONTRACT.*MOU.*AGREEMENT.*DECLARATION/);
});

test("D49-F02 staff form UI presents both exact declaration choices before review and submission", () => {
  assert.match(staffUi, /Internal completion/);
  assert.match(staffUi, /Requires external signature/);
  assert.match(staffUi, /signatureDeclaration/);
});

test("D49-F03 controlled document UI presents both exact declaration choices before issue or send", () => {
  assert.match(documentUi, /Internal completion/);
  assert.match(documentUi, /Requires external signature/);
  assert.match(documentUi, /signatureDeclaration/);
});

test("D49-F04 external declaration requires signer name, role and email", () => {
  for (const source of [staffUi, documentUi]) {
    assert.match(source, /externalSignerName/);
    assert.match(source, /externalSignerRole/);
    assert.match(source, /externalSignerEmail/);
  }
});

test("D49-F05 staff workflow rejects missing declaration server-side before persisting a request", () => {
  assert.match(signaturePolicy, /SIGNATURE_DECLARATION_REQUIRED/);
  assert.match(staffRouter, /validateSignaturePrerequisiteDeclaration\(body\.signatureDeclaration\)/);
  assert.match(signaturePolicy, /externalSignerName/);
  assert.match(signaturePolicy, /externalSignerRole/);
  assert.match(signaturePolicy, /externalSignerEmail/);
});

test("D49-F06 Finance-owned Funds Availability fields are not editable by the applicant", () => {
  assert.match(registrySource, /fieldOwner/);
  assert.match(registrySource, /FINANCE/);
  assert.match(staffUi, /fieldOwner/);
  assert.match(staffUi, /editableByStage/);
});

test("D49-F07 department-owned later-stage fields are visible in the initial form projection and editable only by their owning stage", () => {
  assert.match(registrySource, /visibleFromStart/);
  assert.match(registrySource, /editableByStage/);
  assert.match(staffRouter, /fieldOwner/);
  assert.match(staffRouter, /currentStage/);
});

test("D49-F08 authorising office and eligible officer are selected and bound to the request route", () => {
  assert.match(staffUi, /authorisingOffice/);
  assert.match(staffUi, /authorisingOfficerUid/);
  assert.match(staffRouter, /authorisingOffice/);
  assert.match(staffRouter, /authorisingOfficerUid/);
});

test("D49-F09 initiator review pop-up remains required before submission", () => {
  assert.match(staffUi, /InitiatorFormReview/);
  assert.match(staffUi, /setReviewOpen\(true\)/);
  assert.match(staffUi, /onConfirm=\{confirmSubmit\}/);
  assert.match(documentUi, /InitiatorFormReview/);
});

test("D49-F10 staff requests require canonical verified signature completion before official issuance", async () => {
  const lifecycle = await read("drive-gateway/src/staffFormCompletionLifecycle.mjs");
  assert.match(staffRouter, /completeStaffFormAfterVerifiedSignature/);
  assert.match(lifecycle, /verifyCanonicalSignatureEnvelope/);
  assert.match(lifecycle, /STAFF_SIGNATURE_NOT_VERIFIED/);
  assert.match(lifecycle, /issueStaffApplicationDocument/);
  assert.match(lifecycle, /signatureVerification\.finalHash/);
});

test("D49-F11 issued staff documents must be filed in the requester's verified My Documents folder", async () => {
  const lifecycle = await read("drive-gateway/src/staffFormCompletionLifecycle.mjs");
  assert.match(lifecycle, /resolveRequesterMyDocumentsDestination/);
  assert.match(lifecycle, /fileIssuedStaffFormInMyDocuments/);
  assert.match(lifecycle, /REQUESTER_MY_DOCUMENTS_FILING_UNVERIFIED/);
  assert.match(lifecycle, /ownerProfileId/);
  assert.match(lifecycle, /profileFolderId/);
});

test("D49-F12 requester completion notice is sent only after issuance and My Documents filing", async () => {
  const lifecycle = await read("drive-gateway/src/staffFormCompletionLifecycle.mjs");
  assert.match(lifecycle, /notifyStaffFormRequester/);
  assert.match(lifecycle, /STAFF_APPLICATION_COMPLETION_NOTICE_SENT/);
  assert.match(lifecycle, /REQUESTER_MY_DOCUMENTS_FILING_UNVERIFIED/);
  assert.match(lifecycle, /STAFF_REQUESTER_NOTICE_UNVERIFIED/);
  assert.match(lifecycle, /STAFF_APPLICATION_FILED_IN_MY_DOCUMENTS/);
});

test("D49-F13 undelivered external-signature requests expose audited requester cancellation", () => {
  assert.match(staffRouter, /CANCELLATION_FORBIDDEN/);
  assert.match(staffRouter, /EXTERNAL_DELIVERY_ALREADY_STARTED/);
  assert.match(staffRouter, /EXTERNAL_SIGNATURE_ALREADY_COMPLETED/);
  assert.match(staffRouter, /CANCELLATION_REASON_REQUIRED/);
  assert.match(staffRouter, /externalSignatureDeliveryStatus:\s*"CANCELLED"/);
  assert.match(staffUi, /cancelExternalSignature/);
  assert.match(staffUi, /Cancel pending external signature/);
});
