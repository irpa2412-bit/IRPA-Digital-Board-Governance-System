# Shared documents pathway rebuild

**Owner authorization:** 2026-12-06. This document governs the additive rebuild. It does not authorize changing Firestore rules, auth middleware, deployed environment values, existing document/envelope/Drive records, or the protected Court envelope `IRPA-ENV-2026-54530056`.

## Non-destructive migration contract

- Build a new Cloudflare Worker module and one shared React upload component alongside the existing pathway.
- Route each portal through the new module only when that portal's explicit feature switch is enabled. If disabled, route to the existing implementation without changing its inputs or data.
- Preserve every existing collection and field name. Read both legacy and V2 record shapes; add fields only.
- Do not alter Firebase Authentication, authorization middleware, Firestore rules, production/staging environment values, or existing portal policy.
- Never delete, replace, or overwrite an existing document record, envelope, Drive file, or record. Never compensate a failed upload by deleting a Drive object.
- Use only existing Worker secret bindings for Drive credentials. Keep subrequests within Cloudflare Workers limits.

## Identity and policy

Use the same authenticated identity resolver as the Worker auth middleware. Supported identity classes are active Administrator, active member, active employee, and active personal `signatureProfile` owner. Category policy remains enforced server-side:
- Restricted: existing Restricted permission / Administrator policy.
- Administrator: existing Administrator document permission.
- Finance: existing Finance role/department policy.
- Procurement: existing Procurement role/department policy.
- Research Archive: existing Research role/department policy.
- An active personal profile owner may upload ordinary categories only; it does not grant category-specific authority.

## Canonical upload transaction

1. Authenticate and resolve identity; apply category policy.
2. Validate extension, declared MIME, detected content type, and size.
3. Calculate SHA-256 over the exact input bytes.
4. Create a new, collision-safe document record with `status: "uploading"`, `uploadRequestId`, `sha256`, `fixture` and environment metadata. Never overwrite an existing record.
5. Store the object in Drive using existing secret bindings.
6. Read the stored object back and verify exact byte length and SHA-256.
7. Mark the new record `status: "stored"` and append the audit event.
8. If any step after Drive storage fails, retain the Drive object and record; mark the record `status: "uploadFailed"` with a stable error code and request ID. Preserve partial objects and permit an idempotent retry. Duplicate hashes produce a warning only; no object is deleted.

A visible shared result screen must show success/failure, error code, request ID, and retry state. "Stored" is returned only after byte and hash read-back verification.

## Shared module contract

- Worker: one upload service owns validation, identity/policy enforcement, SHA-256, additive record creation/update, Drive write/read-back verification, failure state, duplicate warning, audit, and signature hand-off.
- Frontend: one shared upload component owns file selection, metadata, progress, duplicate warning, error/success display, retry, and optional "Send to Signature" hand-off. Portal-specific configuration supplies category and metadata; it must not implement a separate upload transaction.
- Every portal switch defaults OFF. Legacy routes remain automatic fallback until that portal's new pathway passes CI, protected deployment, cross-portal regression, and fixture-only production canary.

## Required tests

- Emulator and Cloudflare Worker contract tests.
- Role × category authorization matrix, including ordinary profile-owner upload and denials for Restricted, Administrator, Finance, Procurement, and Research categories without the corresponding authority.
- Failures before record creation, during Drive upload, after Drive write, on read-back, during record update, and during audit. Assert that no test path deletes or overwrites a Drive object or existing record.
- Duplicate hash warning, idempotent retry, and request-ID/error-code propagation.
- CI module-load check for every Worker module and frontend bundle build.
- Playwright upload, list, open, download, and send-to-signature for each portal.
- Production canary only with the additive fixture account `zz-test-profile-owner`; fixture account/profile and each document use `fixture: true`, `recordOrigin: "TRIAL"`, and filenames `ZZ-TEST-DOC-<date>`. Fixture records must be excluded from operational counts. No real recipient or email is used.

## Portal rollout — one PR per portal

| Order | Portal scope | Switch | Release gate |
|---:|---|---|---|
| 1 | Document Lifecycle / Policies / Research Archive | `VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS` / `IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS` | Full matrix, Playwright, fixture canary, fallback retained |
| 2 | Controlled Documents | `*_CONTROLLED_DOCUMENTS` | Same |
| 3 | Meeting Portal attachments | `*_MEETING_ATTACHMENTS` | Same |
| 4 | Signature Portal upload | `*_SIGNATURE_UPLOAD` | Same; signature hand-off contract |
| 5 | Finance and Procurement | `*_FINANCE_PROCUREMENT` | Same; category matrix |
| 6 | Communication/Media and Website Studio | `*_COMMUNICATION_MEDIA` | Same; media-specific MIME policy |
| 7 | Grant Intelligence, invitations, Authorisation/Approval, Retrieval Vault, and remaining pathways | Separate switch per portal | Separate PR and same gates per portal |

## Deployment and rollback evidence

Before and after each protected deployment, record the frontend Worker version ID and Drive Gateway Worker version ID. A production canary failure must trigger the protected rollback to the immediately preceding code version. Rollback is code-only: never delete or rewrite documents, envelopes, Drive objects, or records. Do not alter environment switches as part of this rebuild.

## Protected exclusions

- No Firestore rules changes are included. Any proposed rules diff requires separate owner approval in chat before it is applied.
- Do not access or mutate Court envelope `IRPA-ENV-2026-54530056` or its pending signer.
- Park GIS PR #1077 until this document pathway is verified.
- No PR merges, deployments, or switch activation until all required CI checks and protected approvals pass.
