# PR #1478 consolidated diagnostic report

- Branch: `chore/retire-staging-assertions-20261221`
- Commit: e1669f6f87360baea5b7231d33a5d353c60d75a4
- Diagnostic version: 3
- Generated: 2026-12-21T13:18:49.403Z
- Suites attempted: 48
- Suites passed: 47
- Suites failed: 1
- Failure count (assertions or suite-level failures): **1**

## Failure details

| Suite | Test file:line | Assertion | Error | Expected | Actual |
|---|---|---|---|---|---|
| test:signature-coordinate-browser |  | Suite-level failure | Error: browserType.launch: Executable doesn't exist at /home/runner/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell | exit code 0 | exit code 1 |

## Suite results

| Suite | Result | Seconds | Reported failures |
|---|---:|---:|---:|
| test:pcu-engine | PASS | 0.2 | 0 |
| test:meeting-category | PASS | 16.9 | 0 |
| test:administrative-personnel-archive | PASS | 0.2 | 0 |
| test:finance-policy | PASS | 9.9 | 0 |
| test:security-rules | PASS | 29.6 | 0 |
| test:fundraising-registry | PASS | 0.1 | 0 |
| test:portal-navigation | PASS | 0.1 | 0 |
| test:ed-system-wide-supervision | PASS | 0.2 | 0 |
| test:authority-selection-gate | PASS | 0.2 | 0 |
| test:meeting-entry-policy | PASS | 0.1 | 0 |
| test:meeting-invitation-resend | PASS | 0.1 | 0 |
| test:meeting-quorum | PASS | 0.1 | 0 |
| test:communication-media | PASS | 0.6 | 0 |
| test:meta-oauth | PASS | 0.2 | 0 |
| test:pdf-page-rendering | PASS | 0.1 | 0 |
| test:social-studio | PASS | 0.1 | 0 |
| test:no-billing-deps | PASS | 0.1 | 0 |
| test:workflow-deployment-policy | PASS | 0.1 | 0 |
| test:email-service-auth | PASS | 1.5 | 0 |
| test:org-structure-authority | PASS | 0.2 | 0 |
| test:policies-strategic-plan-portal | PASS | 0.1 | 0 |
| test:org-structure-portal-alignment | PASS | 0.1 | 0 |
| test:signature-authority-matrix | PASS | 0.1 | 0 |
| test:job-description-intranet | PASS | 0.1 | 0 |
| test:signature-firestore-diagnostics | PASS | 0.1 | 0 |
| test:controlled-upload-auth | PASS | 0.1 | 0 |
| test:signature-coordinate-system | PASS | 0.8 | 0 |
| test:signature-coordinate-browser | FAIL | 1.4 | 1 |
| test:signature-field-assignment | PASS | 0.2 | 0 |
| test:protected-portals | PASS | 1.3 | 0 |
| test:organisational-relationships | PASS | 0.1 | 0 |
| test:working-relationship-portal-integration | PASS | 0.1 | 0 |
| test:signature-self-test | PASS | 0.1 | 0 |
| test:global-workspace-search | PASS | 0.1 | 0 |
| test:gis-portal | PASS | 0.2 | 0 |
| test:spreadsheet-interop | PASS | 0.2 | 0 |
| test:role-separation | PASS | 0.2 | 0 |
| test:irpa-documents | PASS | 0.2 | 0 |
| test:inboxes | PASS | 0.1 | 0 |
| test:irpa-document-release | PASS | 0.3 | 0 |
| test:irpa-letterhead-assets | PASS | 0.2 | 0 |
| test:irpa-unified-document-form-standard | PASS | 0.1 | 0 |
| test:finance-dfa-acceptance | PASS | 0.1 | 0 |
| test:authorization-approvals-pane-sizing | PASS | 0.1 | 0 |
| test:organizational-authorisation | PASS | 0.1 | 0 |
| test:security-violation-baseline | PASS | 0.1 | 0 |
| test:document-governance-authority | PASS | 0.4 | 0 |
| drive-gateway:test (complete Gateway suite) | PASS | 14.1 | 0 |

A PASS is recorded only when the command returned exit code 0. The runner executes each discovered `test:*` script independently so one failure does not suppress later suites. It also runs the complete Gateway package test script. It does not change workflow protection or isolation rules.
