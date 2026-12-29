import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Authorization & Approvals mounts the general requests workspace as its own pane", async () => {
  const portal = await read("src/pages/AuthorizationApprovals.jsx");
  assert.match(portal, /GeneralRequestsWorkspace/);
  assert.match(portal, /general-requests-authorisations/);
});

test("request workspace exposes requester list, assigned inbox, history and decisions", async () => {
  const source = await read("src/authorization/GeneralRequestsWorkspace.jsx");
  for (const endpoint of ["requests/mine", "requests/assigned", "authorisers?tier=", "/timeline", "/assign"]) {
    assert.ok(source.includes(endpoint), "missing request workflow endpoint " + endpoint);
  }
  assert.ok(source.includes("documentType") && source.includes("documentFields"), "document output fields must be captured before authorisation");
  assert.match(source, /&category=.+encodeURIComponent\(category\)/, "authoriser lookup must use the selected request category");
  assert.match(source, /documentGovernanceTier\(documentType\)/, "document authorisation tier must come from the registered document type");
  assert.match(source, /readOnly value=\{"Tier " \+ tier/, "users must not override the server-owned tier");
  assert.match(source, /\{Number\(tier\) !== 3 && <label>Authorising officer/, "ED-originated Tier 1/2 requests must expose the eligible-officer selector");
  assert.match(source, /authorisingOfficerUid: authoriserUid/, "the ED's explicit officer selection must be sent to the Gateway");
  assert.match(source, /setAuthoriserUid\(current => rows\.some\(row => row\.uid === current\) \? current : \"\"\)/, "the workspace must not auto-select an officer");
  assert.ok(source.includes("Issue authorised document"), "approved document request must link to the existing issuance workflow");
  assert.match(source, /decide\(task,"approve"\)/);
  assert.match(source, /decide\(task,"reject"\)/);
  for (const label of ["Submit a request", "Assigned authorisation inbox", "My requests", "Request history"]) {
    assert.ok(source.includes(label), "missing request workspace section " + label);
  }
});

test("controlled document uploader is located inside the request forms workspace", async () => {
  const workspace = await read("src/authorization/GeneralRequestsWorkspace.jsx");
  const portal = await read("src/pages/AuthorizationApprovals.jsx");
  assert.match(workspace, /ControlledDocumentUpload/);
  assert.match(workspace, /Authorization Request Supporting Document/);
  assert.match(workspace, /supportingDocument: \{ documentId: supportingDocument\.id, reference: supportingDocument\.reference \}/);
  assert.match(workspace, /onSupportingDocumentUploaded\?\.\(document\)/);
  assert.match(portal, /GeneralRequestsWorkspace onSupportingDocumentUploaded=\{setDoc\}/);
  assert.match(portal, /AuthorizationWorkflow supportingDocument=\{doc\}/);
  assert.doesNotMatch(portal, /Authorization supporting documents/);
  assert.doesNotMatch(portal, /ControlledDocumentUpload/);
});
