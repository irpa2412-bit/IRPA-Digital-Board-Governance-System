# Payment particulars encryption key backup and recovery

This procedure is intentionally manual-dispatch-only and is not run by pull requests or deployments.

## Required owner-controlled backup setup

1. Create an age key pair on an owner-controlled device. Keep the age identity (private key) offline in the organisation's approved encrypted password manager or offline recovery store.
2. Add the age recipient (public key only) as the repository variable `PAYMENT_SHEET_KEY_BACKUP_AGE_RECIPIENT`.
3. Store the age identity as the protected production environment secret `PAYMENT_SHEET_KEY_BACKUP_AGE_IDENTITY` only if automated recovery is wanted. The offline copy remains the independent recovery source.
4. Ensure the production environment still requires its existing authorised approval before the workflow can run.

## Set-if-absent behavior

- The workflow reads Cloudflare Worker binding metadata only; it never retrieves a secret value.
- If `IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY` already exists exactly once as `secret_text`, the workflow exits without changing it.
- If absent and no backup exists, it generates a 32-byte AES-256 key in memory, masks it from workflow logs, encrypts it to the owner-provided age recipient, commits only the ciphertext to `docs/security/escrow/payment-particulars-encryption-key.age`, then writes the plaintext key to Cloudflare from stdin.
- If a backup already exists while the Cloudflare secret is absent, the workflow will not generate a replacement. It restores only by decrypting the existing ciphertext with the matching owner identity. If that identity is unavailable, it stops safely.
- The workflow serializes its own runs and rechecks Cloudflare immediately before writing. Do not run a separate manual writer concurrently; Cloudflare's secret PUT API does not provide an atomic create-only conditional operation.

## Recovery

1. If Cloudflare's secret is lost but the encrypted backup remains, restore the matching age identity from the offline owner backup (or the protected production environment secret).
2. Decrypt the ciphertext to a protected temporary file on an owner-controlled machine; do not paste the key into chat, issues, logs or source control.
3. Use the existing protected Cloudflare secret procedure to restore the same key. Do not generate a replacement when encrypted payment particulars may already exist.
4. Keep the encrypted backup and offline identity under separate access controls. Verify only the Cloudflare binding name and type after restoration.

## Important limitation

If the secret already exists in Cloudflare before this workflow's first run, the workflow deliberately does not read or back it up. Cloudflare does not return existing Worker secret values. Its recovery copy must already exist in the owner-controlled backup system; otherwise the key cannot be exported by this workflow. Never rotate or replace the key while encrypted payment records may depend on it.
