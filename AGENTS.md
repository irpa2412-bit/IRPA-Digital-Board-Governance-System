# Repository agent instructions

- Follow the binding [Test Failure Register Standard](docs/standards/TEST-FAILURE-REGISTER.md) for repository scope, test selection, failure classification, and release evidence.
- Inspect current main, relevant PRs, and active runs before changing code; avoid routine status reports unless a human action or material blocker requires one.
- Run the consolidated package test/lint/check register and the separate browser, emulator, security, and acceptance workflows that match the changed surface. Do not claim one workflow covers tests that it does not execute.
- Derive portal-browser coverage from the application module and portal-roller registries; preserve role, authorization, data-isolation, accessibility, responsive-layout, and workflow assertions.
- Never weaken tests, skip a failing assertion, bypass required checks, use production/staging data, or change protected settings/secrets.
- Merge only after active required checks pass on the exact PR head, dependency sequence is satisfied, and applicable human gates are complete. State any required owner action with its direct GitHub link.
