# Confidential Payment Sheet Signing — repair change record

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

**Validation status:** the three-signer Gateway route test and phone-size owner/signer browser tests are present. The relevant GitHub Actions jobs are queued, so this record does not claim that the acceptance tests or web build have passed.

**Encryption secret:** the code reads the existing Cloudflare secret `IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY` and fails closed before terms acceptance if it is absent. No secret was created, changed or printed. Do not create or rotate it without separate owner approval.

## Validation and limitations

- Unit tests use synthetic names, amounts, account details and PDF byte fixtures only. `tests/payment-sheet-raster.test.mjs` verifies that every shared region and each signer row/signature are required, and that a signer's output canvas is black-filled before only shared plus that signer's own regions are copied.
- No live signer invitation, real document, production record, rules publication, feature flag, merge or deployment is part of this PR.
- Before release, require the three-signer real-route acceptance test, the owner/signer phone-size browser tests, measured signing duration below 60 seconds, the web build and non-payment signing regressions to pass. Cloudflare Free CPU compliance remains unproven until a representative Workerd/Cloudflare runtime measurement is available; do not infer it from Node timing alone.
- One consolidated test-failure register remains authoritative.

## Signature Portal-only route integration (2026-12-25)

Payment signer and owner collection links use the existing authenticated portal deep-link: `?portal=Signature%20Platform` with exactly one of `paymentSignerToken` or `paymentOwnerSheet`. The existing `SignaturePlatformWithUpload` component resolves that payment-only route and mounts `PaymentSheetSigningPage`; ordinary Signature Portal navigation continues to render the existing workspace. Ambiguous links containing both payment route parameters fail closed. The shared `src/App.jsx` route dispatcher and the shared Gateway/Meeting signing entrypoint are unchanged. Invitation tokens remain link credentials; short-lived session credentials continue to be sent in request headers.
