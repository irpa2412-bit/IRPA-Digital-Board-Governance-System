# Payment particulars encryption key — no-backup bootstrap

This workflow is manual-dispatch-only and is not run by pull requests or deployments.

## Set-if-absent behavior

- The workflow reads Cloudflare Worker binding metadata only; it never retrieves an existing secret value.
- If `IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY` exists exactly once as `secret_text`, it exits without writing or rotating it.
- If the binding is absent, it generates a 32-byte AES-256 key on the ephemeral GitHub Actions runner, masks it from logs, rechecks that the binding is still absent, and pipes the key to Wrangler over stdin.
- No plaintext key, encrypted key, escrow file, or backup is committed to this repository. No backup artifact is uploaded.
- The workflow verifies only the binding name and type after writing.

## Critical consequence of having no backup

The generated key exists only in Cloudflare after the workflow finishes. If that Cloudflare secret is later deleted, lost, replaced, or becomes inaccessible, the original key cannot be recovered by this workflow. Any payment particulars encrypted with that key will become permanently unreadable unless a separate copy was made outside this workflow. Do not delete or rotate the key while encrypted payment particulars may exist.

If the binding already exists before the first run, the workflow does not export it. This workflow cannot create a backup of an existing Cloudflare secret because Cloudflare does not return Worker secret values.

## Android-managed private backup option (separate future change)

A private recovery arrangement can be designed without putting ciphertext in the repository: generate or import the key through an owner-controlled Android password manager that supports encrypted secure notes and a strong device unlock, then arrange a secure owner-only transfer to Cloudflare. The owner would retain the key in that vault and a separately protected offline recovery copy. This requires a different provisioning flow; the current workflow intentionally does not expose or export the generated key to a phone, email, Actions log, or artifact. Do not improvise by copying the key into chat, email, an issue, or a repository file.

## Concurrency limitation

The workflow serializes its own runs and rechecks immediately before writing. Cloudflare's secret API does not provide an atomic create-only compare-and-set, so an unrelated external writer racing the final check cannot be ruled out. Do not run another writer for this binding concurrently.
