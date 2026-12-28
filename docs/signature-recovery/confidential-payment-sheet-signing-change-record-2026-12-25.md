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

 feat/payment-sheet-row-authorisation-20261227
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


## Owner direction — Stage 2 replacement workflow (2026-12-27)

This section records the updated owner direction and supersedes the earlier PDF/raster-masking and signer-copy design above for the next implementation stage. The earlier material remains historical evidence of the previous implementation; it is not the target design for this stage.

### Per-signer lifecycle

- Each signer receives the existing IRPA email-link e-signature request. Reuse the existing email-link signing/token/session and mail-delivery path; do not add a payment-specific OTP/code dispatch flow.
- Track each assigned signer row independently through `SENT` → `SIGNED` → `AUTHORISED` or `REJECTED`.
- The AUTHORISER decides which signer rows are included in the authorisation decision. A rejection must carry a recorded reason. Unsigned, rejected, flagged or otherwise ineligible rows must not be represented as authorised.
- Preserve row isolation, requester notification, evidence hashes, immutable audit history, existing non-payment email-link signing, and TRIAL/ACTUAL separation. A requester may also be one of the signers.
- This is a supporting-document and authorisation workflow. It does not execute, initiate, or confirm a bank/mobile-money transaction and must not introduce a paid/disbursement state or payment-execution controls.

### Authorising authority and separation of duties

- The Executive Director is the default institutional AUTHORISER and is vested with delegation powers.
- Do not encode a separate list of job-title or post qualifications for AUTHORISER eligibility in application code. Resolve the current office-holder and any delegation from the existing institutional authority records at decision time.
- No person may authorise a payment sheet or request that they initiated. When the Executive Director is the initiator, the decision must be made by a validly delegated alternate; the ED must not self-authorise.
- Delegation must be attributable, current, effective for the relevant request, revocable, and auditable. A missing, expired, revoked, or out-of-scope delegation fails closed.
- The ED may view the full payment sheet but does not create payment documents. The Director of Internal Oversight remains read/comment-only. Authorised documents are routed to the Implementer and Finance.

### Compiled authorised document

- Compile only signer rows that have been signed and authorised; preserve row-level decision, decision-maker, timestamp, and rejection reason in the audit trail.
- Apply the IRPA Document Register layout supplied for the authorised-document output. Do not invent or substitute a different register design if the approved layout reference is unavailable.
- Preserve the existing distinction between the full requester/owner view, ED oversight view, DIO read/comment view, and the Finance-specific output.

### Required verification

- Cover simultaneous and partial signing, per-row AUTHORISED/REJECTED decisions, required rejection reason, no self-authorisation, ED delegation, expired/revoked delegation, requester-as-signer, and fail-closed authority resolution.
- Verify that existing email-link signing remains the dispatch path and no OTP/code dispatch is added.
- Verify that unsigned, rejected, flagged, or duplicate rows cannot enter the authorised compiled output.
- Run payment Gateway, signature email-link contract, signer/requester browser and portal-protection checks. Preserve all unrelated portal tests and do not weaken any test.

### Scope boundary

Stage 2 is draft-only. No merge, deployment, Firestore Rules or index publication, production data change, flag or secret change is authorised by this entry. The existing payment/signature scope and its mandatory protection gates remain in force.


## Stage 2 implementation status — 2026-12-27

Implementation is in draft PR [#1646](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1646), based on main `23ad0b0bc9a72f85080205c1ceeacf5276ff86e2`. The implementation snapshot before this progress-note commit was `e941f2c9df13d5b20906be342d37f132fd5c2edd`.

### Implemented in the draft

- The confidential Signature Portal palette now exposes the structured Payment Sheet workflow only. The prior PDF/raster-masking palette is no longer mounted in the Signature Portal; ordinary NORMAL document upload/signing remains available.
- The prior Gateway `POST /api/payment-sheets/prepare` PDF/raster preparation endpoint now fails closed with HTTP 410 (`PAYMENT_SHEET_LEGACY_MASKING_RETIRED`). Existing stored records are not migrated, deleted or rewritten.
- The structured workflow dispatches signer invitations through the existing IRPA email-link request path. No payment-specific OTP or code dispatch was introduced.
- The per-signer row state is `SENT`, `SIGNED`, then `AUTHORISED` or `REJECTED`. Partial signing/decision state is preserved when another signer row is still outstanding. An authorised/rejected row is terminal; a rejection requires a reason.
- The Gateway resolves the current ED from Employee Register and resolves an alternate only from an active, effective, unrevoked ED-issued APPROVER delegation in `approverDelegations`, scoped to Finance/Both and Payment Sheet. Current appointment mismatch and Board Secretary-only appointments fail closed; the implementation does not add a separate job-title qualification list.
- Requester/document-owner self-authorisation is blocked. The signed PDF bytes are re-read and SHA-256 checked immediately before a row decision. The authorisation event records actor UID, role/capacity, ED UID, delegation ID, time, signed hash and rejection reason.
- The authorisation inbox and requester row-status view are mounted in the Signature Portal. ED full-sheet read access and DIO read/comment separation remain enforced. Structured sheets cannot transition to `PAID` or represent payment execution.
- Stage 2 resolver, row-decision, route, email-link, lifecycle, ED/DIO access and superseded-route regression coverage has been added or updated. The Signature Portal protection and lock-test registries include the Stage 2 files.

### Not completed — owner material required

The final compiled authorised document has not been produced because the exact IRPA Document Register layout supplied by the owner is not present in the accessible conversation/library or repository references reviewed for this stage. The schema fields for a read-only Document Register are not a substitute for its approved visual/layout template, and no alternative has been invented.

The Implementer and Finance delivery mapping/recipient records have also not been located in the Stage 2 source material. No recipient, email address, routing group or Finance attendant is hard-coded or inferred. Therefore final Document Register compilation and delivery to Implementer/Finance remain blocked.

### Validation and release boundary

At the time of this note, the current PR remains open and draft-only. The full GitHub Actions matrix for the latest code head has not yet returned completed results; earlier-head failures were identified and corrected in the draft (a test storage-adapter mismatch and an obsolete `RESIGN_REQUIRED` expectation after successful re-invitation). Do not treat those earlier runs as passing evidence for the current head. Production promotion, staging deployment, rules/index publication, flags, secrets and production data have not been changed.


## Stage 2 follow-up — delegation, authorised compilation and current validation (2026-12-27)

The draft branch was advanced beyond the previous progress note. Immediately before this note update, PR #1646 was at head `6a9c19a796bc3dfe67f98e56f625c5d00cbb2785` (base remains `23ad0b0bc9a72f85080205c1ceeacf5276ff86e2`).

### Delegation creation path

The existing ED-only Approver Authorisation manager now supports a dedicated `PAYMENT_SHEET` scope:
- Only an `APPROVER` grant under Finance or Both is accepted. A Payment Sheet INITIATOR grant and non-Finance portal scope are rejected.
- The picker for an exact Payment-Sheet-only grant lists active employees with a current Employee Register appointment, except Board Secretary-only appointments. No additional post-title qualification list is encoded for this specific ED-authorised scope.
- The Payment Sheet picker is separate from the existing Finance approver picker. The existing finance approver title rules, Procurement / Purchase Order separation of duties and all non-Payment-Sheet grant eligibility remain unchanged.
- The Payment Sheet resolver still rechecks the current ED UID, the alternate's active current appointment, the ED-issued grant, effective dates, Finance/Both scope, Payment Sheet document scope and revocation/status at decision time.
- Dedicated tests cover a current Programme Officer as an ED-selected Payment-Sheet-only alternate, non-Payment-Sheet Finance grant refusal for the same appointment, Board Secretary exclusion, wrong portal and Initiator denial.

### Authorised compilation and bank details

- The structured compiled PDF is rebuilt when row decisions are recorded. For Stage 2, the PDF builder stamps only rows with `AUTHORISED` status; signed-but-pending and rejected rows are excluded.
- The record stores the included authorised signer IDs and the compiled PDF SHA-256. The Gateway returns the compiled PDF only after hash verification.
- Finance output also filters to AUTHORISED rows for structured sheets. Structured sheets still cannot enter a `PAID` or payment-execution state.
- Existing bank-directory assistance remains: bank suggestions can populate SWIFT/BIC, format and country mismatches are warned, manual checking/entry is allowed, and SWIFT/BIC remains optional. Existing required bank name, account-holder name and account number validations remain.
- This is not yet the final Document Register package. The exact approved Document Register layout is not available in the repository or accessible supplied references, and the owner has expressly prohibited substituting an invented format.

### Current validation evidence

- The current PR remains an open draft, not merged.
- The latest reported workflow on the head before this note was `Signature Portal Migration Build Test` run `52152007454`, still pending with no job result available. No current-head PR check set was returned by GitHub at that point; therefore the latest code has not been proven green.
- An earlier ancestor run on `02c0e31e4dcf857d60d1ef7c4dfb0121ef0bf45a` reported 1,421 passed, 2 skipped and 2 failed in the Signature Portal Migration Build Test. Both failures were attributable to Stage 2 test expectations/adapters and were corrected in later draft commits (Gateway test storage adapter signature and the re-invitation state expectation). Those fixes have not yet received a completed current-head rerun.
- No merge, deploy, staging publish, Firestore Rules/index publication, production flag/secret change or production data mutation has been performed.

### Remaining blockers

1. Supply the exact approved IRPA Document Register layout for the final authorised output.
2. Supply the authoritative Implementer and Finance delivery-recipient mapping (records/UIDs or approved routing groups). No recipient has been guessed or hard-coded.
3. Complete the current-head focused CI, Signature Portal migration, email-link, Gateway security and portal-protection checks before declaring Stage 2 validation complete.
 main
