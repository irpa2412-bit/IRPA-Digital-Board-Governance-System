# Payment particulars encryption key lifecycle

**Status:** versioned key-ring implementation and per-field rotation primitive only. Payment flags remain OFF. No production secret was read, printed, set, rotated, or deployed.

## Key custody
- Supply the key ring to the Cloudflare Gateway only as secret binding `IRPA_PAYMENT_PARTICULARS_KEYRING`; set the non-secret active selector `IRPA_PAYMENT_PARTICULARS_ACTIVE_KEY_VERSION`.
- The ring maps opaque version labels (for example `v1`, `v2`) to independent 256-bit base64url key values. Keep values only in the Cloudflare secret store and owner-controlled encrypted offline escrow. Never place values in Wrangler vars, source, logs, GitHub output, tests, or tickets.
- The IRPA system owner is the key custodian. Only the owner-approved infrastructure custodian may administer secret bindings. Ordinary staff, signers, ED, DIO and Finance users receive no key values.
- Keep the legacy single-key binding only for legacy ciphertext migration. Do not remove it until every legacy ciphertext is mapped, re-encrypted and verified.

## Dual-key rotation procedure
1. Generate a new independent 256-bit key in the owner's controlled secret-management environment. Do not print or paste the value.
2. Add it to the secret key ring while retaining the previous key as decrypt-only.
3. Set the active key-version selector to the new version. New particulars writes use that version; each ciphertext stores a non-secret `keyVersion`.
4. Run an owner-approved, bounded migration over an inventoried record set. For each encrypted particulars field, decrypt with its recorded key version, re-encrypt with the active version using the same sheet/signer AAD and particulars version, write atomically, and verify by decrypting in memory. Never log plaintext.
5. Record counts and record IDs only in a restricted rotation audit. Do not record names, emails, amounts, particulars, ciphertext or key values.
6. Repeat until no ciphertext references the retiring version. Retain the old key for an owner-approved rollback period; retire it only after all rows and the escrow backup have been verified.

`rotatePaymentParticularsCiphertext` implements the per-field dual-key decrypt/re-encrypt primitive. `rotatePaymentSheetRecordParticulars` applies that operation to every populated signer field in one in-memory record and accepts `legacySecret` so legacy single-key ciphertext can be migrated into the active ring. Neither helper enumerates production records, persists changes, or runs a migration. A future owner-authorized migration runner must supply the inventory, transactional writes and audit.

## Recovery and lost-key handling
- Maintain an encrypted, offline, access-controlled escrow backup of the complete key ring and version mapping, separate from the Worker. The owner and owner-approved custodian control access.
- Test restoration in isolated non-production before each rotation. Store only version labels and backup date in the recovery inventory, never key values.
- If a key is lost but a verified escrow copy exists, restore that exact version and verify decryption before resuming writes.
- If no valid backup exists, ciphertext encrypted only by the lost key is cryptographically unrecoverable. Stop payment processing, preserve ciphertext and audit evidence, notify the owner, and follow IRPA's incident/data-recovery decision. Never silently replace a lost key or claim recovery.
- Never retire an old key until all ciphertext under it has been re-encrypted and the recovery backup is tested.

## Compatibility and limitations
- Ciphertext without `keyVersion` is treated as legacy. While the legacy single-key secret binding remains present, the decrypt/rotation helper may use it only for the `legacy` version; all new writes require an explicitly configured active key version whenever a key ring is present. The migration inventory must map legacy ciphertext to the actual legacy key before the single-key binding is removed.
- AAD remains bound to payment sheet ID, signer ID and particulars version; rotation preserves those values.
- This PR adds version-aware helpers and unit tests only. It does not provision secrets, execute a migration, change production, publish configuration, or enable payment processing.
