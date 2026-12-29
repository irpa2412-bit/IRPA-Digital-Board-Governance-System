import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("research study, dataset, knowledge and output registration forms offer shared IRPA draft outputs", async () => {
  const research = await read("src/pages/ResearchStatisticsKnowledgePortal.jsx");
  assert.match(research, /import IrpaFormOutputActions from"\.\.\/documents\/IrpaFormOutputActions\.jsx"/);
  for (const title of [
    "Research Study Registration",
    "Research Dataset Registration",
    "Knowledge Repository Entry",
    "Research Output Registration"
  ]) assert.ok(research.includes('title="' + title + '"'), "missing standard output for " + title);
  assert.equal((research.match(/<IrpaFormOutputActions\b/g) || []).length, 4);
  assert.match(research, /DRAFT — NOT REGISTERED/);
});

test("applicant and external auditor / special invitee forms expose standard draft outputs", async () => {
  const [induction, auditors] = await Promise.all([
    read("src/pages/InductionOrientation.jsx"),
    read("src/pages/AuditorsSpecialInvitees.jsx")
  ]);
  for (const [name, source] of [
    ["induction application", induction],
    ["auditor / special invitee registration", auditors]
  ]) assert.match(source, /IrpaFormOutputActions/, name + " standard output");
  assert.match(induction, /Applicant full name/);
  assert.match(induction, /SUBMITTED — AWAITING ADMINISTRATOR LINK/);
  assert.match(auditors, /Auditor \/ Special Invitee Registration/);
});

test("confidential payment sheets and credential-recovery / invitation flows remain excluded from unrestricted exports", async () => {
  const [paymentSheet, paymentAuthorisationInbox, confidentialPalette, credentialInterview, invitations, activation] = await Promise.all([
    read("src/pages/PaymentSheetRequesterPage.jsx"),
    read("src/pages/PaymentSheetAuthorisationInbox.jsx"),
    read("src/pages/ConfidentialPaymentSheetPalette.jsx"),
    read("src/pages/CredentialInterview.jsx"),
    read("src/pages/Invitations.jsx"),
    read("src/pages/InvitationActivation.jsx")
  ]);
  for (const source of [paymentSheet, paymentAuthorisationInbox, confidentialPalette, credentialInterview, invitations, activation]) {
    assert.doesNotMatch(source, /IrpaFormOutputActions/);
  }
});

test("raw research field submissions and authentication / administrator security pathways are not unrestricted form exports", async () => {
  const [researchStudio, authShell, credentialInterview, invitations, activation] = await Promise.all([
    read("src/components/ResearchDataCollectionStudio.jsx"),
    read("src/App.jsx"),
    read("src/pages/CredentialInterview.jsx"),
    read("src/pages/Invitations.jsx"),
    read("src/pages/InvitationActivation.jsx")
  ]);
  assert.doesNotMatch(researchStudio, /IrpaFormOutputActions/);
  assert.match(researchStudio, /COLLECTIONS\.researchSubmissions/);
  assert.match(researchStudio, /values:responses/);
  assert.doesNotMatch(authShell, /IrpaFormOutputActions/);
  assert.match(authShell, /type="password"/);
  for (const source of [credentialInterview, invitations, activation]) {
    assert.doesNotMatch(source, /IrpaFormOutputActions/);
  }
});
