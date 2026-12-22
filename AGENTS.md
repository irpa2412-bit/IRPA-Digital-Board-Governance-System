# Repository agent instructions

- Follow the binding [Test Failure Register Standard](docs/standards/TEST-FAILURE-REGISTER.md) for every repository change.
- Select acceptance tests by changed functional area; preserve the three protected merge checks and all applicable security, identity, authorization, data-integrity, replay/revocation and portal-isolation assertions.
- Derive general portal coverage from the current app navigation registry. Keep shared-shell browser matrices separate from unrelated backend and individual-portal changes.
- Never report skipped, pending, non-required or non-applicable tests as passed.
