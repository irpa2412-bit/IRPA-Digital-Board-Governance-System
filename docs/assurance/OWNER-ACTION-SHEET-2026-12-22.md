
# IRPA-DBGS owner action sheet — 22 December 2026

**Status: no D44 gate is ready for owner action today. No gate is issued and no owner approval is implied.** The following gates are queued until the evidence exists. They must be issued together, in this order, when ready.

## 1. D52 — approve a jar-breaking batch
- **Status:** NOT READY — no measured profile-bucket inventory or complete jar dry-run manifest exists.
- **Office:** Owner / Director of IRPA.
- **Link:** [Profile-folder draft PR #1514](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1514).
- **What to check first:** exact bucket ID; absolute My Drive depth and relative depth under archive root; deepest-first jar path; fully paged active/shared/trashed child count; name collisions; stable file ID, Drive link, Firestore record link and hash; signed/authorised/archived/hold flags; same-profile destination.
- **Numbered steps when issued:** (1) open the exact dry-run report; (2) reconcile item count and hashes; (3) confirm every destination remains inside the same profile bucket; (4) approve only the listed batch ID. No batch runs before a separate exact approval record.
- **Expiry:** NOT SET. Owner sets it when the D44 gate is actually issued; no repair-window renewal is performed here.

## 2. D52 / D51 — approve a legacy migration batch
- **Status:** NOT READY — no complete metadata-only dry run or batch count has been produced.
- **Office:** Owner / Director of IRPA.
- **Link:** [Profile-folder draft PR #1514](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1514).
- **What to check first:** current folder path/depth, target bucket ID, signed/authorised/archived/held status, record link, stable file ID and before/after hash plan. Confirm every move stays inside the same profile bucket.
- **Numbered steps when issued:** (1) review the exact manifest; (2) reconcile its count and protected-item classes; (3) approve only that batch; (4) verify post-move IDs, links and hashes. No automatic migration and no folder deletion.
- **Expiry:** NOT SET. Owner sets it when the batch-specific gate is issued.

## 3. D51 / D52 — confirm permanent TRIAL deletion
- **Status:** NOT READY — inventory snapshot is NOT_RUN; no IDs are classified SAFE-TO-DELETE. HTML and CSV are reviewer shells only.
- **Office:** Owner / Director of IRPA.
- **Link:** [TRIAL inventory HTML](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-inventory.html) and [CSV](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/d53/l6-trial-cleanup-inventory/reports/trial-cleanup-inventory.csv).
- **What to check first:** complete metadata-only list; positive TRIAL evidence per item; absence of all references, ACTUAL references, signatures, authorisation, archive, retention and donor holds; all children of any proposed folder proven TRIAL.
- **Numbered steps when issued:** (1) owner returns exact checked IDs; (2) run a dry run matching those IDs exactly; (3) inspect exact count and names/IDs/hashes; (4) approve the D44 gate “WAITING FOR HUMAN: confirm permanent deletion”; (5) write names, IDs, hashes, time and deciding office to the audit manifest before permanent deletion. Register entries remain and receive a deletion note; never touch audit records, approval ledger or staffFormWorkflowAudit.
- **Expiry:** NOT SET. Owner sets it when the exact-ID gate is issued.

## 4. Release verification
- **Status:** NOT READY — no PR has been merged by this work, so no live-host check is pending.
- **Office:** Owner / Director of IRPA for any D44-controlled release decision.
- **Link:** [#1513](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1513), [#1514](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1514), [#1515](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1515).
- **What to check first:** all required checks green on the same SHA, feature flag OFF unless its own acceptance criteria pass, exact merge base/rebase, and test register.
- **Numbered steps:** (1) inspect one PR; (2) merge only after all required checks are green; (3) verify public /health and matching web build IDs on both Cloudflare and Firebase Hosting; (4) only then consider the next PR.
- **Expiry:** Not applicable until a release gate is requested.

Standing restrictions remain: no production login, no console, no rules/guard/window/change-record action, no weakened checks, no merge of a red/queued/skipped PR, no deletion or migration without exact owner gates. #1503 and the call-reduction proposal remain frozen.
