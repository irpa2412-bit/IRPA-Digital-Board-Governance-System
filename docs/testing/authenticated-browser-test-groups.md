# Authenticated browser suite classification

Scope: all Playwright specifications under `tests/browser/` on the base revision used by this PR. Harness HTML/JSX files and helper modules are fixtures/support code, not independently discovered test cases.

## Blocking group

Every case below is release-blocking. Upload, Documents fallback, startup, PWA recovery, signature-field placement, payment, sign-in, permissions, contrast/readability, and button reachability remain blocking.

- `admin-stamp-directory-mocked-ui-state.spec.mjs`
  - MOCKED UI STATE ONLY: ED stamp upload progress and preview state
  - MOCKED UI STATE ONLY: ED stamp upload displays a refusal message
  - administrative directory loads searchable Employee HR and Board-member inboxes without a Firestore query error
- `authenticated-governance-regression.spec.mjs`
  - primary administrator custom claim signs in and reaches every registered portal without an adminProfiles record
  - Documents portal Document Lifecycle upload falls back to the legacy route for a non-canary identity
  - Documents portal Research Archive selection falls back to the legacy route for a non-canary identity
  - Policies and Strategic Plans portal uses its actual legacy controlled-upload entry point
- `authority-selection-gate.spec.mjs`
  - exact two-role account must choose one authority and can navigate on a phone viewport
  - multi-role administrator identity must explicitly choose an authority and can navigate on a phone viewport
  - one-role account must explicitly choose its sole registered authority on a phone viewport
  - no-role member receives Meeting Portal navigation without a fabricated authority gate on a phone viewport
  - designated Primary Administrator bypasses stale authority declarations and enters as Administrator only
  - authority selection refreshes a rejected Firebase ID token once before opening the selected pathway
- `document-issue-workspace-tdz.spec.mjs`
  - Finance Director can render INVOICE and Cash Receipt forms and generate fixture PDFs
- `payment-sheet-bearer-links.spec.mjs`
  - Payment Sheet authorisation inbox sends an authenticated identity token and never a bearer session
  - a signed-in authoriser whose current ED delegation is revoked cannot load or decide rows
  - a selected signed-in authoriser confirms a signature and decides one payee row at a time
  - fresh authoriser email link requires sign-in, records the access declaration, then opens only its linked signed document
  - already signed-in authoriser returns to the emailed document without another login prompt
  - forwarded authoriser link refuses a different signed-in user without disclosing the document
  - forwarded authoriser invitation cannot open confidential rows without sign-in
  - a legacy authoriser payment session alone cannot expose signed rows or submit decisions
  - replayed authoriser bearer invitation still requires authenticated sign-in
- `payment-sheet-signing-mobile.spec.mjs`
  - payment signer raster reveals only shared fields and the assigned signer's own row
  - actual PDF.js source rendering is raster-masked before Gateway PDF creation
  - owner collection page fits a phone viewport and keeps rows readable
  - signer page fits a phone viewport and completes a signing interaction in under 60 seconds
  - payee email link opens without requiring login even when the browser already has a signed-in account
- `signature-coordinate-leave.spec.mjs`
  - signature field overlay remains inside its assigned table cell at responsive widths and zoom
- `signature-recovery-pwa.spec.mjs`
  - Signature Recovery refresh makes two fresh authenticated requests on a mobile PWA shell
  - PWA worker activates the deployed build and removes the previous shell cache
- `signature-type-palette-gate.spec.mjs`
  - declaration gates NORMAL and PAYMENT SHEET signing choices and their palettes
  - an IT Specialist with an active Employee Register role can see and open the Payment Sheet palette
  - payment authorisation pane stays visible and explains why no items are waiting
  - authoriser keeps the pane visible when authority is valid but the queue is empty
  - these payment/sign-in/authorisation screens' readability, contrast, visibility and button reachability assertions are blocking
- `startup-crash-authenticated.spec.mjs`
  - authenticated startup is clean for each declared fixture label
- `structured-payment-sheet-real-routes.spec.mjs`
  - sender creates structured sheet, one signer signs, sender receives signed row through real Gateway routes
- `upload-production-bundle.spec.mjs`
  - production minified bundle completes authenticated Create Drive file with a mocked Gateway

## Report-only group

Only cross-portal presentation/responsiveness checks that do not assert access control, authentication, payment behaviour, upload correctness or signing security are report-only.

- `authenticated-governance-regression.spec.mjs`
  - authenticated fundraising and governance portal regression at mobile (390x844)
  - authenticated fundraising and governance portal regression at tablet (768x1024)
  - authenticated fundraising and governance portal regression at desktop (1440x900)
  - all registered portal workspaces retain readability at mobile (390x844)
  - all registered portal workspaces retain readability at tablet (768x1024)
  - all registered portal workspaces retain readability at desktop (1440x900)
- `fundraising-registry-responsive.spec.mjs`
  - fundraising source registry renders and filters at each declared viewport width

The readability/contrast/button-reachability checks on payment, sign-in and authorisation screens are explicitly excluded from this report-only group and remain blocking.

## Inventory totals\n\n- 42 Playwright test declarations across 13 specification files.\n- The two governance layout declarations expand to six viewport executions (mobile, tablet, desktop); the fundraising registry declaration expands to two (mobile, desktop).\n- Total expected executions before retries: 46 — 38 blocking and 8 report-only.\n\n## Execution requirements

- No test is skipped, muted, quarantined, or weakened.
- Each Playwright test continues to execute as an individual test with its own result, trace/screenshot on failure, and report entry. The shared expand-all helper is retained only for the report-only cross-portal layout suite; blocking admin-stamp, upload-production and PWA recovery specs use their own narrowly scoped pane-expansion interactions so a shared helper defect cannot cascade into those blocking cases.
- The payment browser suite must run in both phone (390x844) and laptop (1440x900) projects; both project results are blocking.
- Report-only failures remain visible in their own Actions job and each failed test creates a GitHub issue assigned to the repository owner with a target fix date seven calendar days after the run.
- Required-check changes are proposals only. Do not change branch protection, rulesets, or required-check configuration in this PR.

## Proposed required-check treatment (approval only)

- Preserve the existing blocking check name: **Authenticated Cross-Portal Browser Fixture / authenticated-browser**. It continues to run the complete blocking inventory, including all Payment Sheet specs in the phone and laptop Playwright projects.
- Keep **Cross-Portal Layout Browser Report / Report-only cross-portal layout** visible as a separate Actions result, but do not add it to required checks unless IRPA separately approves.
- No branch-protection, ruleset, or required-check setting is changed by this PR.
