# Confidential Payment Sheet Signing — repair change record

Date: 2026-12-25
Owner approval: explicit approval in the active conversation for a 72-hour Signature Portal repair window and one draft PR.
Approved scope: payment-only PDF workflow; preserve all existing non-payment signing behavior.

## Security contract

- Payment sheet is an explicit document type; payment-specific masking is not applied to other documents.
- The payer sets amount, currency and payment method. Signer input is restricted to particulars only where the payer selects signer entry.
- Signer copies must be irreversibly flattened and contain only marked shared regions plus that signer's row/signature region. No source-PDF fallback is allowed.
- Original and signer-copy SHA-256 values are bound in the workflow record.
- Payment particulars are AES-256-GCM encrypted with envelope/signer/version associated data. Plaintext is never persisted to metadata.
- Mobile verification records the payer/actor and timestamp; mobile rows are not payable without verification.
- A particulars change clears verification and requires re-signing after a prior signature.
- Parallel invitation and per-row state are required. Payment marking is idempotent and limited to signed, confirmed, unflagged rows.
- Full-sheet visibility: requester, document owner, Executive Director and Director Internal Oversight; DIO is read-only with append-only comments. Finance users receive the separate Finance payment PDF only when explicitly authorised.
- Existing signing routes, tokens, ordering, PDF generation and records remain unchanged for non-payment documents.

## Implementation status

This PR introduces the isolated payment-sheet security domain and encryption/payment policy primitives. It now includes a requester-browser mask palette: the requester marks the five required shared regions plus each signer's own row and signature field. For each signer, the browser builds a new PDF from a black canvas and copies only allowed pixel rectangles; the source PDF is never embedded. The result is PNG-image-only PDF pages with no text layer, attachments or populated document metadata. SHA-256 is calculated for each copy. Dispatch readiness is withheld until every signer copy is previewed and individually approved by the requester. Synthetic tests cover required region completeness and per-signer pixel isolation.

**Remaining integration gate:** the browser-side rasterisation and requester preview are implemented in the palette, but Gateway validation, durable hash binding/storage, authenticated create/invite/view/sign routes, requester notifications, and the final payment-specific signing lifecycle are not yet integrated. The current stage does not dispatch invitations. No PDF overlay rectangles or source-PDF fallback are used.

**Encryption secret required:** Cloudflare secret IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY, base64url encoding of exactly 32 random bytes. The value must be created in the Cloudflare secret store and must never be committed, logged or pasted into chat. Without it, particulars writes fail closed.

## Validation and limitations

- Unit tests use synthetic names, amounts, account details and PDF byte fixtures only. `tests/payment-sheet-raster.test.mjs` verifies that every shared region and each signer row/signature are required, and that a signer's output canvas is black-filled before only shared plus that signer's own regions are copied.
- No live signer invitation, real document, production record, rules publication, feature flag, merge or deployment is part of this PR.
- Before release, complete Gateway-side image-only PDF validation and hash binding/storage; authenticated create/invite/view/sign routes; immediate requester notifications; payer terms and encrypted particulars; row-level concurrency; requester compilation; separate Finance PDF; role/access checks; signature stamping; payment idempotency; phone-screen and 60-second tests; and all relevant portal lock tests.
- One consolidated test-failure register remains authoritative.
