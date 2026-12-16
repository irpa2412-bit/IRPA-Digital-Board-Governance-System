# Documents go-live release — 16 December 2026

## Release identity

- Production E2E run: [#49714271887](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49714271887)
- Production E2E commit: `8960b2eb51e4d31e4ccbb6b970e9067db0b74831`
- Verification date: 16 December 2026 (UTC)
- Frontend build commit: `a1571c5e09ac33c5e9200946e85964c5395491c2`
- Frontend build timestamp (UTC): `2026-12-15T21:20:42Z`.
- Frontend deployment evidence: [Cloudflare frontend deploy run #993](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/49650197386), push on `main`, successful.
- Cloudflare frontend Worker deployment version ID: `e1d296e4-5a1b-4947-bb27-f36b6bd728ff`.
- Build identity evidence: the deploy job build step set `VITE_BUILD_COMMIT=a1571c5e09ac33c5e9200946e85964c5395491c2`; live endpoint verification reported `PASS: live frontend HTML identifies exact expected build a1571c5e09ac33c5e9200946e85964c5395491c2 after 1 poll(s)`. The immutable `production-frontend-a1571c5e09ac33c5e9200946e85964c5395491c2` artifact (artifact ID `16929454896`) contains `index.html` with the exact commit and timestamp above. This is the served build artifact used by the successful deployment run.
- Comparison: the frontend deployment commit matches the latest frontend-changing commit. The six commits from that frontend commit through the production E2E commit changed only `tests/production/documents-go-live-production.spec.mjs`; no later frontend change is present. No additional frontend deployment was required for this release.

## Production verification results

The production verification job ran (not skipped) and passed in run #49714271887.

- Executive Director: authentication HTTP 200; issued and verified the 12 API document types; UI issue-and-archive flow returned `Document issued, PDF archived`; issued register and lifecycle operations succeeded, including void and ED stamp apply/remove.
- Board Secretary: authentication HTTP 200; read-only issued register visible with 12 rows; read succeeded; void denied with HTTP 403; stamp apply and removal denied with HTTP 403.
- Finance Officer: authentication HTTP 200; issued register correctly not visible.
- Document types: all 12 API-issuable types issued, PDF archived, downloaded and cryptographically checked; each verification endpoint returned HTTP 200 and `valid: true`. `DOCUMENT_REGISTER` was verified as a read-only register and rejected as an issuance type.
- PDF/UI: the browser UI confirmed `Document issued, PDF archived`; PDF QR rendering and verification URL generation were exercised.
- UID concurrency: 4 concurrent issue requests succeeded with 4 unique references and 4 unique document IDs.
- Void: Executive Director void succeeded and returned `VOID`; Board Secretary void was forbidden.
- ED stamp lifecycle: apply and removal succeeded; stamped PDF downloaded and parsed; original SHA-256 was restored exactly after removal.
- Canary cleanup: `DOCUMENT_CANARY_CLEANUP=PASS count=16`.

## Open item

The genuine IRPA logo is still pending validated asset delivery. The current letterhead is text-only; no substitute or invented emblem is in use.
