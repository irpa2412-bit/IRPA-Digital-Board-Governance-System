# Independent Visual Readability Verifier

The verifier measures the rendered IRPA-DBGS interface independently of the application's own CSS policy checks. It is a release gate, not a visual snapshot approval tool.

## Coverage

- Opens every registered portal and sub-portal in the mobile navigation and the desktop back/next navigation.
- Authenticates each declared application-role fixture against isolated Firebase Auth and Firestore emulators. Every role receives a mobile/light and desktop/dark dashboard smoke audit.
- Audits the full portal tree as the isolated Administrator fixture in mobile/light and desktop/dark modes.
- Scrolls the page and visible nested scroll containers so below-the-fold text is measured.
- Measures rendered foreground/background contrast from browser screenshots, including opacity compositing, and checks clipping, horizontal overflow, obscured text, and the 12px minimum text size.
- Exercises available hover, focus, selected, dropdown, disabled, placeholder, form-validation, and popup states. A state is recorded as `not-present` only when the page has no corresponding control; an available state that cannot be exercised is a failure.
- Includes a known-bad / known-good contrast proof fixture. The verifier must detect the invisible sample and must not flag the readable sample.

## Release thresholds

- Normal text: WCAG contrast ratio at least 4.5:1.
- Large text: WCAG contrast ratio at least 3:1.
- Minimum rendered text size: 12px.
- No clipped, horizontally off-screen, or obscured text.
- No attempted non-loopback browser requests.

## Isolated execution

The browser audit uses only the Firebase Auth and Firestore emulators and a local, read-only Vite Gateway fixture. The audit build refuses any Gateway URL other than `http://127.0.0.1:4174/__irpa_gateway`; non-GET Gateway requests receive 405. Browser requests to non-loopback hosts are aborted and recorded. The workflow does not log into production, contact the production Gateway, or use production data.

## Run locally

```sh
npm ci
npm run check:production-readability
npm run build
npm run verify:production-readability
npm ci --prefix functions --omit=dev --no-audit --no-fund
npm install --no-save --package-lock=false @playwright/test@1.56.1
npx playwright install chromium
npx firebase emulators:exec --config firebase.emulator.test.json --only auth,firestore --project demo-irpa-dgbs \
  "node scripts/seed-authenticated-browser-fixture.cjs && npx playwright test --config=playwright.readability-independent-visual.config.mjs --workers=1"
```

## Evidence

The workflow uploads `artifacts/independent-visual-readability/` and `playwright-readability-report/`. The primary evidence is:

- `failure-register.json`: failures, portal coverage, role-fixture coverage, state coverage, thresholds, and blocked network attempts.
- `failure-register.csv`: row-oriented failure list.
- `blocked-network-attempts.json`: any attempted non-loopback request.
- `*-FAIL.png` / `*-PASS.png`: rendered evidence with failing elements marked.
- `playwright-results.json` and the HTML report: test execution details.

The release gate passes only when all expected portals and role fixtures are covered, all available interaction states are measured, the failure register is empty, and no non-loopback requests were attempted.
