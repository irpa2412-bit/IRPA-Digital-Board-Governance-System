# IRPA-DBGS — KCB Bank Transfer and Reconciliation Connection

**Status:** implementation branch prepared; Gateway feature flag OFF; no KCB credentials, production connection or deployment configured.

## Target

The connector targets KCB Bank Tanzania through KCB BUNI. The BUNI developer portal exposes a country selector that includes Tanzania. Select **Tanzania** before subscribing to the APIs; do not use a Kenya API product or request schema for this integration.

Official resources:

- BUNI developer portal: https://sandbox.buni.kcbgroup.com/devportal/
- BUNI API catalogue: https://buni.kcbgroup.com/discover-apis
- BUNI Getting Started: https://buni.kcbgroup.com/getting-started
- BUNI FAQs: https://buni.kcbgroup.com/faqs/
- BUNI support: buni@kcbgroup.com

## Workflow implemented

1. Finance selects a source Payment Sheet from the Signature Portal → Finance archive.
2. Gateway checks the source row is AUTHORISED, confirmed, unflagged, a bank-account payment and READY_FOR_PAYMENT.
3. Gateway verifies that the signed source PDF and Finance archive PDF are both valid PDF bytes and have matching SHA-256 hashes.
4. Gateway decrypts the payee details in memory and stores a separately encrypted beneficiary copy in financeBankTransfers. Account numbers are not returned to the Finance UI or stored in plaintext in the new transfer register.
5. Finance maker prepares a single-currency batch. The same user cannot verify it.
6. The most senior eligible active Finance officer other than the preparer independently verifies the batch. The Gateway resolves current Employee Register appointments and numeric seniority rank; if rank or current appointment evidence is missing or ambiguous, verification fails closed.
7. The current DIO office-holder independently checks or rejects the Finance-verified batch.
8. The current ED office-holder reviews the DIO-checked batch, gives final authorisation and dispatches the transaction to KCB in the same authenticated action. The ED is recorded as both final authoriser and disbursing initiator. There is no separate Finance bank-submission stage.
9. The BUNI adapter submits each transfer using the configured KCB Tanzania API mapping. A successful HTTP submission is recorded as PROCESSING, never PAID.
10. Finance can query the individual KCB transaction status. Only an explicit configured final-success status from the KCB status API, or an exact settled debit match from a bank statement, can change a transfer to PAID.
11. Finance can import a statement CSV. Exact matches require IRPA reference, amount, currency, DEBIT direction and SETTLED status. Duplicate, ambiguous, unmatched, non-debit and non-settled rows remain exceptions.

No retry is automated. A timeout or uncertain provider response is recorded as UNKNOWN and must be resolved through a controlled KCB status enquiry and reconciliation. Finance may investigate and reconcile the outcome but cannot resubmit or initiate a replacement bank instruction. Any later dispatch must be a separately reviewed batch and must pass the complete Finance verification → DIO check → ED final-authorisation and dispatch sequence.

## KCB onboarding sequence

1. Register an IRPA developer application in the BUNI sandbox portal.
2. Select **Tanzania** in the API country selector.
3. Subscribe the application to the Tanzania **Send Money / Funds Disbursement** product and the relevant transaction-status, transaction-query, statement/reconciliation and account-validation products available to the IRPA application.
4. Use BUNI's Try Out facility with the Sandbox key type and test data. Retain the KCB-issued request/response examples and API product version.
5. Obtain written confirmation from KCB that the selected product supports transfers from IRPA's KCB Tanzania operating account to the intended beneficiary banks, including any local bank code, account validation, limits, fees, maker/checker requirements and callback security.
6. Complete the connector contract mapping below and run the integration tests against KCB sandbox/UAT.
7. After successful tests, request production access through BUNI support. KCB's published FAQ says a KCB or VOOMA account is required for the business to use the APIs in production.
8. Production configuration must be entered by the authorised IRPA/Cloudflare owner using the separately issued production values. Do not send client secrets, access tokens, bank login credentials, PINs or account security data through chat or source code.

BUNI's public Getting Started guide documents OAuth client-credentials token creation using HTTP Basic authentication and a form-encoded grant_type=client_credentials request to https://uat.buni.kcbgroup.com/token. Confirm the precise host and credentials issued for the Tanzania product in IRPA's BUNI account before configuration.

## Gateway configuration contract

The module reads the following server-side settings. None are configured by this implementation PR.

| Setting | Purpose |
|---|---|
| KCB_BANK_TRANSFER_MODULE_ENABLED | Gateway feature switch; keep false / unset until owner enables after acceptance |
| KCB_BUNI_ENVIRONMENT | SANDBOX, UAT or PRODUCTION |
| KCB_BUNI_BASE_URL | Exact HTTPS API host issued for the selected BUNI environment |
| KCB_BUNI_TOKEN_URL | Exact HTTPS token endpoint issued by KCB; UAT public guide shows /token |
| KCB_BUNI_CLIENT_ID | KCB-issued client ID; server-side secret/config only |
| KCB_BUNI_CLIENT_SECRET | KCB-issued client secret; Cloudflare secret only |
| KCB_BUNI_TRANSFER_CONTRACT_JSON | Non-secret, versioned request/response field mapping taken from the subscribed KCB API specification |
| KCB_BUNI_PRODUCTION_APPROVED | Must be explicitly set to true only after KCB production approval and owner authorisation |
| IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY | Existing IRPA payment-particulars encryption key; not created or changed by this work |

The adapter rejects non-HTTPS endpoints and hosts outside the configured KCB BUNI allowlist. It does not accept arbitrary third-party API hosts.

### Transfer contract mapping

KCB's public site exposes the API product catalogue, but the full Tanzania request/response schema is only available after selecting the country and subscribing to the relevant product in the developer portal. The implementation therefore does not invent KCB endpoint paths or field names.

KCB_BUNI_TRANSFER_CONTRACT_JSON uses this version-1 shape:

    {
      "version": 1,
      "transfer": {
        "path": "/<exact Tanzania transfer path from KCB>",
        "requestTemplate": {
          "<KCB request field>": "{{transfer.reference}}"
        }
      },
      "status": {
        "path": "/<exact Tanzania transaction-status path from KCB>",
        "requestTemplate": {
          "<KCB request field>": "{{transfer.reference}}"
        }
      },
      "response": {
        "transferReferencePath": "<dot.path.to.provider.reference>",
        "transferStatusPath": "<dot.path.to.acceptance.code>",
        "statusPath": "<dot.path.to.final.transaction.status>",
        "bankReferencePath": "<dot.path.to.bank.reference>",
        "statusMap": {
          "<KCB pending value>": "PROCESSING",
          "<KCB final successful value>": "PAID",
          "<KCB rejected value>": "FAILED",
          "<KCB reversed value>": "REVERSED"
        }
      }
    }

Template values may use only these server-generated context paths:

- batch.reference, batch.id, batch.currency, batch.totalAmount
- transfer.reference, transfer.id, transfer.amount, transfer.currency, transfer.payee
- beneficiary.bankName, beneficiary.bankCountry, beneficiary.bankCountryName, beneficiary.bankCode, beneficiary.routingCode, beneficiary.accountName, beneficiary.accountNumber, beneficiary.branch, beneficiary.swiftCode
- source.paymentSheetId, source.signerId, source.signedHash

KCB's exact endpoint paths, field names, status values and beneficiary validation requirements must be copied from the subscribed Tanzania API specification. Never map an acceptance/queued response to PAID; only map a KCB final-status result to PAID.

## Mandatory role-separated bank transfer control

This PR implements the KCB payment extension and its separate ED and DIO profile views in the codebase; it does not install or activate them in the live system. Current office-holder authority is verified by the Gateway at action time. A profile display does not itself grant authority.

1. **Prepared by — Finance:** an authorised Finance officer creates the batch from current Gateway-verified authorised Payment Sheet rows.
2. **Finance verified by — senior Finance:** a different eligible and more senior Finance officer independently verifies the payee, amount, currency, source authorisation, signed/archive hashes and encrypted beneficiary particulars.
3. **DIO checked by — Director Internal Oversight:** the current DIO office-holder independently checks or rejects the Finance-verified batch. The preparer and Finance verifier cannot perform this stage.
4. **Authorised and disbursed by — Executive Director:** the current ED office-holder inspects the DIO-checked batch, records final institutional authorisation and dispatches the transaction to KCB in the same authenticated action. The ED is recorded as both `authorisedByUid` and `initiatedByUid`. The ED cannot prepare, perform senior Finance verification or perform the DIO check. There is no separate Finance bank-submission stage.

Each stage is authenticated, attributed to a UID and timestamped in the batch and audit trail. The Gateway checks current office-holder authority for ED and DIO at action time, and rejects role reuse. The transfer snapshot and source records are revalidated immediately before the ED-controlled dispatch to KCB.

Every KCB operational route requires a verified IRPA account and a Firebase ID token showing that the current sign-in completed a second factor; merely enrolling a factor is insufficient. Operational workspace access also requires the current payment access declaration. Routes that perform payment actions or expose batch/transfer details apply the fresh verified-email gate. These controls do not replace KCB's own mandate, signing rules or bank-side authorisation process.

A KCB request response is not proof of settlement. Reconciliation remains separate. UNKNOWN outcomes must be resolved through controlled status enquiry/reconciliation; automatic retries are prohibited.

## Final transfer protection layer

The final bank dispatch is reserved to the current ED office-holder after independent Finance preparation, senior Finance verification and DIO checking:

1. A maker can only prepare a DRAFT batch and submit it for independent review.
2. The most senior eligible active Finance officer other than the preparer verifies the batch. Gateway resolves current Employee Register appointments and numeric seniority rank, then hashes a canonical snapshot of every prepared transfer row, including payee-row identity, amount, currency, source signed/archive hashes, particulars version and encrypted beneficiary particulars.
3. The current DIO office-holder must independently check or reject the Finance-verified batch. The DIO cannot be the preparer or Finance verifier.
4. The ED must open a separate final-review panel. It displays the exact batch reference, Payment Sheet, origin, payee names, individual amounts, total and transfer count.
5. The ED must type the exact phrase `SEND <batch-reference> <total-amount> <currency>` before the final submission control becomes active. The Gateway independently validates this phrase; the browser is not trusted to enforce the confirmation.
6. Before any KCB request, Gateway recomputes the approved snapshot and rejects the batch if any transfer row, amount, currency or encrypted beneficiary payload has changed. A changed batch must be rejected and prepared again for a new independent review.
7. The ED's final authorisation action dispatches the transaction to KCB. No separate Finance operator may submit it. Missing confirmation, missing/changed rows, or a mismatch in total/currency blocks dispatch.
8. Existing idempotency and UNKNOWN-state controls remain in force. An uncertain result is never automatically retried; Finance may query KCB and reconcile the result but cannot resubmit the transaction.

The confirmation phrase is an accidental-action safeguard, not a replacement for the authenticated ED identity, fresh verified email, independent Finance verification, DIO check, KCB mandate/signatory controls or production activation approval.

## Data and security controls

- New Gateway-only collections: financeBankTransfers, financeBankTransferBatches, financeReconciliations, financeBankTransferAudit.
- Read-only source access to paymentSheets and private payment-sheets/ archive objects.
- No new Firestore rules or client-side direct writes.
- Every KCB operational action requires the officer's verified Firebase identity, a completed Firebase two-factor sign-in, fresh verified-email validation and acknowledgement of the current payment access declaration. The declaration does not grant operational authority.
- Finance maker and the most senior eligible active Finance verifier (excluding the maker) must be different UIDs. The verifier is resolved from the current Employee Register appointment and numeric seniority rank; missing or ambiguous rank evidence fails closed.
- The ED must be a different UID from the Finance preparer, senior Finance verifier and DIO checker.
- The ED is the final disbursing authority; no separate Finance bank-submission role exists after ED authorisation.
- Source signed/archive hashes and Payment Sheet particulars version are rechecked before any external submission.
- TRIAL records may only be submitted to non-production KCB environments. ACTUAL records require the verified IRPA ACTUAL data gate and KCB PRODUCTION environment.
- Beneficiary data is encrypted at rest in the transfer register and excluded from the UI summary.
- Legacy batches carrying only the former `APPROVED` status are not eligible for ED dispatch because that state does not prove the required DIO check; they must be returned for controlled review and rebuilt under the current four-stage workflow.
- No automatic batch payment execution, no retry of unknown transactions, and no PAID status from submission response alone.
- The module and Gateway routes remain OFF by default. This PR does not set secrets, flags, account identifiers, OAuth scopes, KCB subscriptions, or deploy Workers.

## Reconciliation CSV format

Finance may import a KCB statement export converted to this canonical CSV header:

    irpaReference,bankReference,amount,currency,direction,status,transactionDate

Only exact DEBIT + SETTLED matches by IRPA reference, amount and currency are reconciled automatically. All other rows are retained as exceptions for Finance follow-up. The KCB native statement API/format can replace this manual import once its Tanzania subscription schema is supplied.

## Connection acceptance checklist

- [ ] KCB confirms the Tanzania business-transfer product and IRPA account eligibility.
- [ ] Sandbox/UAT client credentials and exact token/API base URLs are received.
- [ ] Transfer, status, beneficiary-validation and statement API schemas are obtained.
- [ ] Official transaction status values and response-reference fields are mapped.
- [ ] Callback authentication requirements are confirmed before any callback route is added.
- [ ] Sandbox tests cover accepted, rejected, timeout/unknown, delayed completion, duplicate request, reversed transfer and reconciliation mismatch.
- [ ] Finance preparation, most-senior-eligible Finance verification, independent DIO checking, and ED final authorisation/dispatch are tested as four distinct attributable stages, alongside KCB bank mandate/signatory controls.
- [ ] Production access is issued by KCB and approved by IRPA owner.
- [ ] Production promotion gate, release checks and separate live verification pass before activation.

**Current limitation:** The software is prepared for connection, but it is not connected to KCB. The Tanzania transfer endpoint contract and KCB-issued credentials remain external onboarding dependencies.

## Payment access declaration and outstanding-payment email notices

### Mandatory declaration at the authenticated gate

Every officer entering KCB payment operations must first sign in with their own verified IRPA account and complete Firebase two-factor sign-in. The Gateway then displays the current, versioned Payment Operations Access Declaration. The officer must explicitly acknowledge it before any KCB operational route is available.

The officer's copy is sent to the verified email address returned for that same Firebase UID. The Gateway records the acknowledgement only after the mail server accepts the declaration copy. The audit record includes the officer UID, declaration version, declaration-text SHA-256, verified email, mail message identifier and acknowledgement timestamp. A failed or unconfirmed email delivery does not create an acknowledgement and the payment gate remains closed. Changing the declaration version or the verified email address requires a new acknowledgement.

The declaration is a conduct and confidentiality acknowledgement; it does not create Finance authority, confer a bank mandate, appoint a signatory, replace MFA, or authorise a payment. The Gateway enforces the gate server-side with `KCB_PAYMENT_DECLARATION_REQUIRED`, not only in the browser.

### Payment-stage notices and reminders

The Gateway sends stage notifications to every currently identified staff participant whose UID is recorded in the workflow: Payment Sheet requester/owner, Payment Sheet authoriser where recorded, preparer, senior Finance verifier, DIO checker, final ED disburser and batch reviewer where applicable. The recipient list is deduplicated by Firebase UID. Recipient addresses are resolved from the current Firebase Auth account; unverified, disabled or missing accounts do not receive payment notices and are recorded as delivery exceptions.

Notifications are triggered after persisted workflow transitions, including batch preparation, submission for senior Finance verification, Finance verification/rejection, DIO check/rejection, ED final authorisation and dispatch, changed bank status and statement reconciliation. Outstanding reminders are dispatched by the Gateway's existing scheduled handler once daily at 07:00 Africa/Dar_es_Salaam (04:00 UTC), and can also be checked when an authorised Finance user opens or explicitly refreshes the KCB workspace. The scheduled scan runs only when `KCB_BANK_TRANSFER_MODULE_ENABLED=true`; the committed Wrangler default is OFF, and the staging environment has no cron trigger. Each recipient receives at most one reminder per batch in a rolling 24-hour interval. The daily scan reuses the existing Worker scheduled trigger; it does not add another cron expression.

The email contains the batch and Payment Sheet references, current status, the recipient's recorded workflow role(s), the outstanding next action and the amount/currency needed to identify the batch. It contains no account number, beneficiary banking particulars, signed PDF, attachment or bearer link. Each successful or failed delivery is recorded in `financeBankTransferAudit`. Email failures never roll back a batch transition, change a transfer status or imply that a bank instruction succeeded.

For an uncertain bank outcome (`UNKNOWN` or `SUBMISSION_REVIEW_REQUIRED`), the notice directs Finance to perform a controlled bank status enquiry or reconciliation. It explicitly warns against automatic retry. A submitted/accepted instruction is not reported as paid; only a verified final bank status or exact settled debit reconciliation can establish `PAID`.

