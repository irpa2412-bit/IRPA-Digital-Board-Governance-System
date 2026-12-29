# Feature Module Contracts

Feature modules are isolated behind their own server-side flags. A module flag is **OFF unless explicitly configured as `"true"`**. When OFF, the dispatcher returns HTTP 404 and does not construct a module context.

The dispatcher creates one context only after a module's flag is enabled. It wraps Firestore and storage with module-specific allow-lists. Modules receive `(request, context)`, not the Gateway environment or unrestricted Gateway helpers. The context intentionally has no storage deletion operation and no Firestore delete operation.

## word-signing

- Route prefix: `/api/word-signing`
- Flag: `WORD_SIGNING_MODULE_ENABLED`
- Firestore collections:
  - `wordSigning_envelopes` — read, list, create, update
  - `wordSigning_versions` — read, list, create, update
  - `wordSigning_audit` — read, list, create, update
- Storage paths:
  - Write: `word-signing/versions/*`
  - Read: `word-signing/versions/*`
- Capabilities:
  - `authenticate(request)`: existing Gateway Firebase token verification and activated-user check.
  - `verifyExecutiveDirector(user)`: existing Gateway member/employee authority resolver, available for workflows that require ED authority.
  - `firestore`: collection-limited read/list/create/update only for the three declared `wordSigning_*` collections.
  - `storage.put`: write version objects only under `word-signing/versions/`.
  - `audit.write`: append/update through the existing Gateway Firestore writer to the module-declared audit collection.
  - `mailer.sendInvitation`: existing Gateway invitation mailer.
  - `clock()` and `id()`: Gateway runtime date and cryptographic UUID helpers.
- Explicitly not granted: Firestore access to undeclared collections, storage reads, storage deletion, Firestore deletion, direct environment access, secrets, or arbitrary Gateway routes.

## electronic-stamp

- Route prefix: `/api/electronic-stamp`
- Flag: `ELECTRONIC_STAMP_MODULE_ENABLED` (remains OFF until separately approved).
- Firestore collections:
  - `stampVersions_envelopes` — read, list, create, update
  - `stampVersions_versions` — read, list, create, update
  - `stampVersions_audit` — read, list, create, update; audit events are created through the Gateway audit capability.
- Storage paths:
  - Read and write: `electronic-stamp/versions/*` only. Read is used for immediate SHA-256 read-back verification.
  - The module has no direct storage path for the Executive Director stamp image; `stampImages.readEnabled` returns the verified enabled ink image through a dedicated Gateway capability.
- Capabilities:
  - `authenticate(request)`: existing Gateway Firebase token verification and activated-user check.
  - `verifyExecutiveDirector(user)`: existing active-identity check plus the corrected Gateway authority resolver; every module route is ED-only and fails closed.
  - `signedDocuments.readCompletedPdf(envelopeId, user)`: read-only; verifies the canonical signature envelope, completed signer chain, final SHA-256, owner, and rejects TRIAL/TEST fixtures before returning PDF bytes.
  - `stampImages.readEnabled(user)`: read-only; returns only the enabled Executive Director ink derivative after SHA-256 verification.
  - `myDocuments.createStampedVersionRecord(record, user)`: create-only dedicated capability; re-verifies the canonical envelope and owner, blocks TRIAL/TEST, verifies stored bytes by SHA-256 read-back, and creates one deterministic My Documents record per version.
  - `firestore`: collection-limited read/list/create/update for the three declared `stampVersions_*` collections only; no delete.
  - `storage.get(path, id)` and `storage.put(item)`: version-object read/write only under `electronic-stamp/versions/`; no delete.
  - `audit.write`: create-only event in `stampVersions_audit` through the Gateway Firestore writer; deterministic IDs make retries idempotent.
  - `mailer.sendInvitation`: existing Gateway invitation mailer capability; not used by the electronic-stamp router.
  - `clock()` and `id()`: Gateway runtime date and cryptographic UUID helpers.
- Explicitly not granted: storage deletion, Firestore deletion, direct `documents` or `stampAssets` collection access, direct stamp-image storage access, existing PDF email-link signing mutations, arbitrary Gateway routes, direct environment access, or secrets.

## Dispatcher invariants

1. A disabled module returns 404 before calling the context factory.
2. A module receives one frozen, module-scoped context object.
3. A collection outside that module's allow-list throws `FEATURE_MODULE_COLLECTION_FORBIDDEN`.
4. Storage paths are separately allow-listed for reads and writes; a denied path throws `FEATURE_MODULE_STORAGE_FORBIDDEN`.
5. There is no `delete` property on Firestore or storage context objects.
6. A module exception is converted to a response scoped to that module; dispatch falls through unchanged for all unrelated route prefixes.
7. Existing route implementations and route registrations are not modified by this contract.
