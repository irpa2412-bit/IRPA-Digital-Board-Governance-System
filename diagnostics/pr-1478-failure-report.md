# PR #1478 consolidated diagnostic report

- Branch: `chore/retire-staging-assertions-20261221`
- Commit: 15ce4d7a9ac62e4dd97c8459453cd411879f8235
- Diagnostic version: 9
- Generated: 2026-12-21T13:57:06.099Z
- Suites attempted: 55
- Suites passed: 53
- Suites failed: 2
- Failure count (assertions or suite-level failures): **4**

## Failure details

| Suite | Test file:line | Assertion | Error | Expected | Actual |
|---|---|---|---|---|---|
| check:meeting-media | scripts/check-meeting-media-governance.mjs:1 | import fs from "node:fs"; import process from "node:process";  const media=fs.readFileSync("src/meeting/IRPADGBSMeetingRoomMedia.jsx","utf8"); const gateway=fs.readFileSync("functions/meetingGateway.js","utf8"); const room=fs.readFileSync("src/pages/MeetingRoom.jsx","utf8"); const meetingsCentre=fs. | Pre-existing meeting-media governance source assertion failed. | PASS | FAIL |
| check:meeting-media | scripts/check-meeting-media-governance.mjs:1 | import fs from "node:fs"; import process from "node:process";  const media=fs.readFileSync("src/meeting/IRPADGBSMeetingRoomMedia.jsx","utf8"); const gateway=fs.readFileSync("functions/meetingGateway.js","utf8"); const room=fs.readFileSync("src/pages/MeetingRoom.jsx","utf8"); const meetingsCentre=fs. | Pre-existing meeting-media governance source assertion failed. | PASS | FAIL |
| check:meeting-media | scripts/check-meeting-media-governance.mjs:1 | import fs from "node:fs"; import process from "node:process";  const media=fs.readFileSync("src/meeting/IRPADGBSMeetingRoomMedia.jsx","utf8"); const gateway=fs.readFileSync("functions/meetingGateway.js","utf8"); const room=fs.readFileSync("src/pages/MeetingRoom.jsx","utf8"); const meetingsCentre=fs. | Pre-existing meeting-media governance source assertion failed. | PASS | FAIL |
| test:signature-coordinate-browser |  | Suite-level failure | Error: browserType.launch: Executable doesn't exist at /home/runner/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell | exit code 0 | exit code 1 |

## Suite results

| Suite | Result | Seconds | Reported failures |
|---|---:|---:|---:|
| test:pcu-engine | PASS | 0.2 | 0 |
| check:token-contrast | PASS | 0.1 | 0 |
| check:readability-policy | PASS | 0.1 | 0 |
| check:meeting-media | FAIL | 0.1 | 3 |
| test:meeting-category | PASS | 19 | 0 |
| test:administrative-personnel-archive | PASS | 0.2 | 0 |
| check:production-readability | PASS | 0.3 | 0 |
| test:finance-policy | PASS | 13.7 | 0 |
| test:security-rules | PASS | 41.5 | 0 |
| test:fundraising-registry | PASS | 0.2 | 0 |
| test:portal-navigation | PASS | 0.2 | 0 |
| test:ed-system-wide-supervision | PASS | 0.2 | 0 |
| test:authority-selection-gate | PASS | 0.2 | 0 |
| test:meeting-entry-policy | PASS | 0.2 | 0 |
| test:meeting-invitation-resend | PASS | 0.2 | 0 |
| test:meeting-quorum | PASS | 0.2 | 0 |
| test:communication-media | PASS | 1.6 | 0 |
| test:meta-oauth | PASS | 0.2 | 0 |
| test:pdf-page-rendering | PASS | 0.2 | 0 |
| test:social-studio | PASS | 0.2 | 0 |
| check:no-billing-deps | PASS | 0.2 | 0 |
| test:no-billing-deps | PASS | 0.2 | 0 |
| test:workflow-deployment-policy | PASS | 0.2 | 0 |
| test:email-service-auth | PASS | 1.6 | 0 |
| test:org-structure-authority | PASS | 0.3 | 0 |
| test:policies-strategic-plan-portal | PASS | 0.2 | 0 |
| test:org-structure-portal-alignment | PASS | 0.2 | 0 |
| test:signature-authority-matrix | PASS | 0.2 | 0 |
| test:job-description-intranet | PASS | 0.2 | 0 |
| test:signature-firestore-diagnostics | PASS | 0.2 | 0 |
| test:controlled-upload-auth | PASS | 0.2 | 0 |
| test:signature-coordinate-system | PASS | 1.2 | 0 |
| test:signature-coordinate-browser | FAIL | 1.9 | 1 |
| test:signature-field-assignment | PASS | 0.3 | 0 |
| test:protected-portals | PASS | 1.9 | 0 |
| test:organisational-relationships | PASS | 0.2 | 0 |
| test:working-relationship-portal-integration | PASS | 0.2 | 0 |
| test:signature-self-test | PASS | 0.2 | 0 |
| test:global-workspace-search | PASS | 0.2 | 0 |
| test:gis-portal | PASS | 0.3 | 0 |
| test:spreadsheet-interop | PASS | 0.2 | 0 |
| test:role-separation | PASS | 0.3 | 0 |
| test:irpa-documents | PASS | 0.2 | 0 |
| test:inboxes | PASS | 0.2 | 0 |
| test:irpa-document-release | PASS | 0.4 | 0 |
| test:irpa-letterhead-assets | PASS | 0.2 | 0 |
| test:irpa-unified-document-form-standard | PASS | 0.2 | 0 |
| test:finance-dfa-acceptance | PASS | 0.2 | 0 |
| test:authorization-approvals-pane-sizing | PASS | 0.2 | 0 |
| test:organizational-authorisation | PASS | 0.2 | 0 |
| test:security-violation-baseline | PASS | 0.2 | 0 |
| test:document-governance-authority | PASS | 0.6 | 0 |
| build:web (complete production web build) | PASS | 13.5 | 0 |
| drive-gateway:test (complete Gateway suite) | PASS | 18.7 | 0 |
| signature-portal-routing-and-pathway-contracts | PASS | 0.2 | 0 |

## Excluded checks

- `check:staging-gateway-bundle`: intentionally excluded from this test diagnostic because it is a staging-only isolation check; staging is retired, and its guard/isolation logic must not be altered.

A PASS is recorded only when the command returned exit code 0. The runner executes each discovered `test:*` and non-staging `check:*` script independently, the complete Gateway package test script, the production web build, and the signature pathway contract tests. It does not change workflow protection or isolation rules.
