# Trial inventory — read-only Gateway export and local review page

Status: proposal only. No route or inventory data is implemented by this document. Feature flag remains OFF until a separate owner-approved D44 read-only access gate.

## Existing route assessment

The current Gateway router has no general archive metadata-list/export endpoint. The existing routes include archive provisioning and specific archive retrieval, plus `GET /api/signature-workflow/list`; that signature workflow list is not a Drive folder/file inventory. Archive route dispatch is in `drive-gateway/src/index.js` around lines 1087–1148.

## Proposed minimal read-only API

- Method/path: `GET /api/admin/trial-inventory/metadata-export`.
- Feature flag: `TRIAL_INVENTORY_EXPORT_ENABLED`, default absent/false. Return 404 unless exactly enabled.
- Authentication: Firebase-authenticated, verified **primary Administrator/Owner profile only**, using the existing Gateway access-authority session. Fail closed if the current Employee/Admin Register cannot prove that exact profile. Executive Director, Board Secretary, ordinary staff, and external recipients are denied.
- Pagination: stable cursor pagination, 20 metadata rows per page. Return `nextPageToken`; never materialise an unbounded inventory in one response.
- Scope: traverse only the configured IRPA Drive root selected by the corrected root lookup. Include folders and files, including trashed/shared metadata where the Drive API and authorised identity support it. Each row carries its direct parent ID and computed folder path/depth.
- Drive fields: opaque file ID, name, MIME type, parent IDs, created/modified timestamps, trashed/shared flags, web-view link, and only whitelisted governance description fields. No `alt=media`, file bytes, thumbnails, content extraction, email addresses, or personal UID values.
- Record links: read only the minimum non-audit business-record metadata needed to match a Drive file/folder to its document/register record and establish ACTUAL references, signed/authorised/archived status, and holds. Use explicit collection/field allowlists. Do not read or enumerate audit events, approval ledgers, or `staffFormWorkflowAudit`. If a reference/hold source cannot be proven, mark the item REVIEW; never infer SAFE-TO-DELETE from missing data.
- No writes: no create, update, move, rename, trash, delete, or mutation of any Firestore/Drive record.

The response is metadata only. A route invocation must be separately authorised through D44 before the flag is enabled or the export is run.

## Local-only review page

A self-contained HTML page in the repository will accept a JSON export file chosen by the owner with a local file picker. It will parse the file in browser memory only and provide search, class/type filters, folder path/depth, evidence and reason columns, checkboxes only for SAFE-TO-DELETE candidates, and a copy-checked-IDs control.

The page must:
- make no network requests and load no external assets;
- never upload the selected file or send rows to the Gateway;
- use no localStorage/sessionStorage/IndexedDB;
- never write inventory rows into the repository;
- offer a locally generated CSV download only;
- start with no item checked;
- classify any uncertain row as REVIEW and any signed, authorised, archived, held, or ACTUAL-referenced row as PROTECTED;
- never perform deletion or folder movement.

The owner downloads the metadata JSON separately, opens the local HTML page, selects that JSON file on their device, reviews it, and may save the generated CSV locally. The JSON/CSV remain on the owner's device and are never committed.

## Folder safety

A folder may be SAFE-TO-DELETE only when every descendant is positively proven TRIAL and has no ACTUAL reference, signature, authorisation, archive/retention hold, or linked record. A non-empty folder is never directly trashed/deleted. The separate D52 v1.2 lift-then-remove procedure and D44 gates remain mandatory.

## Acceptance tests (synthetic fixtures only)

1. Flag OFF returns 404 and performs no Drive/Firestore reads.
2. Unauthenticated, ED, Board Secretary, and ordinary staff callers are denied.
3. Only the verified primary Administrator/Owner profile can read metadata.
4. Pagination is stable and bounded to 20 rows.
5. Folder parent/path/depth are correct for nested and shared fixtures.
6. Trashed and shared metadata are included only where supported and authorised.
7. No content/media endpoint is called and no file bytes are returned.
8. ACTUAL references, signed/authorised/archived flags, and holds protect an item.
9. Unknown provenance/reference/hold state is REVIEW, never SAFE-TO-DELETE.
10. Audit records, approval ledger, and `staffFormWorkflowAudit` are never queried.
11. The HTML page makes zero network requests, never uploads, and never persists selected rows.
12. No test fixture contains real Drive rows, personal emails, or production identifiers.

## Explicitly out of scope

No deletion, move, rename, archive migration, folder creation, production login, production E2E, Firestore rules change, flag enablement, or live inventory read. This PR is a design proposal only.

## Existing diagnostic route distinction

The Gateway does have `GET /api/system/diagnostics` in `drive-gateway/src/index.js:1122`, implemented at lines 2146–2165. It requires a Firebase-authenticated Administrator profile. It reports worker/configuration diagnostics and a Firestore self-read; it does **not** resolve or return the configured Drive archive-root folder ID, parent ID, or depth. It is not a folder inventory route and should not be repurposed for this task because its response includes broad environment-binding metadata. The proposed trial inventory export remains a separate, flag-OFF, metadata-only route.
