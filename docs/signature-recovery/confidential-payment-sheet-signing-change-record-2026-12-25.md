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

This PR introduces the isolated payment-sheet security domain, encryption primitives, payer-term immutability checks, mobile verification rules, payment eligibility/idempotency checks, signer-copy hash checks, and fail-closed masking contract with synthetic tests.

**Critical integration gate:** the repository does not currently expose a proven raster-level PDF redaction/flattening adapter. The new copy builder refuses to dispatch unless an adapter proves irreversible, sourceContentRemoved and maskedAllUnmarked. It must not be replaced with PDF overlay rectangles or a source-PDF fallback.

**Encryption secret required:** Cloudflare secret IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY, base64url encoding of exactly 32 random bytes. The value must be created in the Cloudflare secret store and must never be committed, logged or pasted into chat. Without it, particulars writes fail closed.

## Validation and limitations

- Unit tests use synthetic names, amounts, account details and PDF byte fixtures only.
- No live signer invitation, real document, production record, rules publication, feature flag, merge or deployment is part of this PR.
- Before release, complete the rasterizer integration, authenticated route integration, requester/owner/ED/DIO/Finance authorization, signature stamping and final PDF compilation, invitation delivery, per-row concurrency, payment ledger idempotency, UI palette integration, and all relevant portal lock tests.
- One consolidated test-failure register remains authoritative.
