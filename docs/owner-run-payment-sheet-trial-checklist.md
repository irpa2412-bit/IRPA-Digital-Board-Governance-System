# Owner-run confidential payment-sheet TRIAL checklist

**Owner execution only.** This checklist is not an assistant-run trial. No assistant may create records, send invitations, open links, sign, or log in to production. Run only in the owner-approved isolated test environment. Never use payroll or real payment data.

## Synthetic fixture

| Row | Display label | Amount | Synthetic particulars | Inbox |
|---|---|---:|---|---|
| 1 | Trial Signer A | TZS 12,500 | TEST-MOBILE / 0000000001 | [OWNER-CONTROLLED-SIGNER-1-INBOX] |
| 2 | Trial Signer B | TZS 23,750 | TEST-BANK / TEST-ACCOUNT-0002 | [OWNER-CONTROLLED-SIGNER-2-INBOX] |
| 3 | Trial Signer C | TZS 8,900 | TEST-MOBILE / 0000000003 | [OWNER-CONTROLLED-SIGNER-3-INBOX] |

Use a separate owner-controlled inbox for the document owner. These labels and particulars are invented test values only.

## Owner sequence — 12 steps

1. **Isolate the environment.** Use the approved non-production test Worker and a test-only Firebase project. Confirm the Worker is not the production host, Gateway `systemSettings/actualDataAccess` is CLOSED, and no real payroll file or real recipient address is present. Expected: the test is isolated and all records will default to TRIAL.
2. **Enable the payment route for this test only.** Set PAYMENT_SHEET_MODULE_ENABLED=true on the isolated test Worker using the owner's approved deployment procedure. Keep systemSettings/actualDataAccess CLOSED. Expected: only the payment-sheet module is enabled; ESIGN_MODULE_ENABLED remains independent.
3. **Prepare the synthetic sheet.** Upload the invented source and assign the three fixture rows, amounts and synthetic particulars. Expected: the saved record has recordOrigin=TRIAL, environment=TRIAL, trialData=true, fixture=true, a non-empty fixtureRunId, and confidentialityLevel=L2.
4. **Check the owner view.** Open the owner collection using the owner-controlled inbox and fresh email verification. Expected: the owner sees all three rows; the read is recorded in paymentSheets_audit with office, actor UID, capacity and time, but no amounts, names or particulars in that audit event.
5. **Send invitations from the owner account.** Dispatch only to the three controlled test inboxes. Expected: each invitation contains only its recipient's secure link; no source PDF or payment particulars are attached.
6. **Test signer 1's own copy on a phone.** On an owner-controlled test phone, use a 390×844 CSS-pixel viewport (also check 360×800 when available) and open signer 1's invitation. Start timing when the invitation link is opened; the authenticated signing page and masked copy must be visible in under 60 seconds, excluding inbox-delivery time. Expected: no horizontal scrolling or clipped row; only Trial Signer A's row, allowed shared header fields and its own signature area are visible. Record elapsed time using the synthetic fixture only.
7. **Test cross-signer denial.** While still on the phone as signer 1, attempt to request signer 2's and signer 3's copy routes by changing the signer identifier, and attempt to redeem either other invitation. Expected: each request returns 403/404 with no PDF bytes and no other signer's name, amount or particulars. The owner records the result; no screenshot should contain live personal data.
8. **Complete the three signatures independently.** Each signer uses only their own controlled inbox and session. Expected: each signature changes only that signer's row; the other two rows remain pending until their own signers complete.
9. **Verify PDF sanitisation.** Inspect each signer copy and the generated Finance PDF. Expected: no source-PDF hidden layer, attachments, form fields, XMP metadata, author, title or other source metadata is present in non-owner copies.
10. **Review the audit trail.** Verify the ED and Director Internal Oversight views resolve through their office-authority paths; verify a non-designated Finance office is denied and the sheet's designated Finance office is allowed. As the document owner, request GET /api/payment-sheets/{id}/audit. Expected: source/full-sheet/Finance-PDF reads and owner/oversight reads appear with actor office, actor UID, capacity and timestamp. Events contain no names, amounts, mobile numbers, bank details or particulars.
11. **Clean the TRIAL record.** As the authenticated document owner, call POST /api/payment-sheets/{id}/cleanup-trial. Expected: only a record with all TRIAL/fixture markers can be removed; its payment-sheet artifacts are deleted; the paymentSheets_audit history remains. The route refuses ACTUAL or incompletely marked records and retains paymentSheets_audit tombstones.
12. **Switch the route OFF.** Set PAYMENT_SHEET_MODULE_ENABLED=false on the isolated test Worker and redeploy using the owner's approved process. Confirm the route returns 404 before context creation. Keep systemSettings/actualDataAccess CLOSED. Expected: the payment route is disabled again.

**Performance acceptance:** Each of the three signers must reach their own authenticated mobile signing page and masked copy within 60 seconds of opening their invitation (inbox-delivery latency is excluded). If any signer exceeds the threshold, record the measured duration and stop for owner review before proceeding with further signatures. Do not use real names, numbers, inboxes or payment data.

**Stop conditions:** any missing TRIAL marker, signer cross-access, audit event containing payment data, failed artifact deletion, unexpected Finance access, or live/production host detection stops the test. Do not switch on the actual-data setting for this synthetic trial.
