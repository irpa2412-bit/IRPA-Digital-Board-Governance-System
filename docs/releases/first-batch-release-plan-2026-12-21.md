# IRPA-DBGS first-batch release and repair plan

**Plan date:** 21 December 2026  
**Release posture:** controlled batch; merge and deploy only after every required check for the relevant PR is green and the production preflight matches the exact commit.

## First-batch scope

This batch brings the institutional controlled-document forms and their issuance lifecycle into the same release gate as document recovery, deletion safeguards, and completed-document stamp placement. The form release is not complete merely because a form opens: each type must pass role/authority, workflow, persistence, archive, PDF/QR, and audit checks.

### System forms — include in first-batch release

The visible Documents Portal / associated department workflow must account for these 13 entries:

1. **Procurement Request** — initiates procurement; authorization remains required.
2. **Request for Quotation (RFQ)** — routes to the Procurement Portal and retains the originating request reference.
3. **Purchase Order** — issued only after the required authorization and by an authorized Procurement/Finance/DIO authority.
4. **Goods/Services Received Note (GRN)** — records delivery/inspection against the Purchase Order.
5. **Delivery Note** — records dispatch/receipt, item condition and inspection.
6. **Payment Voucher** — finance preparation, review and approval; preserve the finance workbook/PDF layout contract.
7. **Donor Invoice / Fund Request** — display exactly **INVOICE** where this is the owner-approved alias; preserve the existing internal document type/UID and reference sequence.
8. **Cash Receipt** — direct issue by ED, DIO or DFA; no request/approval prerequisite and no IRPA stamp requirement; QR verification remains authoritative.
9. **Invoice** — the separate invoice workflow must remain distinct from the donor fund-request alias and must use the approved bank particulars, TIN, UID, QR and donor delivery path.
10. **Expense Claim / Travel Authorisation** — claimant, purpose, destination, travel dates, amount and authorization trail.
11. **Petty Cash Imprest Voucher** — custodian, amount, purpose, retirement date and approval trail.
12. **Donor Financial Report** — reporting period, donor/project, currency and preparer/reviewer/approval details.
13. **Document Register** — read-only register/inbox; it is not an issuance form.

**Form-wide release acceptance:** each applicable form exposes its type-specific fields, review/departmental additions, preparer/reviewer/authorisation blocks, role/authority constraints, validation, UID, amount-in-words for TZS/USD, letterhead, PDF output, QR verification, archive/register appearance and audit history. Voiding requires a reason; no document deletion is introduced. Where Finance uses the Excel-format final document, the PDF must preserve the corresponding Excel layout. Donor-facing forms must retain the external delivery/signing pathway and recipient-specific controls.

### Release PR register

| Priority | PR | Workstream | Release position / required action |
|---|---:|---|---|
| P0 | #1485 | Personal-copy-only recovery | Merged at `243f43a004871c8a27c3e0088adca5818e878d3a`; production Gateway run #50834258252 and frontend run #50834258622 succeeded. It does not automatically restore historical records; owners must recover verified completed documents individually. |
| P0 | #1487 | Email-link e-signature pathway replacement | Open. Consolidates #1472 reusable V2 lifecycle, #1473 owner-first Gateway session entry, and #1479 signer-initiated revocation/recovery. New envelopes use V2; existing legacy envelopes retain their original token path. Required signing, Gateway, E2E, security and browser checks are pending. |
| P0 | #1486 | ED completed-document stamp pathway + Signature Pathway Self-Test resource-safety repair | Open, branch synchronised with current main including #1480. ED-only completed-document selector, verified-original preview/drag placement and immutable stamped-version path are implemented. Self-test now pages 20 at a time, runs sequentially with 15s/document and 60s/page limits, renders only first PDF page, supports cancellation and validates/sanitises Gateway responses. CI still running; no merge or deploy until all required tests pass. |
| P0 | #1480 | Documents Portal storage manager / delete safeguards | Merged at `a3144db0d250411e242aba450056d64e80bf2537`; Gateway run #50854656711 deployed Worker `76a0e7e0-991d-42d6-8df3-670b9fd5c7f8` and verified live health at the exact commit; frontend run #50854656599 deployed Worker `b3270afd-1e18-4c23-8fa3-07d70a3e7323` and verified endpoint/build health. Production health remains V2 disabled, issuance enabled, governance enforcement false; data canary skipped due Firestore RESOURCE_EXHAUSTED. |
| P0 | #1451 | Cash Receipt lifecycle emulator tests | Open. Fix the failed Firestore-emulator and authenticated-browser checks; this is a release gate for Cash Receipt. |
| P0 | #1471 | Document approval routing / Finance loan declarations | Open. Fix the failing browser, Gateway, readability and document regression checks; retain approved authority routing. |
| P0 | #1467 | External form delivery + INVOICE display alias | Open. Fix all failing build, Gateway, finance-security, browser and integrity checks; validate the Durable Object binding/configuration in non-production before production. |
| P0 | #1470 | Controlled upload Documents category | Synchronized to main commit `a3144db0d250411e242aba450056d64e80bf2537`, with explicit seven-owner 72-hour scope renewal for shared `ControlledDocumentUpload`. Head `e5a7989d1a91bc7a595bc162ca3f3ed1efee6a49`; 17 checks successful, authenticated browser and Signature security regression still running. Merge only if these finish green. |
| P1 | #1439 | System-wide form governance V4.1 | Merged at `ba3fe08d4a5d6cdfe6db4abc3e0f6eeecd6daf4c` after its docs build check passed. |
| P1 | #1483 | Profile storage manager variant | Open, currently failing and behind. Reconcile its overlapping profile-storage changes against #1480; do not release duplicate implementations. |
| P1 | #1475 | Owner control of personal signing copies | Open, browser regression failed. Repair and re-run the authenticated browser and owner-scope tests. |
| P1 | #1479 | Revoked email-signing link recovery | Open, behind current main. Sync and rerun signer-session, revocation, browser and Gateway checks. |
| P1 | #1472 | Reusable email-link e-signature | Open, behind with failed checks. Reconcile with #1473 and #1479; preserve signer identity, tokens, sessions, invitations and completed records. |
| P1 | #1473 | Owner signing-session entry route | Open, merge-conflicted/dirty with failed checks. Resolve only after review against current signing route and session behavior. |
| P1 | #1474 | Remove deep Drive folder lookup | Open, behind with multiple failed checks. Keep read-only ownership/authorization and profile access tests mandatory. |

The PR register is an execution queue, not authority to bypass a red check. PRs with overlapping implementations must be consolidated or explicitly superseded before merge; do not merge both variants just to clear the queue.

## Shared Signature Pathway repair window

The owner explicitly authorised renewal of expired portal repair spans on 21 December 2026. The current branch records the shared self-test resource-safety scope across the seven owning portals with a 72-hour window ending **24 December 2026, 16:59:26 UTC**. Every affected portal's own lock tests remain required. This authorization does not alter production authority, Firestore permissions, secrets, signing semantics, or deployment gates.

## Signature Pathway Self-Test acceptance

- Read no more than 20 document records per cursor page, ordered by canonical Firestore document ID.
- Process one document at a time; maximum 15 seconds per document and 60 seconds per page.
- Render only PDF page 1 at reduced canvas dimensions; destroy PDF.js resources and release canvas memory.
- Support cancellation; do not start queued documents after cancellation/timeout and label them **NOT RUN**.
- Reject redirects, oversized/non-JSON responses, malformed base64/PDFs and document-ID mismatches.
- Sanitize displayed errors. Do not display bearer tokens, raw payloads, secret values or private response bodies.
- Keep the diagnostic strictly read-only. It must not repair or mutate Firestore documents, Drive files, signing envelopes, hashes, certificates, archives or recipient copies.
- Keep Drive token-refresh health as a separate explicit operator action.

## ED completed-document stamp acceptance

- Administrative Profiles exposes the saved ED stamp and a separate completed-document pathway only under a verified Executive Director access-authority session.
- Gateway revalidates ED authority and the active ED authority session; Board Secretary and non-ED sessions are denied.
- The list excludes trial/fixture/incomplete envelopes and includes only ACTUAL completed envelopes with all required signers signed and completion references present.
- Opening a document re-verifies the canonical signing seal and original PDF SHA-256. The visual placement canvas is based on the read-only original.
- ED can select page and drag/fine-tune position, size, rotation and opacity, preview, and then apply.
- Applying writes a separate immutable stamped version, owner My Documents record, and audit event. Original signed PDF, signatures, hash, envelope, signer evidence and audit trail remain preserved.
- The saved stamp image is accessed via the ED profile pathway; the general electronic-stamp feature switch is not enabled by this UI work.

## Recovery and deletion acceptance

- “Recover to My Documents” uses the personal-copy-only Gateway operation and must not trigger email delivery retries.
- Recovered PDFs must be completed documents with validated owner, signing trail, final hash and SHA-256 read-back. Do not assume all historic records have been restored simply because the button is present.
- Remove/hide/delete controls must not hard-delete authoritative Drive files or signing records. Preserve audit records; use restore/unhide only for individually verified records, otherwise recover from an approved retained copy.
- No bulk restoration, bulk unhide, hard delete, or uncontrolled data migration.

## Deployment sequence

1. Bring each first-batch PR to the same main base and resolve overlapping changes.
2. Run targeted unit/contract/security tests, all seven portal protection lock tests, authenticated browser tests, full build, integrity/readability and dependency checks.
3. Merge only PRs with all applicable required checks green.
4. Deploy the narrow Gateway/frontend changes to staging first; verify authority, health, flags and exact deployed commits.
5. Run production preflight and release only the approved frontend/Gateway artifacts. Do not deploy Firestore rules, change secrets/bindings, or turn governance flags on unless a separate reviewed diff explicitly requires it and has the correct approval.
6. Record production run IDs, commit SHA, Worker version, frontend build identity, health response and post-deploy smoke evidence.

## Current release limitations

A merged PR is not proof of production deployment. A completed UI pathway is not proof that historic documents have been recovered. Red, pending or skipped required checks are not treated as successful. Where a PR is behind, conflicted, or overlaps another PR, it must be reconciled before release.
