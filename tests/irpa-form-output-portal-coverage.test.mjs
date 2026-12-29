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

test("applicant, governance, auditor and meeting records expose standard draft outputs", async () => {
  const [induction, resolutions, auditors, voting, meetings] = await Promise.all([
    read("src/pages/InductionOrientation.jsx"),
    read("src/pages/Resolutions.jsx"),
    read("src/pages/AuditorsSpecialInvitees.jsx"),
    read("src/pages/Voting.jsx"),
    read("src/pages/Meetings.jsx")
  ]);
  for (const [name, source] of [
    ["induction application", induction],
    ["meeting resolution", resolutions],
    ["auditor / special invitee registration", auditors],
    ["voting issue", voting],
    ["meeting registration", meetings]
  ]) assert.match(source, /IrpaFormOutputActions/, name + " standard output");
  assert.match(induction, /Applicant full name/);
  assert.match(induction, /SUBMITTED — AWAITING ADMINISTRATOR LINK/);
  assert.match(resolutions, /IRPA Meeting Resolution/);
  assert.match(auditors, /Auditor \/ Special Invitee Registration/);
  assert.match(voting, /IRPA Meeting Voting Issue/);
  assert.match(voting, /DRAFT — NOT OPENED/);
  assert.match(meetings, /IRPA Meeting Registration/);
  const meetingOutput = meetings.slice(meetings.indexOf("<IrpaFormOutputActions"), meetings.indexOf("/>", meetings.indexOf("<IrpaFormOutputActions")));
  assert.doesNotMatch(meetingOutput, /platformAccessUrl|platformMeetingId|platformPasscode|participantUids|participantEmails|selectedBoardMemberIds/);
});

test("confidential payment sheets and raw field observations remain excluded from unrestricted workbook exports", async () => {
  const paymentSheet = await read("src/pages/PaymentSheetRequesterPage.jsx");
  const fieldStudio = await read("src/components/ResearchDataCollectionStudio.jsx");
  assert.doesNotMatch(paymentSheet, /IrpaFormOutputActions/);
  assert.doesNotMatch(fieldStudio, /IrpaFormOutputActions/);
});
