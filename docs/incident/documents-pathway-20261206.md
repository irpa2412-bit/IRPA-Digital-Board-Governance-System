# Documents Pathway — incident and release evidence

**Evidence date:** 2026-12-07  
**PR:** [#1098](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1098)  
**Branch:** `rebuild/shared-documents-pathway`  
**Current head at report creation:** `0f31ee8b60c1415817a510cde07030040612465e`  
**Main baseline:** `bc7104b4d2f57de9f61543d779e9b93ab9a47ab2`

## 1. Recorded CI failures and repairs

| Failure | Root cause established from logs | Repair |
|---|---|---|
| Research Officer upload to Research Archive returned 403 instead of 201 | Firestore role-array values in the test identity were not unwrapped; the role was interpreted as `[object Object]`. | Explicit Firestore value unwrapping in `documentPolicy.mjs`; Research Officer accepted only with the exact Research department. |
| Finance Officer finance upload and finance spreadsheet/PDF format checks failed | The policy did not recognize the exact occupational title in its own department. A broad title grant would violate the exact-role test. | Finance Officer accepted only with exact Finance department; department alone and substring/near-match titles remain denied. |
| Research Archive format checks failed | Same Firestore role-array decoding issue and missing exact occupational-title handling. | Same parser correction and exact Research title + department condition. |
| Exact-role regression test initially failed after first role edit | Initial edit granted Finance Officer too broadly without requiring the matching department. | Tightened to exact title plus exact department; no loose regex or department-only authority. |

Relevant implementation commits: `def41aa89456581e4b324c50e25e1b09ec33689f`, `ce3e7fc6cb31faa4fbe8ab176b17cee6f507eff9`, `bb13e906824625ee16a151798c05e4b9e53361e8`.

The corrected code tests passed on head `bb13e906...`:
- [Shared Document Pathway CI](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787211395) — PASS
- [Document Lifecycle Module Verification](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787211953) — PASS
- [PDF E-Signature Tests](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787211986) — PASS
- [Portal protection guard-only checks](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787211443) — PASS

These runs are evidence for that prior head only. The later merge of main and refreshed record commit require final-head CI revalidation.

## 2. Current-main baseline evidence

After merging the workflow automation PR, main advanced to `bc7104b4d2f57de9f61543d779e9b93ab9a47ab2`. The old records referenced baseline `d594876...` and evidence PR #995, so the protection checker correctly rejected the stale baseline.

Fresh baseline run on PR #1098 base `bc7104b4...`:
- [Meeting Portal Isolated Browser Regression / baseline run](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787727921)
- Baseline smoke job 146522320801 — PASS
- Full regression job 146522320468 — PASS
- Isolated Meeting Portal browser job 146522320883 — FAIL because the PR changes files outside the Meeting Portal fixture-isolation allowlist, including other portal records/windows, shared Gateway files and the shared uploader.

All seven Change Records were refreshed to baseline/rollback commit `bc7104b4...`, evidence PR #1098, and the two successful job links above. The policy gate must still be rerun on the refreshed record commit.

## 3. Merge automation

- [PR #1100](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1100) installed `.github/workflows/merge-pr-1098-when-green.yml` on main (merge commit `bc7104b4d2f57de9f61543d779e9b93ab9a47ab2`).
- It uses `workflow_run`, verifies the exact PR head and the three active main ruleset checks, then calls GitHub's ordinary squash-merge API. It does not force or bypass branch protection.
- GitHub rejected the first merge attempts with HTTP 405 because strict required checks required the PR branch to include the latest main commit. This was corrected by a normal two-parent merge commit, force=false, with an expected-head lease.
- [PR #1101](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1101) strengthens the automation to also require the document pathway tests and Meeting Portal isolation gate before merging. It remains open pending its own protected checks.

The active main ruleset requires `security-baseline`, `integrity`, and `Readability Checker and Independent Verifier`; it also requires pull requests and resolved review threads, allows squash, and has no bypass actors. No rule was changed.

## 4. Deployment and production fixture status

**NOT RUN.** PR #1098 has not merged. No production Gateway or web deployment was initiated by this task. The existing Gateway production workflow records the active Worker version and has a health-check rollback; the frontend workflow records the build identity. Both use the protected production environment.

No post-deploy cross-portal regression/data-canary workflow has been installed. No `zz-test-profile-owner` production identity was created, and no `ZZ-TEST-DOC-2026-12-07` document was uploaded, listed, opened or downloaded. No restricted-category production request was sent. The prior incident evidence did not identify a provisioned production fixture account or verified production provisioning credential path; the owner authorization permits additive fixture creation, but a safe provisioning runner/credential path has not yet been verified.

No Firestore rules were changed. No existing Firestore/Drive records or documents were deleted or overwritten. The Court envelope `IRPA-ENV-2026-54530056` was not accessed.

## 5. Release decision

**NOT RELEASED.** The baseline smoke and full regression jobs pass, but the Meeting Portal isolation gate fails on the combined PR scope. The required main-branch checks must also pass on the final head. The isolation gate and `scripts/portal-protection-check.mjs` were not edited or weakened.

Repair windows are recorded to expire at **2026-12-09 18:19:15 UTC**. Merge and deployment remain blocked until the policy conflict is resolved without bypassing the gate, all final-head required checks pass, and the protected production deployment plus post-deploy canary/rollback sequence is verified.


## 6. Final status addendum — 2026-12-07

This section supersedes the earlier provisional status statements above.

- PR #1098 is **MERGED**. GitHub reports merge commit `3086b1465aeb360480edec982b0ae64274b1363d`; `main` points to that commit.
- The three initial upload-policy test failures were real implementation/policy defects, not runner faults. The Firestore wrapped role-array parser and exact title/department allowlists were corrected in `def41aa...`, `ce3e7fc...`, and `bb13e90...`; the four document-related test workflows passed on the `bb13e906...` head. The first overly broad Finance Officer title condition was also tightened to require the exact department.
- The three required protected-gate failures on the final pre-merge verification (runs [47787727958](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787727958), [47787727965](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787727965), and [47787728333](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47787728333)) were deterministic policy/evidence failures, not runner failures. `scripts/portal-protection-check.mjs` rejected Board Members Portal baseline evidence because the record/checker expected baseline `d594876...` while the cited successful evidence was for another base; the logged run/job did not establish the required exact baseline match. The three gates share this evidence failure. The baseline smoke and full-regression jobs 146522320801 and 146522320468 later both completed successfully on baseline `bc7104b4...`, but the failed gate runs were not rerun against a verified refreshed record commit.
- Meeting Portal Isolated Browser Regression job 146522320883 failed the source-isolation assertion, not browser setup. The log enumerates unrelated portal records/windows, shared Gateway modules/tests, and `src/components/SharedDocumentUpload.jsx` as changed paths outside the Meeting Portal allowlist. Browser execution was skipped as a consequence. This is a real scope/policy conflict; the guard was not changed. No rerun can make that mixed-scope diff compliant.
- Merge automation `.github/workflows/merge-pr-1098-when-green.yml` is installed on `main` by merged PR #1100. It uses `workflow_run`, `secrets.GITHUB_TOKEN`, exact-head validation, and GitHub's ordinary squash-merge API; no force or bypass. It checks the three active ruleset contexts. PR #1101 remains open and proposes additionally requiring the document-specific workflows and Meeting Portal isolation gate; it is not yet installed.
- A post-merge production Gateway/web deployment run was **not found** for merge commit `3086b146...`. No Gateway version, web version, post-deploy regression, auto-rollback result, data-canary result, or fixture-check result is therefore claimed. The fixture provisioning/upload path was not run. No production fixture account or document was created.
- No runner-only failure was identified in the recorded failed jobs, so no failed-job rerun was warranted. No job was cancelled or bypassed.
- No Firestore rules were changed; no existing data, documents, envelopes, or Drive files were deleted or overwritten; Court envelope `IRPA-ENV-2026-54530056` was not accessed.

**Release remains NOT VERIFIED.** The mixed-scope isolation failure and unresolved exact-baseline evidence prevent claiming all required gates passed. Production release evidence remains absent.


## 7. Verification against current main — 2026-12-07

A subsequent read of all seven Change Records on current `main` confirms that each now records baseline and rollback commit `bc7104b4d2f57de9f61543d779e9b93ab9a47ab2`, with baseline smoke and full regression marked PASS. This corrects the earlier pre-merge gate-run snapshot: the stale-`d594876...` rejection occurred on the earlier PR verification revision; the records are now refreshed in merged main. The historical failed gate runs were not rerun on the merged main commit, so current-main gate success is not asserted.

The production Gateway workflow `.github/workflows/cloudflare-production-gateway.yml` is **workflow_dispatch only**. The frontend workflow supports push and workflow_dispatch, but a push-triggered run was not found for merge commit `3086b146...`. The merge commit therefore did not itself provide evidence of either production deployment. The current Gateway and frontend deployment workflows must be dispatched explicitly on `main` and complete their protected `production` environment approval and deployment/health checks before versions can be recorded.
