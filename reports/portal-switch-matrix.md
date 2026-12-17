# Portal-switch crash matrix evidence

- **Run:** [50042103466](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50042103466)
- **Commit:** [5cf94918c7226db621b6ecb710881e9f11ce0457](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/commit/5cf94918c7226db621b6ecb710881e9f11ce0457)
- **Pull request:** [#1336](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1336)
- **Current run artifact:** [diagnostics](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50042103466/artifacts)
- **Baseline artifact:** [run 50036180734 diagnostics](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040)

## Current authenticated matrix

- Enumerated cases: 30
- Results: 0 test results; 0 passed; 0 failed; 0 timed out; 0 skipped.
- Captured startup/outlet crashes: 0.

### Current-run startup crash details

_No startup-screen or portal-outlet crash was captured in the current Playwright JSON results._

### Current-run failures

_No failing or timed-out test results were recorded in the current Playwright JSON results._

## Baseline: classification of all 140 earlier failure records

- Baseline source: [run 50036180734](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734) and [its diagnostics artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040).
- Classification totals: A 0; B 78; C 62; total 140.
- Baseline console rows record the browser page URL rather than each failed request URL; the current matrix records full request URLs and HTTP statuses for relevant issuance APIs.

### A. Startup-screen crashes

_0 startup-screen crash records were captured in the earlier 140-failure baseline. The baseline therefore contains no exact crash message or component stack to attribute; current-run crash capture is enabled in the Playwright spec._

### B. Navigation, authorization and network failures

| Account | From portal | To portal | Route | Status | Error | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Executive Director | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Finance Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Communication & Media Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Communication & Media Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Communication & Media Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Administrative Profiles & Archives | Documents Portal | /__irpa_gateway/api/admin-profile/stamp-image | 500 | Internal Server Error | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Administrative Profiles & Archives | Documents Portal | http://127.0.0.1:4174/ | 500 | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Administrative Profiles & Archives | Documents Portal | /__irpa_gateway/api/admin-profile/stamp-image | 500 | Internal Server Error | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Administrative Profiles & Archives | Documents Portal | http://127.0.0.1:4174/ | 500 | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Administrative Profiles & Archives | Procurement Portal | /__irpa_gateway/api/admin-profile/stamp-image | 500 | Internal Server Error | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Administrative Profiles & Archives | Procurement Portal | http://127.0.0.1:4174/ | 500 | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | portal | INVOICE | http://127.0.0.1:4174/#/documents/request-for-quotation | form | Issuance portal unavailable: INVOICE | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | portal | CASH_RECEIPT | http://127.0.0.1:4174/#/documents/request-for-quotation | form | Issuance portal unavailable: CASH_RECEIPT | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | portal | PAYMENT_VOUCHER | http://127.0.0.1:4174/#/documents/request-for-quotation | form | Issuance portal unavailable: PAYMENT_VOUCHER | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Communication & Media Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Communication & Media Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Communication & Media Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Administrative Profiles & Archives | Documents Portal | /__irpa_gateway/api/admin-profile/stamp-image | 500 | Internal Server Error | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Administrative Profiles & Archives | Documents Portal | http://127.0.0.1:4174/ | 500 | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Administrative Profiles & Archives | Documents Portal | /__irpa_gateway/api/admin-profile/stamp-image | 500 | Internal Server Error | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Administrative Profiles & Archives | Documents Portal | http://127.0.0.1:4174/ | 500 | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Administrative Profiles & Archives | Procurement Portal | /__irpa_gateway/api/admin-profile/stamp-image | 500 | Internal Server Error | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Administrative Profiles & Archives | Procurement Portal | http://127.0.0.1:4174/ | 500 | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | portal | INVOICE | http://127.0.0.1:4174/#/documents/request-for-quotation | form | Issuance portal unavailable: INVOICE | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | portal | CASH_RECEIPT | http://127.0.0.1:4174/#/documents/request-for-quotation | form | Issuance portal unavailable: CASH_RECEIPT | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | portal | PAYMENT_VOUCHER | http://127.0.0.1:4174/#/documents/request-for-quotation | form | Issuance portal unavailable: PAYMENT_VOUCHER | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Members & Personnel Portal | Documents Portal › | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Members & Personnel Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Signature Portal | Documents Portal › | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Signature Portal | Documents Portal › | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Finance Portal | Documents Portal › | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Grant Intelligence & Funding Opportunities | Documents Portal › | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Grant Intelligence & Funding Opportunities | Documents Portal › | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Communication & Media Portal | Documents Portal › | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Communication & Media Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 (Unauthorized) | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Grant Intelligence & Funding Opportunities | Documents Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | 401 | Failed to load resource: the server responded with a status of 401 () | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Grant Intelligence & Funding Opportunities | Procurement Portal | http://127.0.0.1:4174/ | console | Crawler result retrieval failed Error: Firebase sign-in token is invalid or expired. | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |


### C. Test-harness and expected-navigation errors

| Account | From portal | To portal | Route | Status | Error | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Executive Director | Meeting Portal › | Documents Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Meeting Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Procurement Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Signature Portal | Procurement Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Executive Director | Documents Retrieval | Actual Institutional Records | http://127.0.0.1:4174/#/documents/request-for-quotation | view | locator.click: Error: strict mode violation: getByRole('button', { name: 'Retrieve Archived Documents' }) resolved to 2 elements: | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Meeting Portal › | Documents Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Meeting Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Board Secretary | Signature Portal | Procurement Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Meeting Portal › | Documents Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Meeting Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Dual-role | Signature Portal | Procurement Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | IT Operations Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Authorization & Approvals Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Board Members Registration Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Dashboard | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Documents Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Documents Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Employee Payments Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Induction & Orientation Portal › | Documents Portal › | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Induction & Orientation Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Induction & Orientation Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Induction & Orientation Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Invitations Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Job Description Administration | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Meeting Portal › | Documents Portal › | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Meeting Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Members & Personnel Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Policies and Strategic Plan Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Research, Statistics and Knowledge Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Risk Register Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Role Descriptions | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Signature Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Signature Portal | Documents Portal › | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Signature Portal | Procurement Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Finance Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Procurement Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Audit Trail Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Reports Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Grant Intelligence & Funding Opportunities | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Communication & Media Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | GIS Mapping Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Add Administrator Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Administrative Profiles & Archives | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Auditors & Special Invitees | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Department and Archive Registry | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Department Portal Builder | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Downloads Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | External Auditor Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | Settings Portal | Documents Portal › | http://127.0.0.1:4174/ | DOM | Portal transition failed or rendered blank outlet | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | rapid-switch | Documents Portal › | http://127.0.0.1:4174/ | exception | Rapid switch target unavailable | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | rapid-switch | Documents Portal › | http://127.0.0.1:4174/ | exception | Rapid switch target unavailable | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Multi-role Administrator | rapid-switch | Documents Portal › | http://127.0.0.1:4174/ | exception | Rapid switch target unavailable | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Meeting Portal › | Documents Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Meeting Portal › | Procurement Portal | http://127.0.0.1:4174/ | exception | Error: Source portal not selectable: Meeting Portal | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Documents Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| Member | Signature Portal | Procurement Portal | /google.firestore.v1.Firestore/Listen/channel | network-error | net::ERR_ABORTED | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| No-role | rapid-switch | Meeting Portal › | http://127.0.0.1:4174/ | exception | Rapid switch target unavailable | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |
| No-role | rapid-switch | Meeting Portal › | http://127.0.0.1:4174/ | exception | Rapid switch target unavailable | [baseline trace artifact](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/actions/runs/50036180734/artifacts/17108325040) |


## Relevant source and check links

- [Issuance declaration lint configuration](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/fix/issuance-portal-switch-crash-20261217/eslint.config.js)
- [Portal-switch Playwright spec](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/fix/issuance-portal-switch-crash-20261217/tests/browser/portal-switch-matrix.spec.mjs)
- [Portal-switch workflow](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/blob/fix/issuance-portal-switch-crash-20261217/.github/workflows/portal-switch-crash-matrix.yml)
- [PR #1336](https://github.com/irpa2412-bit/IRPA-Digital-Board-Governance-System/pull/1336)

## Playwright install output

~~~text
npm warn deprecated eslint@9.39.1: This version is no longer supported. Please see https://eslint.org/version-support for other options.

added 72 packages, removed 7 packages, and changed 72 packages in 21s
Installing dependencies...
Switching to root user to install dependencies...
Get:1 file:/etc/apt/apt-mirrors.txt Mirrorlist [152 B]
Get:6 https://packages.microsoft.com/ubuntu/24.04/prod noble InRelease [3600 B]
Get:7 https://packages.microsoft.com/ubuntu/24.04/prod noble/main amd64 Packages [977 kB]
Hit:2 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble InRelease
Get:3 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates InRelease [126 kB]
Get:4 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-backports InRelease [126 kB]
Get:5 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security InRelease [126 kB]
Get:8 https://packages.microsoft.com/ubuntu/24.04/prod noble/main arm64 Packages [899 kB]
Get:9 https://packages.microsoft.com/ubuntu/24.04/prod noble/main armhf Packages [12.7 kB]
Get:10 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 Packages [1549 kB]
Get:11 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main Translation-en [329 kB]
Get:12 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/universe amd64 Packages [1757 kB]
Get:13 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/universe Translation-en [363 kB]
Get:14 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/restricted amd64 Packages [2082 kB]
Get:15 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/restricted Translation-en [471 kB]
Get:16 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/multiverse amd64 Packages [50.7 kB]
Get:17 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/multiverse Translation-en [14.9 kB]
Get:18 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-backports/universe amd64 Packages [31.2 kB]
Get:19 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/main amd64 Packages [1315 kB]
Get:20 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/main Translation-en [261 kB]
Get:21 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/universe amd64 Packages [1292 kB]
Get:22 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/universe Translation-en [275 kB]
Get:23 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/restricted amd64 Packages [1979 kB]
Get:24 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/restricted Translation-en [451 kB]
Get:25 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/multiverse amd64 Packages [54.3 kB]
Get:26 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/multiverse Translation-en [13.5 kB]
Fetched 14.6 MB in 1s (11.7 MB/s)
Reading package lists...
Reading package lists...
Building dependency tree...
Reading state information...
libatk-bridge2.0-0t64 is already the newest version (2.52.0-1build1).
libatk-bridge2.0-0t64 set to manually installed.
libatk1.0-0t64 is already the newest version (2.52.0-1build1).
libatk1.0-0t64 set to manually installed.
libatspi2.0-0t64 is already the newest version (2.52.0-1build1).
libatspi2.0-0t64 set to manually installed.
libcairo2 is already the newest version (1.18.0-3build1).
libcairo2 set to manually installed.
libdrm2 is already the newest version (2.4.125-1ubuntu0.1~24.04.2).
libdrm2 set to manually installed.
libgbm1 is already the newest version (25.2.8-0ubuntu0.24.04.5).
libgbm1 set to manually installed.
libglib2.0-0t64 is already the newest version (2.80.0-6ubuntu3.10).
libglib2.0-0t64 set to manually installed.
libnspr4 is already the newest version (2:4.35-1.1build1).
libnspr4 set to manually installed.
libnss3 is already the newest version (2:3.98-1ubuntu0.3).
libnss3 set to manually installed.
libx11-6 is already the newest version (2:1.8.7-1ubuntu0.1).
libx11-6 set to manually installed.
libxcb1 is already the newest version (1.15-1ubuntu2).
libxcb1 set to manually installed.
libxcomposite1 is already the newest version (1:0.4.5-1build3).
libxcomposite1 set to manually installed.
libxdamage1 is already the newest version (1:1.1.6-1build1).
libxdamage1 set to manually installed.
libxext6 is already the newest version (2:1.3.4-1build2).
libxext6 set to manually installed.
libxfixes3 is already the newest version (1:6.0.0-2build1).
libxfixes3 set to manually installed.
libxkbcommon0 is already the newest version (1.6.0-1build1).
libxkbcommon0 set to manually installed.
libxrandr2 is already the newest version (2:1.5.2-2build1).
libxrandr2 set to manually installed.
xvfb is already the newest version (2:21.1.12-1ubuntu1.9).
fonts-noto-color-emoji is already the newest version (2.047-0ubuntu0.24.04.1).
libfontconfig1 is already the newest version (2.15.0-1.1ubuntu2).
libfontconfig1 set to manually installed.
libfreetype6 is already the newest version (2.13.2+dfsg-1ubuntu0.2).
libfreetype6 set to manually installed.
fonts-liberation is already the newest version (1:2.1.5-3).
fonts-liberation set to manually installed.
The following additional packages will be installed:
  dbus dbus-bin dbus-daemon dbus-session-bus-common dbus-system-bus-common
  dbus-user-session libasound2-data libpangocairo-1.0-0 libpangoft2-1.0-0
  xfonts-encodings xfonts-utils
Suggested packages:
  alsa-utils libasound2-plugins cups-common
Recommended packages:
  fonts-ipafont-mincho fonts-tlwg-loma alsa-ucm-conf alsa-topology-conf
The following NEW packages will be installed:
  fonts-freefont-ttf fonts-ipafont-gothic fonts-tlwg-loma-otf fonts-unifont
  fonts-wqy-zenhei xfonts-cyrillic xfonts-encodings xfonts-scalable
  xfonts-utils
The following packages will be upgraded:
  dbus dbus-bin dbus-daemon dbus-session-bus-common dbus-system-bus-common
  dbus-user-session libasound2-data libasound2t64 libcups2t64 libdbus-1-3
  libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0
13 upgraded, 9 newly installed, 0 to remove and 195 not upgraded.
Need to get 22.7 MB of archives.
After this operation, 79.6 MB of additional disk space will be used.
Get:1 file:/etc/apt/apt-mirrors.txt Mirrorlist [152 B]
Get:2 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/universe amd64 fonts-ipafont-gothic all 00303-21ubuntu1 [3513 kB]
Get:3 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 dbus-system-bus-common all 1.14.10-4ubuntu4.2 [82.4 kB]
Get:4 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 dbus-session-bus-common all 1.14.10-4ubuntu4.2 [81.2 kB]
Get:5 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 dbus-user-session amd64 1.14.10-4ubuntu4.2 [9968 B]
Get:6 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 dbus-daemon amd64 1.14.10-4ubuntu4.2 [118 kB]
Get:7 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 dbus-bin amd64 1.14.10-4ubuntu4.2 [39.3 kB]
Get:8 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 dbus amd64 1.14.10-4ubuntu4.2 [24.3 kB]
Get:9 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 libdbus-1-3 amd64 1.14.10-4ubuntu4.2 [211 kB]
Get:10 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/main amd64 fonts-freefont-ttf all 20211204+svn4273-2 [5641 kB]
Get:11 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/universe amd64 fonts-tlwg-loma-otf all 1:0.7.3-1 [107 kB]
Get:12 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/universe amd64 fonts-unifont all 1:15.1.01-1build1 [2993 kB]
Get:13 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/universe amd64 fonts-wqy-zenhei all 0.9.45-8 [7472 kB]
Get:14 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 libasound2t64 amd64 1.2.11-1ubuntu0.6 [397 kB]
Get:15 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-updates/main amd64 libasound2-data all 1.2.11-1ubuntu0.6 [21.8 kB]
Get:16 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/main amd64 libcups2t64 amd64 2.4.7-1.2ubuntu7.17 [275 kB]
Get:17 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/main amd64 libpangocairo-1.0-0 amd64 1.52.1+ds-1ubuntu0.24.04.1 [28.8 kB]
Get:18 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/main amd64 libpangoft2-1.0-0 amd64 1.52.1+ds-1ubuntu0.24.04.1 [42.6 kB]
Get:19 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble-security/main amd64 libpango-1.0-0 amd64 1.52.1+ds-1ubuntu0.24.04.1 [232 kB]
Get:20 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/main amd64 xfonts-encodings all 1:1.0.5-0ubuntu2 [578 kB]
Get:21 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/main amd64 xfonts-utils amd64 1:7.7+6build3 [94.4 kB]
Get:22 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/universe amd64 xfonts-cyrillic all 1:1.0.5+nmu1 [384 kB]
Get:23 http://us-east-1.ec2.archive.ubuntu.com/ubuntu noble/main amd64 xfonts-scalable all 1:1.0.3-1.3 [304 kB]
Fetched 22.7 MB in 0s (91.0 MB/s)
Selecting previously unselected package fonts-ipafont-gothic.
(Reading database ... (Reading database ... 5%(Reading database ... 10%(Reading database ... 15%(Reading database ... 20%(Reading database ... 25%(Reading database ... 30%(Reading database ... 35%(Reading database ... 40%(Reading database ... 45%(Reading database ... 50%(Reading database ... 55%(Reading database ... 60%(Reading database ... 65%(Reading database ... 70%(Reading database ... 75%(Reading database ... 80%(Reading database ... 85%(Reading database ... 90%(Reading database ... 95%(Reading database ... 100%(Reading database ... 216822 files and directories currently installed.)
Preparing to unpack .../00-fonts-ipafont-gothic_00303-21ubuntu1_all.deb ...
Unpacking fonts-ipafont-gothic (00303-21ubuntu1) ...
Preparing to unpack .../01-dbus-system-bus-common_1.14.10-4ubuntu4.2_all.deb ...
Unpacking dbus-system-bus-common (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Preparing to unpack .../02-dbus-session-bus-common_1.14.10-4ubuntu4.2_all.deb ...
Unpacking dbus-session-bus-common (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Preparing to unpack .../03-dbus-user-session_1.14.10-4ubuntu4.2_amd64.deb ...
Unpacking dbus-user-session (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Preparing to unpack .../04-dbus-daemon_1.14.10-4ubuntu4.2_amd64.deb ...
Unpacking dbus-daemon (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Preparing to unpack .../05-dbus-bin_1.14.10-4ubuntu4.2_amd64.deb ...
Unpacking dbus-bin (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Preparing to unpack .../06-dbus_1.14.10-4ubuntu4.2_amd64.deb ...
Unpacking dbus (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Preparing to unpack .../07-libdbus-1-3_1.14.10-4ubuntu4.2_amd64.deb ...
Unpacking libdbus-1-3:amd64 (1.14.10-4ubuntu4.2) over (1.14.10-4ubuntu4.1) ...
Selecting previously unselected package fonts-freefont-ttf.
Preparing to unpack .../08-fonts-freefont-ttf_20211204+svn4273-2_all.deb ...
Unpacking fonts-freefont-ttf (20211204+svn4273-2) ...
Selecting previously unselected package fonts-tlwg-loma-otf.
Preparing to unpack .../09-fonts-tlwg-loma-otf_1%3a0.7.3-1_all.deb ...
Unpacking fonts-tlwg-loma-otf (1:0.7.3-1) ...
Selecting previously unselected package fonts-unifont.
Preparing to unpack .../10-fonts-unifont_1%3a15.1.01-1build1_all.deb ...
Unpacking fonts-unifont (1:15.1.01-1build1) ...
Selecting previously unselected package fonts-wqy-zenhei.
Preparing to unpack .../11-fonts-wqy-zenhei_0.9.45-8_all.deb ...
Unpacking fonts-wqy-zenhei (0.9.45-8) ...
Preparing to unpack .../12-libasound2t64_1.2.11-1ubuntu0.6_amd64.deb ...
Unpacking libasound2t64:amd64 (1.2.11-1ubuntu0.6) over (1.2.11-1ubuntu0.5) ...
Preparing to unpack .../13-libasound2-data_1.2.11-1ubuntu0.6_all.deb ...
Unpacking libasound2-data (1.2.11-1ubuntu0.6) over (1.2.11-1ubuntu0.5) ...
Preparing to unpack .../14-libcups2t64_2.4.7-1.2ubuntu7.17_amd64.deb ...
Unpacking libcups2t64:amd64 (2.4.7-1.2ubuntu7.17) over (2.4.7-1.2ubuntu7.14) ...
Preparing to unpack .../15-libpangocairo-1.0-0_1.52.1+ds-1ubuntu0.24.04.1_amd64.deb ...
Unpacking libpangocairo-1.0-0:amd64 (1.52.1+ds-1ubuntu0.24.04.1) over (1.52.1+ds-1build1) ...
Preparing to unpack .../16-libpangoft2-1.0-0_1.52.1+ds-1ubuntu0.24.04.1_amd64.deb ...
Unpacking libpangoft2-1.0-0:amd64 (1.52.1+ds-1ubuntu0.24.04.1) over (1.52.1+ds-1build1) ...
Preparing to unpack .../17-libpango-1.0-0_1.52.1+ds-1ubuntu0.24.04.1_amd64.deb ...
Unpacking libpango-1.0-0:amd64 (1.52.1+ds-1ubuntu0.24.04.1) over (1.52.1+ds-1build1) ...
Selecting previously unselected package xfonts-encodings.
Preparing to unpack .../18-xfonts-encodings_1%3a1.0.5-0ubuntu2_all.deb ...
Unpacking xfonts-encodings (1:1.0.5-0ubuntu2) ...
Selecting previously unselected package xfonts-utils.
Preparing to unpack .../19-xfonts-utils_1%3a7.7+6build3_amd64.deb ...
Unpacking xfonts-utils (1:7.7+6build3) ...
Selecting previously unselected package xfonts-cyrillic.
Preparing to unpack .../20-xfonts-cyrillic_1%3a1.0.5+nmu1_all.deb ...
Unpacking xfonts-cyrillic (1:1.0.5+nmu1) ...
Selecting previously unselected package xfonts-scalable.
Preparing to unpack .../21-xfonts-scalable_1%3a1.0.3-1.3_all.deb ...
Unpacking xfonts-scalable (1:1.0.3-1.3) ...
Setting up libpango-1.0-0:amd64 (1.52.1+ds-1ubuntu0.24.04.1) ...
Setting up fonts-wqy-zenhei (0.9.45-8) ...
Setting up fonts-freefont-ttf (20211204+svn4273-2) ...
Setting up libasound2-data (1.2.11-1ubuntu0.6) ...
Setting up libasound2t64:amd64 (1.2.11-1ubuntu0.6) ...
Setting up fonts-tlwg-loma-otf (1:0.7.3-1) ...
Setting up libdbus-1-3:amd64 (1.14.10-4ubuntu4.2) ...
Setting up xfonts-encodings (1:1.0.5-0ubuntu2) ...
Setting up fonts-ipafont-gothic (00303-21ubuntu1) ...
update-alternatives: using /usr/share/fonts/opentype/ipafont-gothic/ipag.ttf to provide /usr/share/fonts/truetype/fonts-japanese-gothic.ttf (fonts-japanese-gothic.ttf) in auto mode
Setting up dbus-session-bus-common (1.14.10-4ubuntu4.2) ...
Setting up libpangoft2-1.0-0:amd64 (1.52.1+ds-1ubuntu0.24.04.1) ...
Setting up dbus-system-bus-common (1.14.10-4ubuntu4.2) ...
Setting up libcups2t64:amd64 (2.4.7-1.2ubuntu7.17) ...
Setting up dbus-bin (1.14.10-4ubuntu4.2) ...
Setting up libpangocairo-1.0-0:amd64 (1.52.1+ds-1ubuntu0.24.04.1) ...
Setting up fonts-unifont (1:15.1.01-1build1) ...
Setting up dbus-daemon (1.14.10-4ubuntu4.2) ...
Setting up xfonts-utils (1:7.7+6build3) ...
Setting up dbus-user-session (1.14.10-4ubuntu4.2) ...
Setting up dbus (1.14.10-4ubuntu4.2) ...
A reboot is required to replace the running dbus-daemon.
Please reboot the system when convenient.
Setting up xfonts-cyrillic (1:1.0.5+nmu1) ...
Setting up xfonts-scalable (1:1.0.3-1.3) ...
Processing triggers for libc-bin (2.39-0ubuntu8.12) ...
Processing triggers for man-db (2.12.0-4build2) ...
Not building database; man-db/auto-update is not 'true'.
Processing triggers for fontconfig (2.15.0-1.1ubuntu2) ...

Running kernel seems to be up-to-date.

Restarting services...

Service restarts being deferred:
 /etc/needrestart/restart.d/dbus.service
 systemctl restart networkd-dispatcher.service

No containers need to be restarted.

No user sessions are running outdated binaries.

No VM guests are running outdated hypervisor (qemu) binaries on this host.
Downloading Chromium 141.0.7390.37 (playwright build v1194) from https://cdn.playwright.dev/dbazure/download/playwright/builds/chromium/1194/chromium-linux.zip
|                                                                                |   0% of 173.9 MiB
|■■■■■■■■                                                                        |  10% of 173.9 MiB
|■■■■■■■■■■■■■■■■                                                                |  20% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■                                                        |  30% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                                |  40% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                        |  50% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                |  60% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                        |  70% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                |  80% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■        |  90% of 173.9 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■| 100% of 173.9 MiB
Chromium 141.0.7390.37 (playwright build v1194) downloaded to /home/runner/.cache/ms-playwright/chromium-1194
Downloading FFMPEG playwright build v1011 from https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-linux.zip
|                                                                                |   0% of 2.3 MiB
|■■■■■■■■                                                                        |  10% of 2.3 MiB
|■■■■■■■■■■■■■■■■                                                                |  20% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■                                                        |  30% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                                |  40% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                        |  50% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                |  60% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                        |  70% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                |  80% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■        |  90% of 2.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■| 100% of 2.3 MiB
FFMPEG playwright build v1011 downloaded to /home/runner/.cache/ms-playwright/ffmpeg-1011
Downloading Chromium Headless Shell 141.0.7390.37 (playwright build v1194) from https://cdn.playwright.dev/dbazure/download/playwright/builds/chromium/1194/chromium-headless-shell-linux.zip
|                                                                                |   0% of 104.3 MiB
|■■■■■■■■                                                                        |  10% of 104.3 MiB
|■■■■■■■■■■■■■■■■                                                                |  20% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■                                                        |  30% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                                |  40% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                        |  50% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                                |  60% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                        |  70% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■                |  80% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■        |  90% of 104.3 MiB
|■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■| 100% of 104.3 MiB
Chromium Headless Shell 141.0.7390.37 (playwright build v1194) downloaded to /home/runner/.cache/ms-playwright/chromium_headless_shell-1194
~~~

## Playwright test enumeration output

~~~text
Listing tests:
  portal-switch-matrix.spec.mjs:134:7 › Executive Director › Documents and Document Register
  portal-switch-matrix.spec.mjs:134:7 › Executive Director › Document Governance and Requests
  portal-switch-matrix.spec.mjs:134:7 › Executive Director › Procurement
  portal-switch-matrix.spec.mjs:134:7 › Executive Director › Quotation RFQ
  portal-switch-matrix.spec.mjs:134:7 › Executive Director › Invoice Cash Receipt Payment Voucher
  portal-switch-matrix.spec.mjs:134:7 › Executive Director › Actual Institutional Records and rapid switching
  portal-switch-matrix.spec.mjs:134:7 › Board Secretary › Documents and Document Register
  portal-switch-matrix.spec.mjs:134:7 › Board Secretary › Document Governance and Requests
  portal-switch-matrix.spec.mjs:134:7 › Board Secretary › Procurement
  portal-switch-matrix.spec.mjs:134:7 › Board Secretary › Quotation RFQ
  portal-switch-matrix.spec.mjs:134:7 › Board Secretary › Invoice Cash Receipt Payment Voucher
  portal-switch-matrix.spec.mjs:134:7 › Board Secretary › Actual Institutional Records and rapid switching
  portal-switch-matrix.spec.mjs:134:7 › Dual-role › Documents and Document Register
  portal-switch-matrix.spec.mjs:134:7 › Dual-role › Document Governance and Requests
  portal-switch-matrix.spec.mjs:134:7 › Dual-role › Procurement
  portal-switch-matrix.spec.mjs:134:7 › Dual-role › Quotation RFQ
  portal-switch-matrix.spec.mjs:134:7 › Dual-role › Invoice Cash Receipt Payment Voucher
  portal-switch-matrix.spec.mjs:134:7 › Dual-role › Actual Institutional Records and rapid switching
  portal-switch-matrix.spec.mjs:134:7 › Multi-role Administrator › Documents and Document Register
  portal-switch-matrix.spec.mjs:134:7 › Multi-role Administrator › Document Governance and Requests
  portal-switch-matrix.spec.mjs:134:7 › Multi-role Administrator › Procurement
  portal-switch-matrix.spec.mjs:134:7 › Multi-role Administrator › Quotation RFQ
  portal-switch-matrix.spec.mjs:134:7 › Multi-role Administrator › Invoice Cash Receipt Payment Voucher
  portal-switch-matrix.spec.mjs:134:7 › Multi-role Administrator › Actual Institutional Records and rapid switching
  portal-switch-matrix.spec.mjs:134:7 › No-role › Documents and Document Register
  portal-switch-matrix.spec.mjs:134:7 › No-role › Document Governance and Requests
  portal-switch-matrix.spec.mjs:134:7 › No-role › Procurement
  portal-switch-matrix.spec.mjs:134:7 › No-role › Quotation RFQ
  portal-switch-matrix.spec.mjs:134:7 › No-role › Invoice Cash Receipt Payment Voucher
  portal-switch-matrix.spec.mjs:134:7 › No-role › Actual Institutional Records and rapid switching
Total: 30 tests in 1 file
~~~

## Authenticated matrix command output

~~~text
~~~
