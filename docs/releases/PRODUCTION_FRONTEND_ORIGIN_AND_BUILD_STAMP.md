# Production frontend origin and build-stamp parity

## Canonical production workspace URL

The canonical IRPA-DBGS production workspace origin is:

`https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev/`

Repository evidence: `capacitor.config.ts` labels this as the canonical production web origin; `electron/main.cjs` uses it as the desktop app default; and `.github/workflows/cloudflare-pages-deploy.yml` deploys and verifies the Cloudflare frontend Worker against the exact commit and asset hashes.

## Firebase Hosting remains a secondary production origin

`https://irpa-digital-board-governance.web.app/` is still deployed and referenced by existing authentication/email-link, Gateway `IRPA_APP_URL`, push-notification, install/PWA and legacy browser flows. It must not be described as decommissioned or simply stale until those references are migrated and the Authentication authorized-domain/link behavior is deliberately changed.

The two production origins are expected to serve the same application build during coordinated releases, even though Cloudflare is the canonical workspace URL.

## Observed 2 December 2026 mismatch

- Cloudflare frontend Worker release run: [#46833021031](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/46833021031). The live HTML reported build `0d249de4e9cfe6f891ee2028bca69d104e7e1ffb`; the workflow compared every emitted asset and the footer build stamp with the expected commit.
- Firebase Hosting release run: [#46833020674](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/46833020674). Its live HTML reported `irpa-build-version=8f24338bed0f8219db95d5f968f6d3d06776c1cb` and build time `2026-12-02T06:36:43Z`, while the JavaScript assets matched the `0d249de4e9cfe6f891ee2028bca69d104e7e1ffb` asset output.

This is a stale/mismatched Firebase HTML footer stamp in the captured run evidence. It does not prove that Firebase JavaScript assets were stale; those assets matched the 0d249de build. The previous Firebase verification checked asset names/hashes but did not require the `irpa-build-version` meta tag to equal the expected commit. Its independent check accepted a commit-string match elsewhere in the HTML, which was too weak.

## Repair prepared in PR #1065

The Firebase deployment workflow now:
- verifies the local `dist/index.html` footer stamp equals the expected commit before publishing;
- fetches live Firebase HTML with `Cache-Control: no-cache` and a unique verification query;
- requires the live `irpa-build-version` meta tag to equal the expected commit;
- compares the live JavaScript assets with the exact local build;
- makes the independent Firebase Hosting status job enforce the same exact footer check.

The Cloudflare workflow already enforces the exact live footer commit and all asset hashes.

No production deployment was performed as part of this repair. The current live Firebase footer must be re-read by the next approved production deployment before claiming parity.
