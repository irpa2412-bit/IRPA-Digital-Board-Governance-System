# Test Failure Register Standard (IRPA-DBGS)

Binding for every coding agent working in this repository. This standard follows the application’s portal registry, separation of concerns, and repository release controls.

## 1. Scope

IRPA and ChatGPT work under a scoped agreement covering IRPA-DBGS repository code, tests, CI, and deployment of that code. Stay inside the repository and its existing workflows. Do not use external agents or services, access production accounts or consoles, change repository settings or secrets, or perform cPanel or other account-administration work.

A protected production-environment approval remains a human gate. Never bypass it or infer approval from a successful build.

## 2. Before work

Inspect the current main SHA, relevant open PRs, branch heads, recent merges, and active workflow runs before changing code. Use this to prevent conflicts with parallel work.

Do not produce routine status reports. Report a result when requested, when a human action is required, or when a blocker materially changes the release decision.

## 3. Test tiers and scope

The consolidated register discovers and runs each root, Gateway, Functions, Electron, and Desktop package script independently when it is named test, test:*, lint, lint:*, or check:*. The aggregate test:all scripts are excluded so one failure cannot stop later suites.

The consolidated package-script run does **not** claim to execute every GitHub Actions workflow or every standalone Playwright spec. Those are separate test tiers and must be run through their relevant repository workflows:

- **Unit and policy tests:** pure business rules, authorization decisions, form contracts, routing, data handling, and UI contracts.
- **Emulator tests:** authentication and Firestore behavior using isolated synthetic fixtures and the local emulator only.
- **Browser acceptance:** real UI interactions, portal navigation, responsive layouts, accessible controls, role-based access, and end-to-end form/signature journeys in the isolated browser fixture.
- **Build, integrity, and security gates:** syntax, dependency, readability, security, authorization, deployment-policy, and repository integrity checks.

Select tests by the changed surface and its dependencies. Backend-only Gateway changes use Gateway tests, authentication/integrity tests, syntax checks, and the active required release checks. They must not trigger an unrelated portal-wide browser sweep. Frontend layout, navigation, form rendering, responsive behavior, portal registry, browser helpers, and browser tests must trigger the authenticated portal browser suite. Changes to security rules keep their dedicated rules and emulator gates.

Portal browser coverage must follow the application registry (NAV and the portal-roller registry), rather than a second hand-maintained list that silently omits newly registered modules. Add coverage for new modules and workflow routes as they enter the application.

A local configuration-only bundle-isolation check may validate that a generated artifact points to the intended host/project; it must not connect to, read from, or deploy to a staging service. All data used by tests must be synthetic TRIAL fixtures in local/emulator environments. Do not run production E2E or use live/staging data.

## 4. Required versus advisory checks

Read the active repository ruleset for the target branch to identify the exact required status contexts. A workflow appearing in the Actions tab does not, by itself, make it a required check.

A non-required test failure must still be classified and tracked. It may be non-blocking for a PR only when its scope is unrelated to the changed code and the PR’s own acceptance tests, no security or integrity assertion is bypassed, and the disposition is recorded. Do not call a skipped, pending, cancelled, or failed check a pass.

A required check must pass on the exact PR head SHA and current base. No merge while a required check is pending, failed, or unknown. Respect the dependency/merge sequence and verify the post-merge release evidence required by the active assignment.

## 5. Failure register

Every failed assertion or suite-level runner failure is recorded with:
- test file and line (or suite name for a suite-level failure)
- test name and owning portal/module
- assertion or reason
- expected and actual values
- cause class: DEFECT, HUMAN_GATE, INHERITED, INFRA, or UNKNOWN
- whether the same failure was reproduced on the base SHA
- a short evidence excerpt and links to the relevant workflow run(s)

Cause classes mean:

- **DEFECT:** a test or application defect first observed on the current PR; the same failure does not reproduce on a passing base-SHA run.
- **HUMAN_GATE:** a specific, explicit owner-controlled approval, protected-environment approval, required approval label, or other documented human action is pending. State the exact action and direct GitHub link.
- **INHERITED:** the same failing assertion is reproduced on the PR base SHA. Link the baseline run and retain the original owner/disposition.
- **INFRA:** a runner, emulator startup, dependency-fetch, network, quota, or service-availability failure prevents the test from reaching its assertion. Link the job evidence; retry only after the infrastructure condition changes.
- **UNKNOWN:** evidence is insufficient to distinguish the cause. UNKNOWN blocks merge until classified.

Do not classify a product authorization failure as a human gate unless an actual owner-controlled gate is explicitly evidenced. Do not label an application regression as infrastructure merely because it involves a network request.

Write the canonical register to reports/test-failure-register.md and reports/test-failure-register.json, add it to the workflow summary, and publish the concise register as a PR comment. Redact credentials and personal data from evidence.

## 6. Repair policy

Fix defects in dependency-safe slices owned by the relevant portal or shared service. Do not combine unrelated UI, Gateway, signature, data, and governance changes merely to produce one green run.

Rerun the affected suite and all dependent required checks on the new exact SHA. When a failure reproduces on base, record it as INHERITED and preserve its original repair path; do not silently transfer it to the current PR.

Update obsolete test expectations to the current approved application design. Do not delete coverage to reach green. Never weaken an assertion, reduce a security boundary, change expected authorization, or use broad skip / continue-on-error settings to conceal a failure. A conditional test may be skipped only when its precondition genuinely does not apply and the reason is explicit and independently verifiable.

## 7. Release integrity

- Never weaken, bypass, or manually record a required check, protection guard, authorization rule, or portal-isolation control.
- Never report a check as passing unless the exact run and conclusion have been verified.
- UNKNOWN blocks merge.
- HUMAN_GATE requires the exact owner action and direct link; the automation must not perform or simulate that approval.
- INFRA requires a documented retry or a clear unresolved infrastructure disposition.
- Merge only when all active required checks are green on the exact PR head, dependency order is satisfied, review threads are resolved, and the register contains no unexplained blocker.
- No production E2E, production records, or staging service data. Tests use synthetic TRIAL fixtures in isolated local/emulator environments only.

## 8. Repository automation and reporting

Use existing repository workflows only for code checks and code deployment. Never change GitHub settings, branch protection, secrets, Cloudflare/Firebase account settings, or external account state. Do not use cPanel.

For a human gate, state the exact required tap/action and link directly to the PR, run, label, or protected-environment approval page. Otherwise, keep reporting to the requested result, actionable blocker, or merge evidence; no routine progress narrative is required.
