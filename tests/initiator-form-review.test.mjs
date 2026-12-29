import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");

test("shared initiator review uses the historical IRPA letterhead crop, serif fields and a non-verifying draft QR",async()=>{
 const review=await read("src/authorization/InitiatorFormReview.jsx");
 assert.match(review,/\/assets\/letterhead\.svg/);
 assert.match(review,/aspectRatio:"794 \/ 185",overflow:"hidden"/);
 assert.match(review,/objectPosition:"top"/);
 assert.match(review,/Times New Roman/);
 assert.match(review,/fields\.map/);
 assert.match(review,/DRAFT REVIEW QR/);
 assert.match(review,/does not verify an issued document/);
 assert.match(review,/Edit form/);
 assert.match(review,/IrpaFormOutputActions/);
 assert.match(review,/Form document outputs/);
});

test("shared form output actions generate draft or final Excel, PDF and print copies",async()=>{
 const actions=await read("src/documents/IrpaFormOutputActions.jsx");
 const helper=await read("src/documents/irpaFormDocumentOutput.mjs");
 for(const label of ["Download draft Excel","Download draft PDF","Print draft","Download Excel","Download PDF","Print PDF"])
  assert.ok(actions.includes(label),"missing output action "+label);
 assert.match(actions,/buildIrpaFormWorkbook/);
 assert.match(actions,/buildIrpaFormPdf/);
 assert.match(helper,/export async function buildIrpaFormWorkbook/);
 assert.match(helper,/export async function buildIrpaFormPdf/);
 assert.match(helper,/export function printIrpaFormPdf/);
});

test("controlled document initiation reviews the full document before issue and keeps its final outputs",async()=>{
 const source=await read("src/documents/IrpaDocumentIssueWorkspace.jsx");
 assert.match(source,/setReviewOpen\(true\)/);
 assert.match(source,/InitiatorFormReview/);
 assert.match(source,/const confirmSubmit=async/);
 assert.match(source,/Review complete form/);
 assert.match(source,/issueIrpaDocument\(type,fields/);
 assert.match(source,/buildIrpaFormWorkbookForIssue/);
 assert.match(source,/renderLetterheadPdf/);
});

test("staff and organisational form submission preserve their existing workflow and provide saved copies",async()=>{
 const staff=await read("src/pages/EmployeePayments.jsx");
 const organisational=await read("src/pages/AuthorizationWorkflow.jsx");
 assert.match(staff,/InitiatorFormReview/);
 assert.match(staff,/api\("\/api\/staff-form-workflow\/requests","POST"/);
 assert.match(staff,/savedRequest\.id/);
 assert.match(staff,/IRPA-STAFF-REQUEST-/);
 assert.match(staff,/submittedOutput/);
 assert.match(staff,/IrpaFormOutputActions/);
 assert.match(organisational,/InitiatorFormReview/);
 assert.match(organisational,/createAuthorizationWorkflow\(/);
 assert.match(organisational,/IRPA-AUTH-REQUEST-/);
 assert.match(organisational,/submittedOutput/);
 assert.match(organisational,/IrpaFormOutputActions/);
});

test("generic governance and cross-portal research forms provide saved output copies after their existing create actions",async()=>{
 const workspace=await read("src/pages/GovernanceWorkspaces.jsx");
 const research=await read("src/authorization/ResearchInformationRequestPanel.jsx");
 assert.match(workspace,/InitiatorFormReview/);
 assert.match(workspace,/createRecord\(cfg\.collection,payload\)/);
 assert.match(workspace,/IRPA-GOVERNANCE-RECORD-/);
 assert.match(workspace,/submittedOutput/);
 assert.match(workspace,/IrpaFormOutputActions/);
 assert.match(research,/InitiatorFormReview/);
 assert.match(research,/createRecord\(COLLECTIONS\.researchInformationRequests/);
 assert.match(research,/IRPA-RESEARCH-REQUEST-/);
 assert.match(research,/submittedOutput/);
 assert.match(research,/IrpaFormOutputActions/);
});


test("general Requests and Authorisations submissions use the same review and saved document outputs",async()=>{
 const general=await read("src/authorization/GeneralRequestsWorkspace.jsx");
 assert.match(general,/InitiatorFormReview/);
 assert.match(general,/const reviewFields =/);
 assert.match(general,/const confirmSubmit = async/);
 assert.match(general,/api\("requests", "POST"/);
 assert.match(general,/IRPA-REQUEST-/);
 assert.match(general,/submittedOutput/);
 assert.match(general,/IrpaFormOutputActions/);
});

test("form template review and authorised blank-template preview use the full-width historical header crop",async()=>{
 const source=await read("src/authorization/FormTemplateAuthorisationPanel.jsx");
 assert.match(source,/\.letterhead-viewport\{aspect-ratio:794\/185;overflow:hidden/);
 assert.match(source,/aspectRatio:"794 \/ 185"/);
 assert.match(source,/class="field-list"/);
 assert.match(source,/class="field"/);
 assert.match(source,/blank-value/);
 assert.match(source,/"Times New Roman",serif/);
 assert.match(source,/class="field-meta"/);
 assert.match(source,/"Times New Roman",serif/);
});
