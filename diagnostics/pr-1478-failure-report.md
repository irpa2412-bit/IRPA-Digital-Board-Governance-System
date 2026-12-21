# PR #1478 consolidated diagnostic report

- Branch: `chore/retire-staging-assertions-20261221`
- Commit: b044627c244f61ef80de6f63005c635676b4081b
- Diagnostic version: 5
- Generated: 2026-12-21T13:30:10.901Z
- Suites attempted: 56
- Suites passed: 53
- Suites failed: 3
- Failure count (assertions or suite-level failures): **3**

## Failure details

| Suite | Test file:line | Assertion | Error | Expected | Actual |
|---|---|---|---|---|---|
| check:meeting-media |  | Suite-level failure | Result: 89/92 software checks passed; 3 failed. | exit code 0 | exit code 1 |
| check:staging-gateway-bundle |  | Suite-level failure | throw new Error("Staging bundle check requires VITE_IRPA_ENVIRONMENT=staging."); | exit code 0 | exit code 1 |
| test:signature-coordinate-browser |  | Suite-level failure | Error: browserType.launch: Executable doesn't exist at /home/runner/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell | exit code 0 | exit code 1 |

## Suite results

| Suite | Result | Seconds | Reported failures |
|---|---:|---:|---:|
| test:pcu-engine | PASS | 0.3 | 0 |
| check:token-contrast | PASS | 0.1 | 0 |
| check:readability-policy | PASS | 0.1 | 0 |
| check:meeting-media | FAIL | 0.2 | 1 |
| test:meeting-category | PASS | 19.9 | 0 |
| test:administrative-personnel-archive | PASS | 0.2 | 0 |
| check:production-readability | PASS | 0.3 | 0 |
| test:finance-policy | PASS | 14.4 | 0 |
| test:security-rules | PASS | 43.8 | 0 |
| test:fundraising-registry | PASS | 0.2 | 0 |
| test:portal-navigation | PASS | 0.2 | 0 |
| test:ed-system-wide-supervision | PASS | 0.2 | 0 |
| test:authority-selection-gate | PASS | 0.2 | 0 |
| test:meeting-entry-policy | PASS | 0.2 | 0 |
| test:meeting-invitation-resend | PASS | 0.2 | 0 |
| test:meeting-quorum | PASS | 0.2 | 0 |
| test:communication-media | PASS | 1.7 | 0 |
| test:meta-oauth | PASS | 0.2 | 0 |
| check:staging-gateway-bundle | FAIL | 0.1 | 1 |
| test:pdf-page-rendering | PASS | 0.2 | 0 |
| test:social-studio | PASS | 0.2 | 0 |
| check:no-billing-deps | PASS | 0.2 | 0 |
| test:no-billing-deps | PASS | 0.2 | 0 |
| test:workflow-deployment-policy | PASS | 0.2 | 0 |
| test:email-service-auth | PASS | 1.5 | 0 |
| test:org-structure-authority | PASS | 0.3 | 0 |
| test:policies-strategic-plan-portal | PASS | 0.2 | 0 |
| test:org-structure-portal-alignment | PASS | 0.2 | 0 |
| test:signature-authority-matrix | PASS | 0.2 | 0 |
| test:job-description-intranet | PASS | 0.2 | 0 |
| test:signature-firestore-diagnostics | PASS | 0.2 | 0 |
| test:controlled-upload-auth | PASS | 0.2 | 0 |
| test:signature-coordinate-system | PASS | 1.3 | 0 |
| test:signature-coordinate-browser | FAIL | 2.1 | 1 |
| test:signature-field-assignment | PASS | 0.4 | 0 |
| test:protected-portals | PASS | 2.1 | 0 |
| test:organisational-relationships | PASS | 0.2 | 0 |
| test:working-relationship-portal-integration | PASS | 0.2 | 0 |
| test:signature-self-test | PASS | 0.2 | 0 |
| test:global-workspace-search | PASS | 0.2 | 0 |
| test:gis-portal | PASS | 0.3 | 0 |
| test:spreadsheet-interop | PASS | 0.3 | 0 |
| test:role-separation | PASS | 0.3 | 0 |
| test:irpa-documents | PASS | 0.3 | 0 |
| test:inboxes | PASS | 0.2 | 0 |
| test:irpa-document-release | PASS | 0.4 | 0 |
| test:irpa-letterhead-assets | PASS | 0.2 | 0 |
| test:irpa-unified-document-form-standard | PASS | 0.2 | 0 |
| test:finance-dfa-acceptance | PASS | 0.2 | 0 |
| test:authorization-approvals-pane-sizing | PASS | 0.2 | 0 |
| test:organizational-authorisation | PASS | 0.2 | 0 |
| test:security-violation-baseline | PASS | 0.2 | 0 |
| test:document-governance-authority | PASS | 0.6 | 0 |
| build:web (complete production web build) | PASS | 14 | 0 |
| drive-gateway:test (complete Gateway suite) | PASS | 20.5 | 0 |
| signature-portal-routing-and-pathway-contracts | PASS | 0.2 | 0 |

A PASS is recorded only when the command returned exit code 0. The runner executes each discovered `test:*` script independently so one failure does not suppress later suites. It also runs the complete Gateway package test script. It does not change workflow protection or isolation rules.
