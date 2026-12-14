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
- Flag: `ELECTRONIC_STAMP_MODULE_ENABLED`
- Firestore collections:
  - `stampVersions_envelopes` — read, list, create, update
  - `stampVersions_versions` — read, list, create, update
  - `stampVersions_audit` — read, list, create, update
- Storage paths:
  - Read: `electronic-stamp/versions/*` and `executive-director-stamp/images/*` (existing Executive Director stamp image objects only; caller must supply the stored object ID)
  - Write: `electronic-stamp/versions/*`
- Capabilities:
  - `authenticate(request)`: existing Gateway Firebase token verification and activated-user check.
  - `verifyExecutiveDirector(user)`: existing corrected Gateway authority resolver; modules must call this for ED-only actions. It is not a local role-policy implementation.
  - `verifyStampSessionAuthority(user, sessionId)`: reads the authenticated UID- and per-session-scoped selection from the already-bound `ESIGN_DO` Durable Object. Its strongly consistent, versioned read/write path is authoritative; stamp authorization fails closed if the record is missing, pending, expired, or unavailable. Every stamp action must require the current session selection to be Executive Director as well as a successful `verifyExecutiveDirector(user)` result.
  - Access-gate selection is registered through `/api/session/access-authority`; changing the selected role invalidates the previous session selection before verifying and storing the new one. No stamp-specific authority selector or substitute role is permitted.
  - `firestore`: collection-limited read/list/create/update only for the three declared `stampVersions_*` collections.
  - `storage.get(path, id)`: read an existing stamp image only when the path is under `executive-director-stamp/assets/`.
  - `storage.put`: write new stamped-version objects only under `electronic-stamp/versions/`.
  - `audit.write`: append/update through the existing Gateway Firestore writer to the canonical `audit` collection.
  - `mailer.sendInvitation`: existing Gateway invitation mailer.
  - `clock()` and `id()`: Gateway runtime date and cryptographic UUID helpers.
- Explicitly not granted: storage deletion, Firestore deletion, writes to the existing Administrative Profiles stamp-image path, access to the legacy `documents` or `stampAudit` collections, direct environment access, secrets, or arbitrary Gateway routes.

## Dispatcher invariants

1. A disabled module returns 404 before calling the context factory.
2. A module receives one frozen, module-scoped context object.
3. A collection outside that module's allow-list throws `FEATURE_MODULE_COLLECTION_FORBIDDEN`.
4. Storage paths are separately allow-listed for reads and writes; a denied path throws `FEATURE_MODULE_STORAGE_FORBIDDEN`.
5. There is no `delete` property on Firestore or storage context objects.
6. A module exception is converted to a response scoped to that module; dispatch falls through unchanged for all unrelated route prefixes.
7. Existing route implementations and route registrations are not modified by this contract.
