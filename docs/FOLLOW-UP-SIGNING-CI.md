# Follow-up: signing CI coverage

The following items are intentionally deferred from PR #1167 and are not release gates for this repair:

- WebKit / iPhone Safari signing journey.
- Android-size touch journey, rotated (/Rotate) PDFs, and Word-export PDFs.
- Per-job `result.json`, concise logs, and failure screenshots committed under `docs/probe/signing-view/`.
- A deploy-blocking required-check gate for every PR that touches signing code.
- Expanded browser matrix and viewport / touch hit-testing coverage.

The release scope remains the Gateway DRIVE_MOCK completion tests and the Chromium desktop signing journey. These follow-up items must be implemented and verified in a separate, focused PR.
