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

## Integration gates

Stage 2 invitation and signing routes, requester notifications, payer particulars workflow, Finance PDF and role access remain outside Stage 1. No invitation is sent by this workspace. Preserve all non-payment signing behavior.

**Encryption secret required later:** Cloudflare secret IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY, base64url encoding of exactly 32 random bytes. Do not create or set it until the implementation is release-ready; then provide a non-printing generation/set procedure that preserves any existing value, includes backup and rotation guidance, and seek owner approval first.

## Validation and limitations

- Unit tests use synthetic names, amounts, account details and PDF byte fixtures only. `tests/payment-sheet-raster.test.mjs` verifies that every shared region and each signer row/signature are required, and that a signer's output canvas is black-filled before only shared plus that signer's own regions are copied.
- No live signer invitation, real document, production record, rules publication, feature flag, merge or deployment is part of this PR.
- Before release, complete Gateway-side image-only PDF validation and hash binding/storage; authenticated create/invite/view/sign routes; immediate requester notifications; payer terms and encrypted particulars; row-level concurrency; requester compilation; separate Finance PDF; role/access checks; signature stamping; payment idempotency; phone-screen and 60-second tests; and all relevant portal lock tests.
- One consolidated test-failure register remains authoritative.
