# Authenticated browser failure summary

Generated from the Playwright JSON report. Assertion messages include the failed locator or request when Playwright provided it.

## 1. MOCKED UI STATE ONLY: ED stamp upload progress and preview state
- Test: `admin-stamp-directory-mocked-ui-state.spec.mjs:95`
- Assertion / selector / request: [31mTest timeout of 20000ms exceeded.[39m

## 2. MOCKED UI STATE ONLY: ED stamp upload displays a refusal message
- Test: `admin-stamp-directory-mocked-ui-state.spec.mjs:136`
- Assertion / selector / request: Error: [2mexpect([22m[31mlocator[39m[2m).[22mtoBeVisible[2m([22m[2m)[22m failed  Locator: getByText('Fixture upload refused by Gateway.', { exact: true }) Expected: visible Timeout: 15000ms Error: element(s) not found  Call log: [2m  - Expect "toBeVisible" with timeout 15000ms[22m [2m  - waiting for getByText('Fixture upload refused by Gateway.', { exact: true })[22m 

