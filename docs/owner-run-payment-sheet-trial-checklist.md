# Owner-run confidential payment-sheet TRIAL checklist

**Owner execution only.** No assistant may create records, send invitations, open signer/owner links, sign, or access production. Use only an isolated non-production Worker and test Firebase project. No payroll, real names, or real payment data.

**Synthetic rows:** Trial Signer A — TZS 12,500 — TEST-MOBILE/0000000001 — [OWNER-CONTROLLED-SIGNER-1-INBOX]; Trial Signer B — TZS 23,750 — TEST-BANK/TEST-ACCOUNT-0002 — [OWNER-CONTROLLED-SIGNER-2-INBOX]; Trial Signer C — TZS 8,900 — TEST-MOBILE/0000000003 — [OWNER-CONTROLLED-SIGNER-3-INBOX]. Use a separate owner-controlled inbox.

## Owner sequence — 12 steps

1. **Isolate.** Confirm the test Worker and test Firebase project are non-production, the actual-data setting `systemSettings/actualDataAccess` is CLOSED, and only invented test data is present. Expected: every new record defaults to TRIAL.
2. **Enable for this test only.** Set `PAYMENT_SHEET_MODULE_ENABLED=true` on the isolated test Worker; leave `ESIGN_MODULE_ENABLED` unchanged and the actual-data setting CLOSED. Expected: only the payment-sheet module is enabled.
3. **Prepare.** Upload the synthetic source and enter the three rows. Expected record markers: `recordOrigin=TRIAL`, `environment=TRIAL`, `trialData=true`, `fixture=true`, non-empty `fixtureRunId`, `confidentialityLevel=L2`.
4. **Owner view.** Open the owner collection using the owner inbox and fresh email verification. Expected: all three rows appear; an owner-read audit event is written without names, amounts, or particulars.
5. **Dispatch.** From the owner account, send only to the three controlled signer inboxes. Expected: one link-only invitation per signer; no source PDF or payment particulars in email.
6. **Signer 1 mobile check.** Open Signer 1's own link at 390×844 (also 360×800 if available). Expected within 60 seconds of link opening: only Signer 1's row, permitted shared headings, and Signer 1's signature area are visible; no horizontal scrolling.
7. **Cross-signer denial.** While authenticated as Signer 1, request Signer 2's and Signer 3's copy endpoints and try their invitation tokens. Expected: all four attempts return 403/404, no PDF bytes, and no other signer's name, amount, or particulars.
8. **Other signers.** Signers 2 and 3 independently use only their own inboxes/sessions. Expected: each sees only their own row; signing one row does not change the other rows.
9. **Copy inspection.** Inspect each signer PDF and the generated Finance PDF. Expected: non-owner copies contain no source hidden layers, fonts/text layer, annotations, attachments, form fields, XMP/catalog actions, or source metadata.
10. **Audit and offices.** As owner, read `GET /api/payment-sheets/{id}/audit`. Verify source-PDF, full-sheet, owner-collection, ED/DIO oversight, and Finance-PDF reads show actor office, UID, capacity, and time, with no personal/payment fields. Confirm ED and Director Internal Oversight resolve through their offices; a non-designated Finance office is denied and the sheet's designated Finance office is allowed.
11. **Clean up.** As document owner, call `POST /api/payment-sheets/{id}/cleanup-trial`. Expected: only fully marked TRIAL data and its payment artifacts are deleted; the minimal `paymentSheets_audit` cleanup history remains.
12. **Disable.** Set `PAYMENT_SHEET_MODULE_ENABLED=false` on the isolated test Worker and redeploy it. Expected: the payment route returns 404 before context creation. Keep actual-data access CLOSED.

**Stop conditions:** missing TRIAL/L2 markers, cross-signer access, audit events containing personal/payment data, unexpected Finance access, cleanup failure, or any indication that the test reached production. Do not open the actual-data gate for this synthetic trial.
