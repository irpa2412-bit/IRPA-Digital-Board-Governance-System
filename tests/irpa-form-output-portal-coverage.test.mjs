import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("grant opportunity and concept-note forms offer the shared IRPA draft outputs", async () => {
  const grant = await read("src/pages/GrantIntelligencePortal.jsx");
  assert.match(grant, /import IrpaFormOutputActions from "\.\.\/documents\/IrpaFormOutputActions\.jsx"/);
  assert.match(grant, /title="Funding Opportunity Registration"/);
  assert.match(grant, /title="IRPA Grant Concept Note"/);
  assert.match(grant, /title="Grant Assistant Draft"/);
  assert.match(grant, /status="DRAFT — NOT SUBMITTED"/);
  assert.match(grant, /Official call URL/);
  assert.match(grant, /Official eligibility and donor requirements/);
  assert.match(grant, /Concept note draft/);
});

test("research study, dataset, knowledge and output registration forms offer the shared IRPA draft outputs", async () => {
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

test("applicant, governance, auditor, and communications records expose the same draft output actions", async () => {
  const [induction, resolutions, auditors, social, voting, meetings] = await Promise.all([
    read("src/pages/InductionOrientation.jsx"),
    read("src/pages/Resolutions.jsx"),
    read("src/pages/AuditorsSpecialInvitees.jsx"),
    read("src/pages/SocialMediaAccounts.jsx"),
    read("src/pages/Voting.jsx"),
    read("src/pages/Meetings.jsx")
  ]);
  for (const [name, source] of [
    ["induction application", induction],
    ["meeting resolution", resolutions],
    ["auditor / special invitee registration", auditors],
    ["social-media account registration", social],
    ["voting issue", voting],
    ["meeting registration", meetings]
  ]) assert.match(source, /IrpaFormOutputActions/, name + " standard output");
  assert.match(induction, /Applicant full name/);
  assert.match(induction, /SUBMITTED — AWAITING ADMINISTRATOR LINK/);
  assert.match(resolutions, /IRPA Meeting Resolution/);
  assert.match(auditors, /Auditor \/ Special Invitee Registration/);
  assert.match(social, /IRPA Social-Media Account Registration/);
  assert.match(voting, /IRPA Meeting Voting Issue/);
  assert.match(voting, /DRAFT — NOT OPENED/);
  assert.doesNotMatch(voting, /castAnonymousVote\(\{votingIssueId:[^}]*fields/);
  assert.doesNotMatch(social, /metaStatus\.accessToken|accessToken/);
  assert.match(meetings, /IRPA Meeting Registration/);
  const meetingOutput = meetings.slice(meetings.indexOf("<IrpaFormOutputActions"), meetings.indexOf("/>", meetings.indexOf("<IrpaFormOutputActions")));
  assert.doesNotMatch(meetingOutput, /platformAccessUrl|platformMeetingId|platformPasscode|participantUids|participantEmails|selectedBoardMemberIds/);
});

test("research instrument builder exports its definition schema, not submitted field responses", async () => {
  const instrument = await read("src/components/ResearchDataCollectionStudio.jsx");
  assert.match(instrument, /IRPA Research Data Collection Instrument/);
  assert.match(instrument, /Structured collection fields/);
  assert.match(instrument, /instrument\.fields\.map/);
  const instrumentBuilder = instrument.slice(instrument.indexOf('{mode==="instruments"'), instrument.indexOf('{mode==="collect"'));
  assert.doesNotMatch(instrumentBuilder, /values:\s*responses/);
});

test("restricted payment-sheet and raw field-observation pathways are not converted into unrestricted workbook exports", async () => {
  const paymentSheet = await read("src/pages/PaymentSheetRequesterPage.jsx");
  const fieldStudio = await read("src/components/ResearchDataCollectionStudio.jsx");
  assert.doesNotMatch(paymentSheet, /IrpaFormOutputActions/);
  const fieldCollectionFlow = fieldStudio.slice(fieldStudio.indexOf('{mode==="collect"'));
  assert.doesNotMatch(fieldCollectionFlow, /IrpaFormOutputActions/);
  assert.match(fieldStudio.slice(0, fieldStudio.indexOf('{mode==="collect"')), /IRPA Research Data Collection Instrument/);
});
