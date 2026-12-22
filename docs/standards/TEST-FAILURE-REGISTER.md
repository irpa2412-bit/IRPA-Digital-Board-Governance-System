# Test Failure Register Standard (IRPA-DBGS)

Owner decision. Binding on every coding agent working in this repository.

## 1. Scope and product alignment

Work remains limited to IRPA-DBGS repository code, tests, CI and deployment of that code. Tests must describe the application's current registered modules, authority model, data boundaries and intended workflows. A test must not preserve a retired screen, route, deployment model, data environment or workflow merely because its text or implementation once existed.

The application is the source of truth for portal membership. General portal tests derive their route matrix from the navigation and nested-portal registries in `src/App.jsx`; they must not maintain a separate hard-coded list of portal names.

The protection ownership map in `docs/portal-protection/portal-register.json` is the source of truth for protected files and shared dependencies. When a changed path is registered as shared, the change affects every portal named for that path. Each affected portal must have its own valid owner-approved repair window, exact file scope, Change Record and lock-test evidence before that protected change can proceed. A renewal extends only the recorded time window; it does not add files, widen an existing scope, replace another portal's approval or make another portal's lock tests optional. For a shared responsive/readability change, preserve every affected portal's lock tests and report their outcomes separately from the application-derived navigation matrix.

## 2. Test tiers

1. **Protected merge gates.** Preserve the repository's protected `security-baseline`, `integrity`, and `Readability Checker and Independent Verifier` checks. Do not rename, bypass, weaken or manually mark them.
2. **Changed-area acceptance.** Every changed functional area runs its owning tests: gateway routes and authorization contracts, form lifecycle, signing and replay, approval/delegation, archive/search, finance/procurement, or the affected portal's UI contracts. Relevant feature tests must pass before that feature PR is considered ready, even if they are not protected branch-ruleset contexts.
3. **Shared-shell browser matrix.** The authenticated multi-portal, three-viewport matrix runs for changes to the app shell, shared navigation, shared responsive/readability styles or the browser matrix itself. It does not run merely because a backend Gateway file or an unrelated individual portal module changed.
4. **Consolidated repository register.** The consolidated register remains an independent broad regression diagnostic. It executes discovered package test, lint and check scripts independently, records every failure and must not stop at the first failed suite. It is not a substitute for changed-area acceptance tests.

Path filters may skip a suite only when that suite cannot exercise the changed area. A skipped test is not a pass. Record why a suite was not applicable. No test may be excluded merely because it is red, slow, inconvenient or non-required by the branch ruleset.

## 3. General test design

- Assert observable application behaviour, current business rules, data/authority boundaries and acceptance criteria rather than brittle source formatting or legacy labels.
- Keep explicit authorization-negative, identity-isolation, data-confidentiality, replay/revocation, audit-trail and money/approval invariants. These are harmful to skip.
- Build portal coverage from the current app registry; include newly registered parent and nested portals automatically.
- Portal-specific workflows use the owning portal's focused tests. The full route matrix is reserved for shared shell/layout changes.
- UI tests must use isolated Firebase emulators and synthetic fixture identities. Never depend on production login, actual-data mutation, external network completion or staging availability.
- The test suite must not encode a new feature before that feature exists. Proposed/not-built modules are marked NOT BUILT or NOT VERIFIED until implementation and acceptance evidence exist.
- Do not turn an assertion into a log-only diagnostic or `continue-on-error` to disguise a regression. Optional diagnostics may be non-blocking only when they cannot replace a required functional or security assertion.

## 4. Failure register fields and classification

Every failed suite or assertion is recorded with test file and line where available, test name, assertion/reason, expected versus actual, evidence URL, owning portal/domain and first-seen comparison against the PR base.

Use exactly these cause classes:

- **DEFECT** — the current change introduces a failure that does not reproduce on its base SHA, or an obsolete test contract needs correction to match the current application.
- **HUMAN GATE** — execution is correctly blocked pending a named owner-controlled action, authorization or protected repair-window decision. State the exact action; do not simulate approval.
- **INHERITED** — the same failure reproduces on the PR base SHA and is not introduced by the current change.
- **INFRA** — an independently evidenced runner, emulator, dependency-fetch, network, quota or service failure prevented the assertion from being exercised.
- **UNKNOWN** — evidence is insufficient to assign another class. UNKNOWN blocks release until classified.

Classification is evidence-based. Do not classify an application 401/403 or an authorization denial as INFRA merely because it blocked a test. A failed security assertion remains DEFECT or INHERITED according to its base comparison.

## 5. Repair and isolation

- Repair failures in the owning PR or a separate test/UI repair PR; never mix an unrelated UI repair into a backend feature PR solely to make its checks green.
- Preserve all relevant assertions. Fix the app, the fixture or an obsolete contract; do not alter expected behaviour just to achieve green.
- A path-filtered skip is safe only if the changed files cannot affect the skipped suite. Never skip security, authorization, identity, data integrity, replay/revocation, approval or financial-control coverage for a change that can affect it.
- Re-run affected acceptance tests and all three protected checks on the exact final head SHA.
- Merge only when required checks are green, the lane's functional acceptance is green, dependencies are merged and no owner-controlled gate remains outstanding.

## 6. Environments and safety

- Use emulator-only synthetic identities and TRIAL records for tests that need data.
- Do not run production E2E or mutate actual institutional data.
- There is no staging environment. Tests must not require staging deployments, staging accounts or staging-only credentials.
- Never weaken Firestore rules, portal protection, security guards, payment/billing controls, identity boundaries or audit records to make tests pass.
- Firestore rules and other owner-gated resources remain subject to their separate written approval and protected labels.

## 7. Workflow and reporting

Run the narrowest test set that fully covers the changed area, then the broad consolidated register when its workflow is triggered. Retain links to run, exact commit SHA, result and failure register location.

When owner action is required, state the precise action and direct PR/run link. Do not report skipped or pending jobs as passed. Do not produce a broad status report where the owner has requested work to continue without one.
