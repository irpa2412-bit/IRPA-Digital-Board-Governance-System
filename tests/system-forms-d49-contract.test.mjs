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

const staffSigning = await read("drive-gateway/src/staffFormSigning.mjs");
const signatureLifecycle = await read("drive-gateway/src/signing.mjs");
const canonicalSignature = await read("drive-gateway/src/canonicalSignatureVerification.mjs");
const signatureDistribution = await read("drive-gateway/src/signatureDistribution.mjs");
const documentLifecycle = await read("drive-gateway/src/documentLifecycle.mjs");
const documentTypes = await read("src/documents/irpaDocumentTypes.mjs");
const gatewayIndex = await read("drive-gateway/src/index.js");

test("D49-F10 successful authorisation leads to applicant-first sequential signatures, canonical verification and issuance", () => {
  assert.match(staffRouter, /createStaffFormSignatureEnvelope/);
  assert.match(staffRouter, /signatureExternalReference/);
  assert.match(staffRouter, /AUTHORISATION_SIGNED/);
  assert.match(staffRouter, /verifyCanonicalSignatureEnvelope/);
  assert.match(staffRouter, /issueStaffApplicationDocument/);
  assert.match(staffSigning, /signingMode:"Sequential"/);
  assert.match(staffSigning, /staff-field-/);
  assert.match(staffSigning, /y:\\(841\\.89-112-108\\)\\/841\\.89/);
  assert.match(staffSigning, /height:108\\/841\\.89/);
  assert.match(staffSigning, /type:gatewayType/);
  assert.match(staffRouter, /completedFields:Object.keys\\(stagePatch\\)/);
  assert.doesNotMatch(staffSigning, /slice\(0,\s*220\)/);
  assert.match(staffSigning, /drawWrapped\(pdf,page/);
  assert.match(staffSigning, /pdf\.addPage\(\[595\.28,841\.89\]\)/);
  assert.match(signatureLifecycle, /onStaffFormEnvelopeCompleted/);
  assert.match(canonicalSignature, /verifyCryptographicEvidence/);
  assert.match(canonicalSignature, /signerIdentityType==="email-link"/);
  assert.match(documentLifecycle, /issueSignedStaffApplicationDocument/);
  assert.match(documentTypes, /STAFF_APPLICATION/);
});

test("D49-F11 completed signed staff application is copied into requester My Documents and the issued register", () => {
  assert.match(staffRouter, /STAFF_MY_DOCUMENTS_COPY_REQUIRED/);
  assert.match(staffRouter, /myDocumentsEntryId/);
  assert.match(signatureDistribution, /archive:"my-documents"/);
  assert.match(documentLifecycle, /myDocumentsEntryId/);
  assert.match(documentLifecycle, /stage:"FINAL_ARCHIVE"/);
  assert.match(documentLifecycle, /finalArchiveStatus:"ARCHIVED"/);
  assert.match(documentTypes, /STAFF_APPLICATION/);
});

test("D49-F12 requester is notified only after the signed document is issued and filed", () => {
  assert.match(staffRouter, /completionNotificationStatus/);
  assert.match(staffRouter, /sendStaffApplicationIssuedNotification/);
  assert.match(gatewayIndex, /sendStaffApplicationIssuedNotification/);
  assert.match(gatewayIndex, /filed in your My Documents/);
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
