# Confidential Payment Sheet Signing — repair change record

> **Stage 2 supersession notice (2026-12-27):** The PDF masking workflow documented below is retained as historical implementation evidence, not the current Payment Sheet workflow. The current design uses structured per-signer email-link requests and row states `SENT → SIGNED → AUTHORISED` or `REJECTED`. Each row is authorised or rejected separately. The existing IRPA `emailSignToken` e-signature request dispatch is retained; an email link is only a route pointer and does not grant authority. The AUTHORISER is resolved from current Employee Register appointments and active approved ED-delegation records, excluding the requester, and is revalidated at read and decision time. Rejection requires a reason. Finance attendant identity is selected and revalidated by authenticated UID against the active Employee Register or Member Register; job titles and typed email addresses are not identity proof. No merge or deployment is authorised by this Stage 2 draft.


Date: 2026-12-25
Owner approval: explicit approval in the active conversation for a 72-hour Signature Portal repair window and one draft PR.
Approved scope: payment-only PDF workflow; preserve all existing non-payment signing behavior.

## Security contract

- Payment sheet is an explicit document type; payment-specific masking is not applied to other documents.
- The payer sets amount, currency and payment method. Signer input is restricted to particulars only where the payer selects signer entry.
- The requester browser uploads one masked PNG per signer per source page; it never uploads a signer PDF. The Gateway decodes each PNG, validates its CRC, dimensions and RGBA data, rejects every non-black opaque pixel outside the explicitly allowed shared regions and that signer's row/signature region, and creates the final image-only signer PDF with pdf-lib. No source-PDF fallback is allowed.
- Original and signer-copy SHA-256 values are bound in the workflow record.
- Payment particulars are AES-256-GCM encrypted with envelope/signer/version associated data. Plaintext is never persisted to metadata.
- Mobile verification records the payer/actor and timestamp; mobile rows are not payable without verification.
- A particulars change clears verification and requires re-signing after a prior signature.
- Parallel invitation and per-row state are required. Payment marking is idempotent and limited to signed, confirmed, unflagged rows.
- Full-sheet visibility: requester, document owner, Executive Director and Director Internal Oversight; DIO is read-only with append-only comments. Finance users receive the separate Finance payment PDF only when explicitly authorised.
- Existing signing routes, tokens, ordering, PDF generation and records remain unchanged for non-payment documents.

## Implementation status

Stage 1 implementation is present in the Signature Portal's payment-only workspace. The requester selects the source PDF, marks shared regions and each signer's row/signature field, and previews every masked PNG page before submission. The browser submits only PNG page files plus the original requester PDF.

The Gateway accepts no signer PDF upload. It validates the PNG signature/chunks/CRC, non-interlaced 8-bit RGBA format, decoded dimensions against the original PDF page at the fixed 2× render scale, per-page and aggregate pixel/byte limits, and black opaque pixels outside the allowed regions. It then creates each signer's multi-page image-only PDF using pdf-lib, calculates the authoritative SHA-256 hash, stores the original and signer PDFs privately, and binds each signer PDF hash to the original hash. A requester-only preview route serves the exact Gateway-generated PDF before invitation. The signer-copy route remains authenticated, invitation-gated and signer-isolated.

Synthetic coverage now includes two signers × three pages, a page-dimension mismatch, malformed PNG and CRC rejection, exposed-pixel rejection, image-only PDF output, Gateway PDF hash verification, requester-only preview, signer isolation, and explicit rejection of signer PDF uploads. No invitation is sent in Stage 1.

**Cloudflare Free-plan limitation:** the documented Workers Free limit is 10 ms CPU time per HTTP request and 128 MB memory. The synthetic multi-page/multi-signer test validates behavior, not representative full-resolution CPU time on Cloudflare's production runtime. No deployment or remote Worker execution is authorised in this scope, so Free-plan CPU compliance is not yet established. The present implementation processes the upload, PNG decoding and PDF construction in one request; a measured full-resolution workload may exceed the Free CPU limit. Do not claim Free-plan suitability until a representative runtime measurement confirms it.

## Stage 2 approval and implementation (2026-12-25)

The owner explicitly approved a payment-only bridge: reuse existing email-link verification, mail transport and signing helpers where they can operate without generic document records; otherwise use payment-specific code. Do not create generic `documents` or `envelopes` records. All payment workflow state is stored only in `paymentSheets`, `paymentSheets_audit` and `payment-sheets/` storage.

The approved Stage 2 scope is implemented in the draft branch:
- Three-signer invitation dispatch, signer email verification, isolated signer copies and signing.
- One owner collection link with verified-email access and a short-lived Gateway session.
- Immediate requester notifications after each signature; emails contain links only.
- Payer terms acceptance, payer- or signer-entered encrypted particulars, and manual mobile-number/name verification.
- Finance-only PDF generation, paid-state transitions and payer/Finance access controls.
- Session credentials are sent in headers rather than URL query strings; stale particulars versions are rejected at signing.

No payment copies are written to generic documents, My Documents or shared Drive folders. No generic completion emails are sent. Non-payment signing behavior remains unchanged and is covered by the existing regression suite.

**Validation status (2026-12-25):** on PR #1597 head `e2f8431331118d3fbb99b090e2eaedd7a1a0508a`, the three-signer Gateway route, Signature Portal route-isolation tests, phone-size owner/signer browser tests, and production web build passed. The signer interaction measured 556 ms; both phone-width browser tests passed. The complete Gateway suite passed 1,355 tests, with 2 skipped and 0 failed. The consolidated failure-register workflow executed all 63 discovered package test/lint/check suites: 63 passed, 0 failed.

**Encryption secret:** the code reads the existing Cloudflare secret `IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY` and fails closed before terms acceptance if it is absent. No secret was created, changed or printed. Do not create or rotate it without separate owner approval.

## Validation and limitations

- Unit tests use synthetic names, amounts, account details and PDF byte fixtures only. `tests/payment-sheet-raster.test.mjs` verifies that every shared region and each signer row/signature are required, and that a signer's output canvas is black-filled before only shared plus that signer's own regions are copied.
- No live signer invitation, real document, production record, rules publication, feature flag, merge or deployment is part of this PR.
- Before release, require the three-signer real-route acceptance test, owner/signer phone-size browser tests, signing duration below 60 seconds, web build and non-payment signing regressions to pass. These CI acceptance requirements passed on the PR head recorded above. The local Workerd process measurement for three signers × two Letter pages was: 1,938,816 pixels/page; 11,632,896 total pixels; 109,278 request bytes; 5,704,440 bundled Worker bytes; 1,842.1 ms wall time; 1,520 ms Workerd process CPU; 228,429,824 bytes peak Workerd process RSS. The Worker decodes and validates one PNG page at a time and clears its decoded RGBA buffer before PDF embedding. Process RSS is not the per-isolate heap measurement and cannot be directly compared with the 128 MB isolate limit. The 1,520 ms local Workerd CPU figure is far above the documented 10 ms Free-plan CPU ceiling; it is a warning measurement, not a Cloudflare production CPU counter. Do not claim Free-plan suitability or deploy on Free without a separately authorized runtime measurement and, if required, a CPU-budget redesign. The Miniflare test uses a 30,000 ms CPU limit. No production or staging deployment was performed.
- One consolidated test-failure register remains authoritative.

## Signature Portal-only route integration (2026-12-25)

Payment signer and owner collection links use the existing authenticated portal deep-link: `?portal=Signature%20Platform` with exactly one of `paymentSignerToken` or `paymentOwnerSheet`. The existing `SignaturePlatformWithUpload` component resolves that payment-only route and mounts `PaymentSheetSigningPage`; ordinary Signature Portal navigation continues to render the existing workspace. Ambiguous links containing both payment route parameters fail closed. The shared `src/App.jsx` route dispatcher and the shared Gateway/Meeting signing entrypoint are unchanged. Invitation tokens remain link credentials; short-lived session credentials continue to be sent in request headers.

## Final CI and Workerd resource evidence (2026-12-25)

The consolidated failure register on the recorded PR head executed all 63 discovered package test, lint and check suites with 63 PASS and 0 FAIL. The Workerd resource sampler was corrected to read the actual `workerd` process from `/proc`; it no longer reports Node test-harness RSS or CPU as Worker metrics. The three Workerd Durable Object tests passed, including masked-pixel rejection and Gateway prepare-route delegation. The measured process RSS and CPU caveats above remain release constraints, not CI test failures.

## Stage 2 — per-signer authorisation and Finance attendant resolution (2026-12-27)

Owner decision confirmed during this stage:

- AUTHORISER must emerge from the Employee Register and current approved ED-delegation records, both now and whenever those records change. The requester is excluded. The existing shared resolver applies current appointment/delegation validity and the DIO-first route for ED-originated requests.
- The authorisation service refreshes the current AUTHORISER when invitations are dispatched, when the authorisation workspace is opened, and before every row decision. The registered Firebase UID and verified email must match. A former holder/delegate cannot continue to decide once no longer eligible.
- The per-signer progression is `SENT → SIGNED → AUTHORISED` or `REJECTED`. A signed and confirmed row is decided individually. Rejection requires a recorded reason. The server refuses decisions on unsigned rows, requester/payee self-authorisation, repeat changes to final decisions, and authorisation of flagged rows.
- Existing `emailSignToken` request dispatch is used for signer, owner and AUTHORISER email links. The AUTHORISER link only opens the workspace; all authority checks are performed by the Gateway against the current registers and authenticated account.
- The Executive Director may view and authorise but cannot create Payment Sheets. DIO's established oversight remains read/comment-only. A requester may also be a signer but cannot authorise their own request.
- The document owner or verified Executive Director may assign/reassign the Finance attendant. The selected identity must resolve by UID to an active Employee Register or Member Register record. Only the assigned, currently active UID receives the separate Finance PDF; no full-sheet access is conferred. The recorded engagement/personnel field is displayed as stored and is not inferred from job title. Payment marking and Finance PDF content are limited to AUTHORISED, confirmed, unflagged rows.
- A Stage 2 draft contains the register UID, source-record snapshot, and audit events. The Gateway re-resolves the UID before Finance PDF access and payment marking, so deactivation or loss of the register record removes attendant access.
- The prior PDF-masking and per-page raster preparation narrative above remains an audit history of the earlier design and is not a specification for the current structured Payment Sheet palette.

**Current validation boundary:** This is code-only draft work. No merge, deployment, Firestore rules or index publication, flags, secrets, production records or settings changes are authorised. The exact Document Register reference layout for compiled authorised documents has not been located in the supplied/current file materials; implementation of that visual layout remains blocked until the reference asset is available. No substitute layout is inferred.
