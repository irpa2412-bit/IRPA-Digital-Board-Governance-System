# Contrast standard re-baseline — 2026-12-05

**Commit order:** A (shared token and label fixes) → B (audit harness repair) → C (this report).
**Branch:** `feat/contrast-standard-followup-20261205`
**Audit run:** [GitHub Actions run 47503483241](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/47503483241)
**Artifact:** `contrast-baseline-15` (artifact ID `15925742574`)

## Commit A — token and control results

Token-pair audit: **140 pairs; 140 pass; 0 fail**.

| Theme / token on raised surface | Value | Contrast |
|---|---:|---:|
| Light `--placeholder` | `#62736b` | 4.683:1 |
| Blue `--text-muted` | `#eff7fc` | 4.622:1 |
| Blue `--placeholder` | `#eaf5fc` | 4.523:1 |
| Blue `--error` | `#fff0ed` | 4.516:1 |
| Blue `--success` | `#e9f9ef` | 4.593:1 |

The sign-in email and password controls now have explicit programmatic labels. The entry screen no longer reports a form-label violation in this axe run.

## Commit B — harness and coverage

The harness uses a build-scoped synthetic Administrator identity (`VITE_CONTRAST_AUDIT_FIXTURE=true` only for the contrast workflow build), and intercepts Firestore and Worker API requests with synthetic responses. It does not authenticate against production or use production credentials/data.

- App page modules discovered: 56
- Router paths discovered: 1
- Actual application navigation modules discovered: 22
- Candidate screens: 23
- Screens reached: **19**
- Screens not reached: **4** — Meetings, Policies and Strategic Plans, Signature Platform, Induction and Orientation
- Build: **success**

## Commit C — axe and static baseline

Axe found **45 rule occurrences affecting 253 nodes** across the 19 reached screens:

| Rule | Occurrences | Affected nodes |
|---|---:|---:|
| Color contrast (serious) | 19 | 165 |
| Form labels (critical) | 11 | 42 |
| Select accessible names (critical) | 15 | 46 |

The root screen still has six color-contrast nodes (minimum observed ratios include 1.04:1 and 1.11:1). Additional portal-level findings include color contrast, unlabeled form controls, and unnamed select controls. These remain baseline findings, not approved remediation scope in this PR.

Static scan: **3,571** hardcoded colour occurrences across 151 files (3,111 hex, 452 RGB, 8 named) and **23** text-opacity occurrences.

## Limits and release status

Coverage is incomplete: 4 of 23 candidate screens were not reached by the synthetic Administrator fixture. Automated axe results do not replace manual review of images, gradients, overlays, hover/focus states, and dynamic content. The audit remains **report-only**; no enforcement gate was added. This PR is unmerged and undeployed. Merging to `main` automatically triggers production deployment workflows and requires separate owner authorization.