# Owner approvals

This ledger stores exact owner approval quotations and the resulting scoped action. Renewal automation must quote the original comment verbatim in the corresponding portal Change Record and repair-window activity log.

- 2026-11-21T20:23:03Z — Meeting Portal — "APPROVE 845 REAL meetings must never be deleted by anyone; only a meeting explicitly created as TRIAL may be deleted, by an administrator, with safeguards. This is my decision of 21 November 2026. The approval is conditional: merge #845 and deploy it only when every required check on its final head is green and you have investigated and fixed the failed "Enforce protected portal repair policy" step without bypassing it or recording any PASS by hand." — recorded in PR #845 comment 7068716176. Conditional approval only; not a waiver of checks.\n- 2026-11-22 — Meeting Portal concurrency regression — "Approved: update the stale concurrency assertion in tests/meeting-isolation-guard.test.mjs to test the new PR/push grouping contract." — owner approval recorded for PR #845; this authorizes the single assertion replacement only and does not waive any workflow check.\n
- 2026-11-22T04:57:12Z — PR #857 — "APPROVE 857 Docs-only rollback information in docs/implementation-status.md. I, the owner, approve merging #857 when its required checks are green. This approval covers protection and documentation files only, never portal source, Worker routes, Firestore rules or deploy workflows." — owner approval for documentation/protection files only; merge only after all required checks are green. Explicit exclusions: portal source, Worker routes, Firestore rules and deploy workflows. Recorded in PR #857 owner comment.
- 2026-11-22T05:02:09Z — PR #858 — "APPROVE 858, docs only" — owner approval for the Finance and Procurement retention draft, documentation only. Owner comment: https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/858#issuecomment-7074519877.

- 2026-11-22 — Standing approval A (owner quotation): "Docs, verification and protection records only; approved to merge when required checks are green." Scope limited to documentation under docs/*, protection records/window files, and read-only verification workflows. Explicitly excludes portal source, Worker routes, Firestore rules and deploy workflows. Merge only when all required checks are green. Recorded in PR #870 owner comment.


## CI diagnostic — PR #869 (2026-11-22)

- Failing checks: IRPA Security Baseline Gate (run 45004536843, job 137153069183); IRPA-DBGS Readability Release Gate (run 45004536980, job 137153069821); Firebase Functions Entrypoint Integrity Test (run 45004536889, job 137153069515).
- Exact diagnostic lines from all three jobs: `protectedFiles: ["docs/approvals.md"]`; `reason: "Protected changes must be split into one-portal PRs; multi-portal changes are blocked."`
- Cause: PR #869 combined the protected approval ledger (`docs/approvals.md`) with general handover documentation (`docs/HANDOVER.md`). The protection classifier correctly treated the approval ledger as a protected change affecting multiple portal owners; the PR was not a valid guard-only change.
- Repair: split the approval-ledger record into its own single-file PR #872; handover/inventory changes must remain in a separate docs-only PR. No guard condition was weakened.
- Follow-up on PR #872: initial checks ran before the owner approval comment was posted and reported `ownerApproved: false`. The exact prior Guard-core approval is present in the owner account comment #7076820276, alongside the current standing approval A. A fresh run is required to evaluate the approval comment after it exists.


## Owner approval — issue-comment canary trigger (2026-11-22)

Verbatim owner approval:

> I, the owner, approve adding an owner-only comment trigger to the canary job of "Live Meeting REAL Record Protection Verification", so that the canary I authorised ("RUN CANARY") can start without the manual button, and approve merging that PR when its required checks are green. It covers this one workflow change only, never portal source, Worker routes, Firestore rules or other deploy workflows. Quote my words in the PR from the owner account and in docs/approvals.md (in its own protected PR, as before).

Scope is limited to this one workflow's owner-comment canary trigger and its text-level trigger tests. This is not approval for portal source, Worker routes, Firestore rules, other deploy workflows, or canary execution before the workflow change is merged and independently verified. Merge only when every required check is green.

Dedicated request issue: [#876 — Canary run request](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/issues/876), locked. Workflow must enforce comment action `created`, issue number `876`, owner login `irpa2412-bit`, owner numeric ID `319164319`, and exact body `RUN CANARY`; edited comments must not trigger.

draft/renew-signature-portal-20261208
- 2026-12-08T04:34:01.916Z — Signature Portal — RENEW Signature Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1128#issuecomment-7506032213 — expires 2026-12-11T04:34:01.916Z

draft/renew-members-and-employees-portal-20261208
- 2026-12-08T04:34:54.507Z — Members and Employees Portal — RENEW Members and Employees Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1127#issuecomment-7506048008 — expires 2026-12-11T04:34:54.507Z

draft/renew-meeting-portal-20261208
- 2026-12-08T04:34:57.774Z — Meeting Portal — RENEW Meeting Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1126#issuecomment-7506047523 — expires 2026-12-11T04:34:57.774Z

draft/renew-invitation-portal-20261208
- 2026-12-08T04:34:51.766Z — Invitation Portal — RENEW Invitation Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1125#issuecomment-7506047115 — expires 2026-12-11T04:34:51.766Z

draft/renew-grants-intelligence-and-funding-opportunities-portal-20261208
- 2026-12-08T04:34:49.883Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1124#issuecomment-7506046632 — expires 2026-12-11T04:34:49.883Z

draft/renew-communication-and-media-portal-20261208
- 2026-12-08T04:34:54.128Z — Communication and Media Portal — RENEW Communication and Media Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1123#issuecomment-7506046114 — expires 2026-12-11T04:34:54.128Z

- 2026-12-08T04:34:46.738Z — Board Members Portal — RENEW Board Members Portal documents pathway rebuild, canary verification and rollout — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1122#issuecomment-7506045706 — expires 2026-12-11T04:34:46.738Z

- 2026-12-08T12:32:21.129Z — GIS Mapping — RENEW GIS Mapping platform-wide contrast remediation: include GIS Mapping as an eighth independent owner of the shared application shell, authentication controls, and shared design tokens; require its dedicated lock tests and exact baseline evidence. No GIS-specific runtime source, Worker route, Firestore rule, data, or unrelated workflow changes are authorized. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1097#issuecomment-7517020553 — expires 2026-12-11T12:32:21.129Z

- 2026-12-14T08:25:29.788Z — Board Members Portal — RENEW Board Members Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692261660 — expires 2026-12-17T08:25:29.788Z

- 2026-12-14T08:41:32.877Z — Board Members Portal — RENEW Board Members Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692617756 — expires 2026-12-17T08:41:32.877Z

- 2026-12-14T08:41:43.461Z — Signature Portal — RENEW Signature Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692632740 — expires 2026-12-17T08:41:43.461Z

- 2026-12-14T08:42:02.290Z — Communication and Media Portal — RENEW Communication and Media Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692639696 — expires 2026-12-17T08:42:02.290Z

- 2026-12-14T08:42:25.170Z — GIS Mapping — RENEW GIS Mapping 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692650858 — expires 2026-12-17T08:42:25.170Z

- 2026-12-14T08:42:44.817Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692658783 — expires 2026-12-17T08:42:44.817Z

- 2026-12-14T08:43:07.888Z — Invitation Portal — RENEW Invitation Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692667159 — expires 2026-12-17T08:43:07.888Z

- 2026-12-14T08:43:30.112Z — Meeting Portal — RENEW Meeting Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692675875 — expires 2026-12-17T08:43:30.112Z

- 2026-12-14T08:43:52.267Z — Members and Employees Portal — RENEW Members and Employees Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692684060 — expires 2026-12-17T08:43:52.267Z

- 2026-12-14T08:44:12.972Z — Signature Portal — RENEW Signature Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1179#issuecomment-7692692048 — expires 2026-12-17T08:44:12.972Z

- 2026-12-18T05:40:02.623Z — Board Members Portal — RENEW Board Members Portal I am authorizing the extension of 72 more hours for PR #1360 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1360#issuecomment-7831469375 — expires 2026-12-21T05:40:02.623Z

- 2026-12-17T20:26:41.745Z — Board Members Portal — RENEW Board Members Portal 72-hour renewal of the existing repair window; preserve all existing scope, gates, lock tests and prohibited-change boundaries for PR #1356. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7819838612 — expires 2026-12-20T20:26:41.745Z

- 2026-12-17T20:34:04.993Z — Board Members Portal — RENEW Board Members Portal I am authorizing the extension of 72 more hours — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820073816 — expires 2026-12-20T20:34:04.993Z

- 2026-12-17T20:36:52.246Z — Communication and Media Portal — RENEW Communication and Media Portal I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820174889 — expires 2026-12-20T20:36:52.246Z

- 2026-12-17T20:37:05.369Z — Signature Portal — RENEW Signature Portal I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820178400 — expires 2026-12-20T20:37:05.369Z

- 2026-12-17T20:38:49.682Z — GIS Mapping — RENEW GIS Mapping I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820216512 — expires 2026-12-20T20:38:49.682Z

- 2026-12-17T20:39:57.398Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820263120 — expires 2026-12-20T20:39:57.398Z

- 2026-12-17T20:40:19.079Z — Invitation Portal — RENEW Invitation Portal I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820275149 — expires 2026-12-20T20:40:19.079Z

- 2026-12-17T20:40:39.517Z — Meeting Portal — RENEW Meeting Portal I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820283997 — expires 2026-12-20T20:40:39.517Z

- 2026-12-17T20:41:06.105Z — Members and Employees Portal — RENEW Members and Employees Portal I am authorizing the extension of 72 more hours for PR #1356 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1356#issuecomment-7820293874 — expires 2026-12-20T20:41:06.105Z
- 2026-12-18T05:40:53.284Z — Board Members Portal — RENEW Board Members Portal I am authorizing the extension of 72 more hours for PR #1368 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1368#issuecomment-7831484019 — expires 2026-12-21T05:40:53.284Z


- 2026-12-18T05:40:53.284Z — Board Members Portal — RENEW Board Members Portal I am authorizing the extension of 72 more hours for PR #1368 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1368#issuecomment-7831484019 — expires 2026-12-21T05:40:53.284Z

- 2026-12-18T06:15:28.749Z — Board Members Portal — RENEW Board Members Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832097883 — expires 2026-12-21T06:15:28.749Z

- 2026-12-18T06:16:57.158Z — Communication and Media Portal — RENEW Communication and Media Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832124520 — expires 2026-12-21T06:16:57.158Z

- 2026-12-18T06:17:20.640Z — GIS Mapping — RENEW GIS Mapping I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832130347 — expires 2026-12-21T06:17:20.640Z

- 2026-12-18T06:18:02.571Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832138360 — expires 2026-12-21T06:18:02.571Z

- 2026-12-18T06:18:30.498Z — Invitation Portal — RENEW Invitation Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832151662 — expires 2026-12-21T06:18:30.498Z

- 2026-12-18T06:18:55.242Z — Meeting Portal — RENEW Meeting Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832158903 — expires 2026-12-21T06:18:55.242Z

- 2026-12-18T06:19:25.854Z — Members and Employees Portal — RENEW Members and Employees Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832166721 — expires 2026-12-21T06:19:25.854Z

- 2026-12-18T06:19:54.123Z — Signature Portal — RENEW Signature Portal I am authorizing the extension of 72 more hours for PR #1369 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1369#issuecomment-7832176351 — expires 2026-12-21T06:19:54.123Z

- 2026-12-21T10:57:56.431Z — Signature Portal — RENEW Signature Portal narrow shared client helper scope for owner-controlled personal signing-portal deletion; preserve all existing signing and archive invariants and Signature Portal lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1477#issuecomment-7909755916 — expires 2026-12-24T10:57:56.431Z


- 2026-12-21T10:57:45.416Z — Meeting Portal — RENEW Meeting Portal narrow shared client helper scope for owner-controlled personal signing-portal deletion; no Meeting Portal runtime behavior change; preserve existing Meeting Portal lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1476#issuecomment-7909755285 — expires 2026-12-24T10:57:45.416Z

- 2026-12-21: Renewal branch refreshed against main after PR #1478 retired-staging assertion repairs merged. No portal isolation guard, workflow protection, or deployment control was changed.
- 2026-12-21T18:51:40.734Z — Members and Employees Portal — RENEW Members and Employees Portal I am authorizing the extension of 72 more hours for PR #1494 — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1494#issuecomment-7922984559 — expires 2026-12-24T18:51:40.734Z

- 2026-12-24T04:53:25.839Z — GIS Mapping — RENEW GIS Mapping 72-hour owner-authorized Firestore Rules restructuring and necessary regression tests. Preserve all existing authorization boundaries, access permissions and security protections. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1579#issuecomment-8021083560 — expires 2026-12-27T04:53:25.839Z

- 2026-12-24T13:40:40.666Z — Signature Portal — RENEW Signature Portal Continue the approved cross-portal readability and information architecture repair in PR #1588; preserve existing scope, prohibitions, baseline evidence and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1588#issuecomment-8034675213 — expires 2026-12-27T13:40:40.666Z

- 2026-12-27T07:01:36.252Z — Invitation Portal — RENEW Invitation Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114396981 — expires 2026-12-30T07:01:36.252Z

- 2026-12-27T07:01:51.476Z — Meeting Portal — RENEW Meeting Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114399732 — expires 2026-12-30T07:01:51.476Z

- 2026-12-27T07:02:15.680Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114408556 — expires 2026-12-30T07:02:15.680Z

- 2026-12-27T07:02:39.616Z — Signature Portal — RENEW Signature Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114415035 — expires 2026-12-30T07:02:39.616Z

- 2026-12-27T07:03:01.459Z — Board Members Portal — RENEW Board Members Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114421426 — expires 2026-12-30T07:03:01.459Z

- 2026-12-27T07:03:26.493Z — Members and Employees Portal — RENEW Members and Employees Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114428305 — expires 2026-12-30T07:03:26.493Z

- 2026-12-27T07:03:50.334Z — Communication and Media Portal — RENEW Communication and Media Portal Coordinated 72-hour shared PaymentSheetSignaturePad repair window; scope limited to src/components/PaymentSheetSignaturePad.jsx; preserve portal authority, data, workflows and lock tests. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1626#issuecomment-8114435415 — expires 2026-12-30T07:03:50.334Z

- 2026-12-30T06:24:50.426Z — GIS Mapping — RENEW GIS Mapping 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve GIS Mapping as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No GIS-specific runtime source, map data, GIS permissions, Worker routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass any required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212135166 — expires 2027-01-02T06:24:50.426Z

- 2026-12-30T06:29:16.414Z — Board Members Portal — RENEW Board Members Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Board Members Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212274848 — expires 2027-01-02T06:29:16.414Z

- 2026-12-30T06:31:05.485Z — Signature Portal — RENEW Signature Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Signature Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212278542 — expires 2027-01-02T06:31:05.485Z

- 2026-12-30T06:32:26.378Z — Communication and Media Portal — RENEW Communication and Media Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Communication and Media Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212341014 — expires 2027-01-02T06:32:26.378Z

- 2026-12-30T06:32:56.399Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Grants Intelligence and Funding Opportunities Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212385699 — expires 2027-01-02T06:32:56.399Z

- 2026-12-30T06:33:18.030Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Grants Intelligence and Funding Opportunities Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212408701 — expires 2027-01-02T06:33:18.030Z

- 2026-12-30T06:33:59.227Z — Invitation Portal — RENEW Invitation Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Invitation Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212418116 — expires 2027-01-02T06:33:59.227Z

- 2026-12-30T06:34:25.210Z — Meeting Portal — RENEW Meeting Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Meeting Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212437548 — expires 2027-01-02T06:34:25.210Z

- 2026-12-30T06:34:56.881Z — Members and Employees Portal — RENEW Members and Employees Portal 72-hour owner-authorized renewal for PR #1681: the shared application-shell ribbon collapse/expand interaction and form document-output readability repair. Preserve Members and Employees Portal as an independent owner, its dedicated lock tests, exact baseline evidence, and all existing authorization boundaries. No portal-specific runtime source, data, permissions, Gateway routes, Firestore rules, or unrelated workflow changes are authorized. Do not bypass required checks or production-promotion controls. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1681#issuecomment-8212446597 — expires 2027-01-02T06:34:56.881Z

- 2027-01-02T08:54:35.876Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303159209 — expires 2027-01-05T08:54:35.876Z

- 2027-01-02T08:55:19.740Z — Invitation Portal — RENEW Invitation Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303171358 — expires 2027-01-05T08:55:19.740Z

- 2027-01-02T08:55:30.079Z — GIS Mapping — RENEW GIS Mapping Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303174044 — expires 2027-01-05T08:55:30.079Z

- 2027-01-02T08:56:05.495Z — Signature Portal — RENEW Signature Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303189224 — expires 2027-01-05T08:56:05.495Z

- 2027-01-02T08:59:46.963Z — Board Members Portal — RENEW Board Members Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303248773 — expires 2027-01-05T08:59:46.963Z

- 2027-01-02T09:00:42.431Z — Members and Employees Portal — RENEW Members and Employees Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303263667 — expires 2027-01-05T09:00:42.431Z

- 2027-01-02T09:01:07.262Z — Communication and Media Portal — RENEW Communication and Media Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303270697 — expires 2027-01-05T09:01:07.262Z

- 2027-01-02T09:01:54.772Z — Meeting Portal — RENEW Meeting Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303283964 — expires 2027-01-05T09:01:54.772Z

- 2027-01-02T09:08:54.563Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303402963 — expires 2027-01-05T09:08:54.563Z

- 2027-01-02T09:09:07.321Z — Members and Employees Portal — RENEW Members and Employees Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303405169 — expires 2027-01-05T09:09:07.321Z

- 2027-01-02T09:09:20.085Z — GIS Mapping — RENEW GIS Mapping Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303407648 — expires 2027-01-05T09:09:20.085Z

- 2027-01-02T09:10:26.028Z — Meeting Portal — RENEW Meeting Portal Owner-authorised 72-hour extension for the three active PRs (#1734, #1735, #1745). This is an explicit owner approval. Preserve existing scopes, lock tests, security gates and prohibited-change boundaries; no merge or deployment. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303427925 — expires 2027-01-05T09:10:26.028Z

- 2027-01-02T09:11:08.354Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal Owner-authorised 72-hour extension for the three active PRs (#1734, #1735, #1745). Preserve existing scope, portal-specific lock tests, security gates and prohibited-change boundaries. No merge or deployment. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303439797 — expires 2027-01-05T09:11:08.354Z

- 2027-01-02T09:11:38.013Z — Board Members Portal — RENEW Board Members Portal Owner-authorised 72-hour extension for the three active PRs (#1734, #1735, #1745). Preserve existing scope, portal-specific lock tests, security gates and prohibited-change boundaries. No merge or deployment. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303442400 — expires 2027-01-05T09:11:38.013Z

- 2027-01-02T09:11:48.306Z — Members and Employees Portal — RENEW Members and Employees Portal Owner-authorised 72-hour extension for the three active PRs (#1734, #1735, #1745). Preserve existing scope, portal-specific lock tests, security gates and prohibited-change boundaries. No merge or deployment. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303443408 — expires 2027-01-05T09:11:48.306Z

- 2027-01-02T09:16:06.439Z — Invitation Portal — RENEW Invitation Portal Owner-authorised 72-hour extension for the three active PRs (#1734, #1735, #1745). Preserve existing scope, portal-specific lock tests, baseline and full regression requirements; no unrelated changes, merge, or production publication. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303522872 — expires 2027-01-05T09:16:06.439Z

- 2027-01-02T09:16:17.511Z — GIS Mapping — RENEW GIS Mapping Owner-authorised 72-hour extension for the three active PRs (#1734, #1735, #1745). Preserve existing scope, portal-specific lock tests, baseline and full regression requirements; no unrelated changes, merge, or production publication. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303523415 — expires 2027-01-05T09:16:17.511Z

- 2027-01-02T09:18:48.662Z — Grants Intelligence and Funding Opportunities Portal — RENEW Grants Intelligence and Funding Opportunities Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303568213 — expires 2027-01-05T09:18:48.662Z

- 2027-01-02T09:18:59.312Z — Board Members Portal — RENEW Board Members Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303570914 — expires 2027-01-05T09:18:59.312Z

- 2027-01-02T09:19:24.118Z — Members and Employees Portal — RENEW Members and Employees Portal Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303572418 — expires 2027-01-05T09:19:24.118Z

- 2027-01-02T09:19:35.567Z — GIS Mapping — RENEW GIS Mapping Owner-authorised 72-hour extension across all portals for the three in-progress PRs (#1734, #1735, #1745). Preserve existing scopes, lock tests, security gates and prohibited-change boundaries. — https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1734#issuecomment-8303576709 — expires 2027-01-05T09:19:35.567Z
