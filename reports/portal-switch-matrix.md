# Portal-switch matrix (after)

- Environment: isolated Firebase Auth and Firestore emulators; no production data.
- Pre-deployment web build commit: e9bc7fc13dd5dab31ea32807982d09f00316ff3e
- Pre-deployment frontend Worker version: a439e57c-ed60-4aeb-b77d-b037502f2393
- Pre-deployment Gateway Worker version: a03865e5-c9e5-4cc9-b3ef-391db8b5aabd
- Pre-deployment Gateway health commit: fc3ee589d7aa24dffa8f4e3161b40cdd31a33d69
- Frontend deploy run: 49980947090
- Gateway deploy run: 49975097944
- Failure count: 140

## Issuance portal entrypoints
| Portal/view | Entry component |
|---|---|
| Documents module | `src/pages/DocumentLifecycleModule.jsx` |
| Document governance and requests | `src/documents/IrpaDocumentIssueWorkspace.jsx` |
| Procurement | `src/pages/ProcurementPortal.jsx` |
| Quotation (RFQ) requests (`REQUEST_FOR_QUOTATION`) | `src/documents/IrpaDocumentIssueWorkspace.jsx` / `src/documents/irpaDocumentTypes.mjs` |
| Invoice | `src/pages/FinancePortfolio.jsx` / `src/documents/IrpaDocumentIssueWorkspace.jsx` |
| Cash Receipt | `src/pages/FinancePortfolio.jsx` / `src/documents/IrpaDocumentIssueWorkspace.jsx` |
| Payment Voucher | `src/pages/FinancePortfolio.jsx` / `src/documents/IrpaDocumentIssueWorkspace.jsx` |
| Document Register (read-only) | `src/documents/IrpaDocumentIssueWorkspace.jsx` |
| Actual Institutional Records gate/view | `src/FieldEntryDataGate.jsx` and `src/components/DocumentRetrievalAccessPoint.jsx` (contained by `src/App.jsx`) |

## Confirmed source defect
`src/documents/IrpaDocumentIssueWorkspace.jsx:137` read `governanceRequest` before its state declaration at line 141. The repair moves the declaration ahead of the derived lock state.

## Coverage
- **Executive Director**: Authorization & Approvals Portal, Dashboard, Documents Portal, Employee Payments Portal, Induction & Orientation Portal, Job Description Administration, Meeting Portal
›, Members & Personnel Portal, Policies and Strategic Plan Portal, Risk Register Portal, Role Descriptions, Signature Portal, Finance Portal, Procurement Portal, Audit Trail Portal, Reports Portal, Grant Intelligence & Funding Opportunities, Communication & Media Portal, GIS Mapping Portal, Administrative Profiles & Archives, Downloads Portal
- **Board Secretary**: Authorization & Approvals Portal, Dashboard, Documents Portal, Induction & Orientation Portal, Meeting Portal
›, Policies and Strategic Plan Portal, Role Descriptions, Signature Portal, Procurement Portal, Grant Intelligence & Funding Opportunities, Administrative Profiles & Archives, Downloads Portal
- **Dual-role**: Authorization & Approvals Portal, Dashboard, Documents Portal, Employee Payments Portal, Induction & Orientation Portal, Job Description Administration, Meeting Portal
›, Members & Personnel Portal, Policies and Strategic Plan Portal, Risk Register Portal, Role Descriptions, Signature Portal, Finance Portal, Procurement Portal, Audit Trail Portal, Reports Portal, Grant Intelligence & Funding Opportunities, Communication & Media Portal, GIS Mapping Portal, Administrative Profiles & Archives, Downloads Portal
- **Multi-role Administrator**: IT Operations Portal, Authorization & Approvals Portal, Board Members Registration Portal, Dashboard, Documents Portal
›, Employee Payments Portal, Induction & Orientation Portal
›, Invitations Portal, Job Description Administration, Meeting Portal
›, Members & Personnel Portal, Policies and Strategic Plan Portal, Research, Statistics and Knowledge Portal, Risk Register Portal, Role Descriptions, Signature Portal, Finance Portal, Procurement Portal, Audit Trail Portal, Reports Portal, Grant Intelligence & Funding Opportunities, Communication & Media Portal, GIS Mapping Portal, Add Administrator Portal, Administrative Profiles & Archives, Auditors & Special Invitees, Department and Archive Registry, Department Portal Builder, Downloads Portal, External Auditor Portal, Settings Portal
- **Member**: Authorization & Approvals Portal, Dashboard, Documents Portal, Induction & Orientation Portal, Meeting Portal
›, Policies and Strategic Plan Portal, Role Descriptions, Signature Portal, Procurement Portal, Grant Intelligence & Funding Opportunities, Downloads Portal
- **No-role**: Dashboard, Meeting Portal
›, Role Descriptions

## Failures
1. **Executive Director** | Meeting Portal
› → Documents Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
2. **Executive Director** | Meeting Portal
› → Procurement Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
3. **Executive Director** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
4. **Executive Director** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
5. **Executive Director** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
6. **Executive Director** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
7. **Executive Director** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
8. **Executive Director** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
9. **Executive Director** | Signature Portal → Procurement Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
10. **Executive Director** | Signature Portal → Procurement Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
11. **Executive Director** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
12. **Executive Director** | Finance Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
13. **Executive Director** | Grant Intelligence & Funding Opportunities → Documents Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
14. **Executive Director** | Grant Intelligence & Funding Opportunities → Documents Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
15. **Executive Director** | Grant Intelligence & Funding Opportunities → Procurement Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
16. **Executive Director** | Grant Intelligence & Funding Opportunities → Procurement Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
17. **Executive Director** | Communication & Media Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
18. **Executive Director** | Communication & Media Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
19. **Executive Director** | Communication & Media Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
20. **Executive Director** | Administrative Profiles & Archives → Documents Portal | Internal Server Error | route: /__irpa_gateway/api/admin-profile/stamp-image | status: 500
21. **Executive Director** | Administrative Profiles & Archives → Documents Portal | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | route: http://127.0.0.1:4174/ | status: console
22. **Executive Director** | Administrative Profiles & Archives → Documents Portal | Internal Server Error | route: /__irpa_gateway/api/admin-profile/stamp-image | status: 500
23. **Executive Director** | Administrative Profiles & Archives → Documents Portal | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | route: http://127.0.0.1:4174/ | status: console
24. **Executive Director** | Administrative Profiles & Archives → Procurement Portal | Internal Server Error | route: /__irpa_gateway/api/admin-profile/stamp-image | status: 500
25. **Executive Director** | Administrative Profiles & Archives → Procurement Portal | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | route: http://127.0.0.1:4174/ | status: console
26. **Executive Director** | portal → INVOICE | Issuance portal unavailable: INVOICE | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: form
27. **Executive Director** | portal → CASH_RECEIPT | Issuance portal unavailable: CASH_RECEIPT | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: form
28. **Executive Director** | portal → PAYMENT_VOUCHER | Issuance portal unavailable: PAYMENT_VOUCHER | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: form
29. **Executive Director** | Documents Retrieval → Actual Institutional Records | locator.click: Error: strict mode violation: getByRole('button', { name: 'Retrieve Archived Documents' }) resolved to 2 elements:     1) <button type="button" class="workflow-action-portal">Retrieve Archived Documents</button> aka getByLabel('Related governance modules').getByRole('button', { name: 'Retrieve Archived Documents' })     2) <button class="" type="button" aria-expanded="false">Retrieve Archived Documents</button> aka getByLabel('Controlled document archive').getByRole('button', { name: 'Retrieve Archived Documents' })  Call log: [2m  - waiting for getByRole('button', { name: 'Retrieve Archived Documents' })[22m  | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: view
30. **Board Secretary** | Meeting Portal
› → Documents Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
31. **Board Secretary** | Meeting Portal
› → Procurement Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
32. **Board Secretary** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
33. **Board Secretary** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
34. **Board Secretary** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
35. **Board Secretary** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
36. **Board Secretary** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
37. **Board Secretary** | Signature Portal → Procurement Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
38. **Board Secretary** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
39. **Board Secretary** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
40. **Board Secretary** | Grant Intelligence & Funding Opportunities → Documents Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
41. **Board Secretary** | Grant Intelligence & Funding Opportunities → Documents Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
42. **Board Secretary** | Grant Intelligence & Funding Opportunities → Procurement Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
43. **Board Secretary** | Grant Intelligence & Funding Opportunities → Procurement Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
44. **Dual-role** | Meeting Portal
› → Documents Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
45. **Dual-role** | Meeting Portal
› → Procurement Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
46. **Dual-role** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
47. **Dual-role** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
48. **Dual-role** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
49. **Dual-role** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
50. **Dual-role** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
51. **Dual-role** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
52. **Dual-role** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
53. **Dual-role** | Signature Portal → Procurement Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
54. **Dual-role** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
55. **Dual-role** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
56. **Dual-role** | Grant Intelligence & Funding Opportunities → Documents Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
57. **Dual-role** | Grant Intelligence & Funding Opportunities → Documents Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
58. **Dual-role** | Grant Intelligence & Funding Opportunities → Procurement Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
59. **Dual-role** | Grant Intelligence & Funding Opportunities → Procurement Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
60. **Dual-role** | Communication & Media Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
61. **Dual-role** | Communication & Media Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
62. **Dual-role** | Communication & Media Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
63. **Dual-role** | Administrative Profiles & Archives → Documents Portal | Internal Server Error | route: /__irpa_gateway/api/admin-profile/stamp-image | status: 500
64. **Dual-role** | Administrative Profiles & Archives → Documents Portal | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | route: http://127.0.0.1:4174/ | status: console
65. **Dual-role** | Administrative Profiles & Archives → Documents Portal | Internal Server Error | route: /__irpa_gateway/api/admin-profile/stamp-image | status: 500
66. **Dual-role** | Administrative Profiles & Archives → Documents Portal | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | route: http://127.0.0.1:4174/ | status: console
67. **Dual-role** | Administrative Profiles & Archives → Procurement Portal | Internal Server Error | route: /__irpa_gateway/api/admin-profile/stamp-image | status: 500
68. **Dual-role** | Administrative Profiles & Archives → Procurement Portal | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | route: http://127.0.0.1:4174/ | status: console
69. **Dual-role** | portal → INVOICE | Issuance portal unavailable: INVOICE | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: form
70. **Dual-role** | portal → CASH_RECEIPT | Issuance portal unavailable: CASH_RECEIPT | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: form
71. **Dual-role** | portal → PAYMENT_VOUCHER | Issuance portal unavailable: PAYMENT_VOUCHER | route: http://127.0.0.1:4174/#/documents/request-for-quotation | status: form
72. **Multi-role Administrator** | IT Operations Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
73. **Multi-role Administrator** | Authorization & Approvals Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
74. **Multi-role Administrator** | Board Members Registration Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
75. **Multi-role Administrator** | Dashboard → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
76. **Multi-role Administrator** | Documents Portal
› → Procurement Portal | Error: Source portal not selectable: Documents Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_module | route: http://127.0.0.1:4174/ | status: exception
77. **Multi-role Administrator** | Employee Payments Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
78. **Multi-role Administrator** | Induction & Orientation Portal
› → Documents Portal
› | Error: Source portal not selectable: Induction & Orientation Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-Syst | route: http://127.0.0.1:4174/ | status: exception
79. **Multi-role Administrator** | Induction & Orientation Portal
› → Procurement Portal | Error: Source portal not selectable: Induction & Orientation Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-Syst | route: http://127.0.0.1:4174/ | status: exception
80. **Multi-role Administrator** | Invitations Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
81. **Multi-role Administrator** | Job Description Administration → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
82. **Multi-role Administrator** | Meeting Portal
› → Documents Portal
› | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
83. **Multi-role Administrator** | Meeting Portal
› → Procurement Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
84. **Multi-role Administrator** | Members & Personnel Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
85. **Multi-role Administrator** | Members & Personnel Portal → Documents Portal
› | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
86. **Multi-role Administrator** | Members & Personnel Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
87. **Multi-role Administrator** | Policies and Strategic Plan Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
88. **Multi-role Administrator** | Research, Statistics and Knowledge Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
89. **Multi-role Administrator** | Risk Register Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
90. **Multi-role Administrator** | Role Descriptions → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
91. **Multi-role Administrator** | Signature Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
92. **Multi-role Administrator** | Signature Portal → Documents Portal
› | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
93. **Multi-role Administrator** | Signature Portal → Documents Portal
› | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
94. **Multi-role Administrator** | Signature Portal → Documents Portal
› | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
95. **Multi-role Administrator** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
96. **Multi-role Administrator** | Signature Portal → Procurement Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
97. **Multi-role Administrator** | Finance Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
98. **Multi-role Administrator** | Finance Portal → Documents Portal
› | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
99. **Multi-role Administrator** | Procurement Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
100. **Multi-role Administrator** | Audit Trail Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
101. **Multi-role Administrator** | Reports Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
102. **Multi-role Administrator** | Grant Intelligence & Funding Opportunities → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
103. **Multi-role Administrator** | Grant Intelligence & Funding Opportunities → Documents Portal
› | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
104. **Multi-role Administrator** | Grant Intelligence & Funding Opportunities → Documents Portal
› | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
105. **Multi-role Administrator** | Grant Intelligence & Funding Opportunities → Procurement Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
106. **Multi-role Administrator** | Grant Intelligence & Funding Opportunities → Procurement Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
107. **Multi-role Administrator** | Communication & Media Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
108. **Multi-role Administrator** | Communication & Media Portal → Documents Portal
› | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
109. **Multi-role Administrator** | Communication & Media Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
110. **Multi-role Administrator** | GIS Mapping Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
111. **Multi-role Administrator** | Add Administrator Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
112. **Multi-role Administrator** | Administrative Profiles & Archives → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
113. **Multi-role Administrator** | Auditors & Special Invitees → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
114. **Multi-role Administrator** | Department and Archive Registry → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
115. **Multi-role Administrator** | Department Portal Builder → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
116. **Multi-role Administrator** | Downloads Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
117. **Multi-role Administrator** | External Auditor Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
118. **Multi-role Administrator** | Settings Portal → Documents Portal
› | Portal transition failed or rendered blank outlet | route: http://127.0.0.1:4174/ | status: DOM
119. **Multi-role Administrator** | rapid-switch → Documents Portal
› | Rapid switch target unavailable | route: http://127.0.0.1:4174/ | status: exception
120. **Multi-role Administrator** | rapid-switch → Documents Portal
› | Rapid switch target unavailable | route: http://127.0.0.1:4174/ | status: exception
121. **Multi-role Administrator** | rapid-switch → Documents Portal
› | Rapid switch target unavailable | route: http://127.0.0.1:4174/ | status: exception
122. **Member** | Meeting Portal
› → Documents Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
123. **Member** | Meeting Portal
› → Procurement Portal | Error: Source portal not selectable: Meeting Portal ›     at file:///home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/tests/browser/portal-switch-matrix.spec.mjs:78:42     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/workerMain.js:310:9     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:305:11     at TimeoutManager.withRunnable (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/timeoutManager.js:67:14)     at TestInfoImpl._runWithTimeout (/home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/playwright/lib/worker/testInfo.js:303:7)     at /home/runner/work/IRPA-Digital-Board-Governance-System/IRPA-Digital-Board-Governance-System/node_modules/ | route: http://127.0.0.1:4174/ | status: exception
124. **Member** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
125. **Member** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
126. **Member** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
127. **Member** | Signature Portal → Documents Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
128. **Member** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
129. **Member** | Signature Portal → Documents Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
130. **Member** | Signature Portal → Procurement Portal | net::ERR_ABORTED | route: /google.firestore.v1.Firestore/Listen/channel | status: network-error
131. **Member** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
132. **Member** | Signature Portal → Procurement Portal | Failed to load resource: the server responded with a status of 401 (Unauthorized) | route: http://127.0.0.1:4174/ | status: console
133. **Member** | Grant Intelligence & Funding Opportunities → Documents Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
134. **Member** | Grant Intelligence & Funding Opportunities → Documents Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
135. **Member** | Grant Intelligence & Funding Opportunities → Documents Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
136. **Member** | Grant Intelligence & Funding Opportunities → Documents Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
137. **Member** | Grant Intelligence & Funding Opportunities → Procurement Portal | Failed to load resource: the server responded with a status of 401 () | route: http://127.0.0.1:4174/ | status: console
138. **Member** | Grant Intelligence & Funding Opportunities → Procurement Portal | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired.     at loadCrawlerResults (http://127.0.0.1:4174/assets/GrantIntelligencePortal-38f37c50d0d7-B2pHfvTc.js:304:31) | route: http://127.0.0.1:4174/ | status: console
139. **No-role** | rapid-switch → Meeting Portal
› | Rapid switch target unavailable | route: http://127.0.0.1:4174/ | status: exception
140. **No-role** | rapid-switch → Meeting Portal
› | Rapid switch target unavailable | route: http://127.0.0.1:4174/ | status: exception
