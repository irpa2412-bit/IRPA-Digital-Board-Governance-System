import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const invitationPage = readFileSync(new URL("../src/pages/Invitations.jsx", import.meta.url), "utf8");
const invitationRemoval = readFileSync(new URL("../drive-gateway/src/invitationRemoval.mjs", import.meta.url), "utf8");

test("Invitation Register reads only its own onboarding records and institutional registers", () => {
  assert.doesNotMatch(invitationPage, /COLLECTIONS\\.meetings/);
  assert.doesNotMatch(invitationPage, /meetingParticipantQueue|MEETING PARTICIPANT HAND-OFF|Manual Participant Emails Received/);
  assert.match(invitationPage, /getRecords\\(COLLECTIONS\\.invitations\\)/);
  assert.match(invitationPage, /getRecords\\(COLLECTIONS\\.employees\\)/);
  assert.match(invitationPage, /getRecords\\(COLLECTIONS\\.members\\)/);
  assert.match(invitationPage, /getRecords\\(COLLECTIONS\\.auditorProfiles\\)/);
});

test("Invitation Register excludes legacy meeting-scoped records from onboarding actions", () => {
  assert.match(invitationPage, /invitationRegisterRecords=useMemo/);
  assert.match(invitationPage, /!String\\(invitation\\.meetingId\\|\\|\"\"\\)\\.trim\\(\\)/);
  assert.match(invitationPage, /includes\\(\"meeting participant\"\\)/);
  assert.match(invitationPage, /invitationRegisterRecords\\.map\\(i=>/);
});

test("legacy meeting-linked invitation records remain protected from independent deletion", () => {
  assert.match(invitationRemoval, /record\\.meetingId/);
  assert.match(invitationRemoval, /meeting participant/);
  assert.match(invitationRemoval, /attendance\\/quorum counts are revoked together/);
  assert.match(invitationRemoval, /}, 409\\)/);
});
