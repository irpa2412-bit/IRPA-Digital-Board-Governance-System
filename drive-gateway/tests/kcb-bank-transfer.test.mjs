import test from "node:test";
import assert from "node:assert/strict";
import { createKcbBankTransferService, handleKcbBankTransferRoute, runKcbPaymentReminderSchedule } from "../src/kcbBankTransfer.mjs";
import { encryptPaymentParticulars, sha256Hex } from "../src/paymentSheet.mjs";

const ID = "PAYMENTSHEET-TEST-01";
const SECRET = Buffer.alloc(32, 19).toString("base64url");
const bytes = new TextEncoder().encode("%PDF-1.7\nIRPA test archive\n%%EOF");

function memoryStore() {
  const records = new Map();
  const listCalls = [];
  const key = (collection, id) => collection + "/" + id;
  const firestore = {
    async get(collection, id) { return structuredClone(records.get(key(collection, id)) || null); },
    async list(collection, field, value, limit = 100) {
      listCalls.push({ collection, field, value, limit });
      return [...records.entries()].filter(([k, row]) => k.startsWith(collection + "/") && (field === undefined || field === null || String(field) === "" || row[field] === value))
        .map(([, row]) => structuredClone(row)).slice(0, limit);
    },
    async create(collection, id, fields) {
      if (records.has(key(collection, id))) throw Object.assign(new Error("Exists"), { status: 409, code: "FEATURE_MODULE_RECORD_EXISTS" });
      records.set(key(collection, id), structuredClone({ ...fields, id }));
      return { id };
    },
    async update(collection, id, fields) {
      if (!records.has(key(collection, id))) throw Object.assign(new Error("Missing"), { status: 404 });
      records.set(key(collection, id), structuredClone({ ...fields, id }));
      return { id };
    }
  };
  const objects = new Map([["signed", bytes], ["archived", bytes]]);
  const storage = { async get(_prefix, id) { return objects.get(id) || null; } };
  return { firestore, storage, records, listCalls };
}

async function makeService({ config = {}, fetchImpl, now } = {}) {
  const store = memoryStore();
  const sentEmails = [];
  const hash = await sha256Hex(bytes);
  const particulars = { bankName: "KCB Bank", accountName: "Test Payee", accountNumber: "000123456789", branch: "Test Branch" };
  const ciphertext = await encryptPaymentParticulars(particulars, { secret: SECRET, envelopeId: ID, signerId: "row-01" });
  await store.firestore.create("paymentSheets", ID, {
    documentType: "PAYMENT_SHEET", designatedFinanceOffice: "Finance", recordOrigin: "TRIAL",
    currency: "TZS", title: "Synthetic trial payment", period: "December 2026",
    signers: [{
      signerId: "row-01", signerName: "Test Payee", status: "AUTHORISED",
      authorisation: { decision: "AUTHORISED" }, confirmed: true, flagged: false,
      paymentMethod: "bank_account", amount: 25000, currency: "TZS", particularsVersion: 1,
      particularsCiphertext: ciphertext, signedStorageId: "signed", signedHash: hash,
      paymentArchive: {
        status: "ARCHIVED", storageId: "archived", hash, sourceHash: hash,
        destinationQueue: "AUTHORISED_PAYMENT_SHEETS", destinationOffice: "Finance",
        handoffStatus: "READY_FOR_PAYMENT"
      }
    }]
  });
  const env = {
    IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY: SECRET,
    resolvePaymentFinanceAuthority: async actor => String(actor?.uid || "").startsWith("finance-"),
    resolvePaymentSeniorFinanceVerifier: async (actor, preparerUid) => actor?.uid === "finance-checker" && preparerUid === "finance-maker",
    resolvePaymentDioAuthority: async actor => String(actor?.uid || "").startsWith("dio-") ? ({
      verified: true, current: true, authorityRole: "Director Internal Oversight",
      authorityCapacity: "holder", authoritySourceRecordId: "appointment-dio-current"
    }) : null,
    resolvePaymentStaffEmail: async uid => ({
      email: String(uid || "").replace(/^finance-/, "") + "@example.org",
      emailVerified: true,
      disabled: false
    }),
    sendPaymentNotice: async message => {
      sentEmails.push(structuredClone(message));
      return { accepted: true, messageId: "trial-email-" + sentEmails.length };
    },
    paymentSheetActualDataGate: async () => false,
    ...config
  };
  const service = createKcbBankTransferService({ firestore: store.firestore, storage: store.storage, env, fetchImpl, now });
  return { service, store, particulars, sentEmails };
}

test("KCB connection status never exposes credentials and stays disconnected without configuration", async () => {
  const { service } = await makeService();
  const status = service.connectionStatus();
  assert.equal(status.bank, "KCB Bank Tanzania");
  assert.equal(status.provider, "KCB BUNI");
  assert.equal(status.connectionEnabled, false);
  assert.equal(status.state, "CONFIGURATION_REQUIRED");
  assert.equal(status.credentialsConfigured, false);
  assert.equal(JSON.stringify(status).includes(SECRET), false);
  assert.equal(JSON.stringify(status).includes("000123456789"), false);
});

test("KCB payment operations require MFA, declaration acknowledgement and an emailed declaration copy", async () => {
  const { store } = await makeService();
  const sentEmails = [];
  const ctx = {
    authenticate: async () => ({ uid: "finance-route-user", email: "finance@example.org", emailVerified: true, firebaseClaims: { signInSecondFactor: "totp" } }),
    verifyFreshEmail: async user => user,
    resolvePaymentFinanceAuthority: async actor => actor?.uid === "finance-route-user",
    resolvePaymentStaffEmail: async uid => ({ email: uid === "finance-route-user" ? "finance@example.org" : "", emailVerified: true, disabled: false }),
    mailer: { sendPaymentNotice: async message => { sentEmails.push(message); return { accepted: true, messageId: "declaration-copy-001" }; } },
    paymentSheetEncryptionKey: SECRET,
    kcbBuni: {},
    firestore: store.firestore,
    storage: store.storage,
    audit: { write: async () => ({ ok: true }) },
    corsHeaders: () => ({})
  };
  const call = (path, method = "GET", body) => handleKcbBankTransferRoute(
    new Request("https://gateway.test" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }),
    ctx
  );
  const gateResponse = await call("/api/kcb-bank-transfer/access-declaration");
  assert.equal(gateResponse.status, 200);
  const gate = await gateResponse.json();
  assert.equal(gate.required, true);
  assert.equal(gate.acknowledged, false);
  assert.equal(gate.email, "finance@example.org");
  assert.ok(gate.declarationText.includes("four separate duties"));
  const blocked = await call("/api/kcb-bank-transfer/eligible-payment-sheets");
  assert.equal(blocked.status, 428);
  assert.equal((await blocked.json()).code, "KCB_PAYMENT_DECLARATION_REQUIRED");
  const acknowledgedResponse = await call("/api/kcb-bank-transfer/access-declaration", "POST", { version: gate.version, accepted: true });
  assert.equal(acknowledgedResponse.status, 200);
  assert.equal((await acknowledgedResponse.json()).acknowledged, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].email, "finance@example.org");
  assert.ok(sentEmails[0].text.includes(gate.version));
  const auditRows = await store.firestore.list("financeBankTransferAudit");
  assert.ok(auditRows.some(row => row.event === "KCB_PAYMENT_ACCESS_DECLARATION_ACKNOWLEDGED" && row.actorUid === "finance-route-user"));
  const response = await call("/api/kcb-bank-transfer/eligible-payment-sheets");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.sheets.length, 1);
  assert.equal(data.sheets[0].id, ID);
  assert.equal(data.sheets[0].eligibleRows, 1);
  assert.equal(JSON.stringify(data).includes("000123456789"), false);
});

test("KCB OAuth connection test uses the documented client-credentials flow and approved host", async () => {
  let called = null;
  const { service } = await makeService({
    config: {
      KCB_BUNI_ENVIRONMENT: "UAT",
      KCB_BUNI_BASE_URL: "https://uat.buni.kcbgroup.com",
      KCB_BUNI_TOKEN_URL: "https://uat.buni.kcbgroup.com/token",
      KCB_BUNI_CLIENT_ID: "sandbox-client",
      KCB_BUNI_CLIENT_SECRET: "sandbox-secret"
    },
    fetchImpl: async (url, init) => {
      called = { url, init };
      return new Response(JSON.stringify({ access_token: "synthetic-token", expires_in: 3600 }), { status: 200 });
    }
  });
  const result = await service.testConnection({ actor: { uid: "finance-maker", email: "maker@example.org", emailVerified: true } });
  assert.equal(result.oauthValidated, true);
  assert.equal(result.environment, "UAT");
  assert.equal(called.url, "https://uat.buni.kcbgroup.com/token");
  assert.equal(called.init.method, "POST");
  assert.equal(called.init.body, "grant_type=client_credentials");
  assert.match(called.init.headers.Authorization, /^Basic /);
  assert.equal(called.init.headers.Authorization.includes("sandbox-secret"), false);
});

test("authorised Payment Sheets appear in the Finance handoff destination without disclosing bank details", async () => {
  const { service, store } = await makeService();
  const sheets = await service.eligibleSheets({
    actor: { uid: "finance-reviewer", email: "reviewer@example.org", emailVerified: true }
  });
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].id, ID);
  assert.equal(sheets[0].eligibleRows, 1);
  assert.equal(sheets[0].blockedRows, 0);
  assert.equal(sheets[0].destinationOffice, "Finance");
  assert.equal(sheets[0].destinationQueue, "AUTHORISED_PAYMENT_SHEETS");
  assert.equal(sheets[0].status, "READY_FOR_TRANSFER_BATCH");
  assert.equal(store.listCalls[0]?.limit, 5000, "Finance queue scans the full bounded Payment Sheet register, not only its first 100 records.");
  assert.equal(JSON.stringify(sheets).includes("000123456789"), false);
});

test("only the most senior eligible Finance officer other than the preparer may verify", async () => {
  const { service } = await makeService({ config: {
    resolvePaymentSeniorFinanceVerifier: async () => false
  }});
  const maker = { uid: "finance-maker", email: "maker@example.org", emailVerified: true };
  const prepared = await service.prepareBatch({ actor: maker, paymentSheetId: ID });
  await service.submitForApproval({ actor: maker, batchId: prepared.batch.id });
  await assert.rejects(
    () => service.approveBatch({
      actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true },
      batchId: prepared.batch.id, decision: "APPROVE"
    }),
    error => error.code === "KCB_SENIOR_FINANCE_VERIFIER_REQUIRED"
  );
});

test("Finance prepares and verifies, DIO checks, and ED final authorisation dispatches to KCB", async () => {
  const ed = { uid: "ed-current-holder", email: "ed@example.org", emailVerified: true };
  const { service, store } = await makeService({ config: {
    resolvePaymentExecutiveDirectorAuthority: async actor => actor?.uid === ed.uid ? ({
      verified: true, current: true, authorityRole: "Executive Director",
      authorityCapacity: "holder", authoritySourceRecordId: "appointment-ed-current"
    }) : null
  }});
  const prepared = await service.prepareBatch({
    actor: { uid: "finance-maker", email: "maker@example.org", emailVerified: true },
    paymentSheetId: ID
  });
  assert.equal(prepared.batch.status, "DRAFT");
  assert.equal(prepared.batch.transferCount, 1);
  assert.equal(prepared.transfers[0].status, "PREPARED");
  assert.equal(JSON.stringify(prepared).includes("000123456789"), false);
  const transfer = [...store.records.entries()].find(([key]) => key.startsWith("financeBankTransfers/"))[1];
  assert.equal(JSON.stringify(transfer).includes("000123456789"), false);
  assert.ok(transfer.beneficiaryCiphertext.ciphertext);
  await assert.rejects(
    () => service.approveBatch({ actor: { uid: "finance-maker", email: "maker@example.org", emailVerified: true }, batchId: prepared.batch.id, decision: "APPROVE" }),
    error => error.code === "KCB_TRANSFER_SELF_APPROVAL_FORBIDDEN"
  );
  await service.submitForApproval({
    actor: { uid: "finance-maker", email: "maker@example.org", emailVerified: true }, batchId: prepared.batch.id
  });
  const approved = await service.approveBatch({
    actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true },
    batchId: prepared.batch.id, decision: "APPROVE", reason: "Independent second-person check"
  });
  assert.equal(approved.batch.status, "AWAITING_DIO_CHECK");
  const dio = { uid: "dio-current-holder", email: "dio@example.org", emailVerified: true };
  const dioChecked = await service.oversightCheckBatch({ actor: dio, batchId: prepared.batch.id, decision: "APPROVE", reason: "DIO oversight check" });
  assert.equal(dioChecked.batch.status, "AWAITING_FINAL_AUTHORIZATION");
  assert.equal(dioChecked.batch.dioCheckedByUid, dio.uid);
  const rowAfterDio = await store.firestore.get("financeBankTransfers", prepared.transfers[0].id);
  assert.equal(rowAfterDio.createdByUid, "finance-maker");
  assert.equal(rowAfterDio.checkedByUid, "finance-checker");
  assert.equal(rowAfterDio.dioCheckedByUid, dio.uid);
  assert.equal(rowAfterDio.initiatedByUid, undefined);
  const confirmationPhrase = "SEND " + dioChecked.batch.reference + " " + dioChecked.batch.totalAmount + " " + dioChecked.batch.currency;
  await assert.rejects(
    () => service.authoriseBatch({ actor: ed, batchId: prepared.batch.id, confirmationPhrase: "wrong phrase" }),
    error => error.code === "KCB_TRANSFER_CONFIRMATION_REQUIRED"
  );
  await assert.rejects(
    () => service.authoriseBatch({ actor: ed, batchId: prepared.batch.id, confirmationPhrase }),
    error => error.code === "KCB_BUNI_TRANSFER_CONTRACT_REQUIRED"
  );
  const batchRecord = await store.firestore.get("financeBankTransferBatches", prepared.batch.id);
  assert.equal(batchRecord.status, "AUTHORISED_FOR_BANK_INITIATION");
  assert.equal(batchRecord.authorisedByUid, ed.uid);
  assert.equal(batchRecord.initiatedByUid, ed.uid);
  assert.equal(batchRecord.edFinalVote, true);
  assert.match(batchRecord.approvalSnapshotHash, /^[a-f0-9]{64}$/);
  const rowAfterED = await store.firestore.get("financeBankTransfers", prepared.transfers[0].id);
  assert.equal(rowAfterED.authorisedByUid, ed.uid);
  assert.equal(rowAfterED.initiatedByUid, ed.uid);
  await assert.rejects(
    () => service.submitBatch({ actor: { uid: "finance-bank-operator", email: "bank-operator@example.org", emailVerified: true }, batchId: prepared.batch.id }),
    error => error.code === "KCB_EXECUTIVE_DIRECTOR_VOTE_REQUIRED"
  );
  assert.equal((await service.listTransfers({ actor: ed, batchId: prepared.batch.id })).length, 1);
});

test("all assigned payment officers receive stage notices and outstanding reminders are rate limited", async () => {
  let instant = new Date("2026-12-31T10:00:00.000Z");
  const { service, sentEmails } = await makeService({ now: () => instant });
  const maker = { uid: "finance-maker", email: "maker@example.org", emailVerified: true };
  const checker = { uid: "finance-checker", email: "checker@example.org", emailVerified: true };
  const dio = { uid: "dio-current-holder", email: "dio@example.org", emailVerified: true };
  const prepared = await service.prepareBatch({ actor: maker, paymentSheetId: ID });
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].email, "maker@example.org");
  assert.equal(sentEmails[0].text.includes("000123456789"), false);
  assert.equal(sentEmails[0].text.includes("%PDF"), false);
  await service.submitForApproval({ actor: maker, batchId: prepared.batch.id });
  assert.equal(sentEmails.length, 2);
  await service.approveBatch({ actor: checker, batchId: prepared.batch.id, decision: "APPROVE" });
  assert.equal(sentEmails.length, 4);
  await service.oversightCheckBatch({ actor: dio, batchId: prepared.batch.id, decision: "APPROVE" });
  assert.equal(sentEmails.length, 7);
  const reminder = await service.dispatchOutstandingReminders({ actor: { uid: "finance-reviewer", email: "reviewer@example.org", emailVerified: true } });
  assert.equal(reminder.batchesExamined, 1);
  assert.equal(reminder.emailsAccepted, 0);
  assert.equal(reminder.emailFailures, 0);
  assert.equal(sentEmails.length, 7);
  const repeated = await service.dispatchOutstandingReminders({ actor: { uid: "finance-reviewer", email: "reviewer@example.org", emailVerified: true } });
  assert.equal(repeated.emailsAccepted, 0);
  assert.equal(sentEmails.length, 7);
  instant = new Date("2027-01-01T11:00:00.000Z");
  const nextDay = await service.dispatchOutstandingReminders({ actor: { uid: "finance-reviewer", email: "reviewer@example.org", emailVerified: true } });
  assert.equal(nextDay.emailsAccepted, 3);
  assert.equal(sentEmails.length, 10);
});

test("scheduled KCB reminder runner emails outstanding participants through the restricted module context", async () => {
  let instant = new Date("2026-12-31T10:00:00.000Z");
  const { service, store, sentEmails } = await makeService({ now: () => instant });
  const maker = { uid: "finance-maker", email: "maker@example.org", emailVerified: true };
  const checker = { uid: "finance-checker", email: "checker@example.org", emailVerified: true };
  const prepared = await service.prepareBatch({ actor: maker, paymentSheetId: ID });
  await service.submitForApproval({ actor: maker, batchId: prepared.batch.id });
  await service.approveBatch({ actor: checker, batchId: prepared.batch.id, decision: "APPROVE" });
  assert.equal(sentEmails.length, 4);
  instant = new Date("2027-01-01T11:00:00.000Z");
  const scheduled = await runKcbPaymentReminderSchedule({
    firestore: store.firestore,
    storage: store.storage,
    audit: { write: async () => ({ ok: true }) },
    kcbBuni: {},
    paymentSheetEncryptionKey: SECRET,
    resolvePaymentFinanceAuthority: async () => false,
    resolvePaymentStaffEmail: async uid => ({
      email: String(uid).replace(/^finance-/, "") + "@example.org",
      emailVerified: true,
      disabled: false
    }),
    mailer: { sendPaymentNotice: async message => {
      sentEmails.push(structuredClone(message));
      return { accepted: true, messageId: "scheduled-trial-" + sentEmails.length };
    }},
    clock: () => instant
  });
  assert.equal(scheduled.batchesExamined, 1);
  assert.equal(scheduled.emailsAccepted, 2);
  assert.equal(scheduled.emailFailures, 0);
  assert.equal(sentEmails.length, 6);
  const auditRows = await store.firestore.list("financeBankTransferAudit");
  assert.ok(auditRows.some(row => row.event === "KCB_OUTSTANDING_PAYMENT_REMINDERS_DISPATCHED" &&
    row.actorUid === "GATEWAY_SCHEDULER" && row.dispatchSource === "SCHEDULED_WORKER"));
});

test("reconciliation marks PAID only on an exact settled debit match", async () => {
  const { service, store } = await makeService();
  const prepared = await service.prepareBatch({
    actor: { uid: "finance-maker", email: "maker@example.org", emailVerified: true },
    paymentSheetId: ID
  });
  const transfer = [...store.records.entries()].find(([key]) => key.startsWith("financeBankTransfers/"))[1];
  const csv = [
    "irpaReference,bankReference,amount,currency,direction,status,transactionDate",
    transfer.idempotencyKey + ",KCB-REF-001,25000,TZS,DEBIT,SETTLED,2026-12-31T10:00:00Z"
  ].join("\n");
  const reconciliation = await service.importStatementCsv({
    actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true },
    csvText: csv, statementReference: "KCB-STATEMENT-TRIAL-001"
  });
  assert.equal(reconciliation.reconciliation.matched, 1);
  assert.equal(reconciliation.reconciliation.exceptions, 0);
  const updated = await store.firestore.get("financeBankTransfers", transfer.id);
  assert.equal(updated.status, "PAID");
  assert.equal(updated.reconciliationStatus, "RECONCILED");
  assert.equal(updated.bankReference, "KCB-REF-001");
  assert.equal((await service.listReconciliations({ actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true } })).length, 1);
});

test("production OAuth and transfer testing remain blocked until explicit approval is set", async () => {
  const { service } = await makeService({
    config: {
      KCB_BUNI_ENVIRONMENT: "PRODUCTION",
      KCB_BUNI_BASE_URL: "https://buni.kcbgroup.com",
      KCB_BUNI_TOKEN_URL: "https://buni.kcbgroup.com/token",
      KCB_BUNI_CLIENT_ID: "production-client",
      KCB_BUNI_CLIENT_SECRET: "production-secret",
      KCB_BUNI_PRODUCTION_APPROVED: "false"
    },
    fetchImpl: async () => {
      throw new Error("Production OAuth must not be called without explicit approval.");
    }
  });
  const status = service.connectionStatus();
  assert.equal(status.oauthReady, false);
  assert.equal(status.transferReady, false);
  assert.equal(status.productionApprovalConfigured, false);
  await assert.rejects(
    () => service.testConnection({ actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true } }),
    error => error.code === "KCB_PRODUCTION_NOT_APPROVED"
  );
});

test("KCB connection rejects non-KCB endpoint hosts", async () => {
  const { service } = await makeService({
    config: {
      KCB_BUNI_ENVIRONMENT: "UAT",
      KCB_BUNI_BASE_URL: "https://evil.example",
      KCB_BUNI_TOKEN_URL: "https://evil.example/token",
      KCB_BUNI_CLIENT_ID: "x",
      KCB_BUNI_CLIENT_SECRET: "y"
    }
  });
  await assert.rejects(
    () => service.testConnection({ actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true } }),
    error => error.code === "KCB_BUNI_OAUTH_NOT_CONFIGURED"
  );
});

test("KCB declaration email failure leaves the payment gate closed", async () => {
  const { store } = await makeService();
  const ctx = {
    authenticate: async () => ({ uid: "finance-route-user", email: "finance@example.org", emailVerified: true, firebaseClaims: { signInSecondFactor: "totp" } }),
    verifyFreshEmail: async user => user,
    resolvePaymentFinanceAuthority: async () => true,
    resolvePaymentStaffEmail: async () => ({ email: "finance@example.org", emailVerified: true, disabled: false }),
    mailer: { sendPaymentNotice: async () => { throw Object.assign(new Error("SMTP unavailable"), { code: "SMTP_TEMPORARY_FAILURE" }); } },
    paymentSheetEncryptionKey: SECRET, kcbBuni: {}, firestore: store.firestore, storage: store.storage,
    audit: { write: async () => ({ ok: true }) }, corsHeaders: () => ({})
  };
  const call = (path, method = "GET", body) => handleKcbBankTransferRoute(
    new Request("https://gateway.test" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }),
    ctx
  );
  const gate = await (await call("/api/kcb-bank-transfer/access-declaration")).json();
  const failed = await call("/api/kcb-bank-transfer/access-declaration", "POST", { version: gate.version, accepted: true });
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).code, "KCB_PAYMENT_DECLARATION_EMAIL_FAILED");
  const blocked = await call("/api/kcb-bank-transfer/eligible-payment-sheets");
  assert.equal(blocked.status, 428);
  assert.equal((await blocked.json()).code, "KCB_PAYMENT_DECLARATION_REQUIRED");
});

test("KCB Gateway rejects Finance users whose Firebase sign-in did not complete a second factor", async () => {
  const { store } = await makeService();
  const response = await handleKcbBankTransferRoute(
    new Request("https://gateway.test/api/kcb-bank-transfer/eligible-payment-sheets"),
    {
      authenticate: async () => ({ uid: "finance-no-mfa", email: "finance@example.org", emailVerified: true, firebaseClaims: {} }),
      verifyFreshEmail: async user => user,
      resolvePaymentFinanceAuthority: async () => true,
      paymentSheetEncryptionKey: SECRET,
      kcbBuni: {}, firestore: store.firestore, storage: store.storage,
      audit: { write: async () => ({ ok: true }) }, corsHeaders: () => ({})
    }
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "KCB_BANK_OPERATIONS_2FA_REQUIRED");
});


test("verified Executive Director receives authenticated transaction-level KCB access through the route", async () => {
  const { store } = await makeService();
  const actor = {
    uid: "ed-current-holder",
    email: "ed@example.org",
    emailVerified: true,
    firebaseClaims: { signInSecondFactor: "totp" }
  };
  await store.firestore.create("financeBankTransferBatches", "KCB-ED-PENDING-001", {
    id: "KCB-ED-PENDING-001",
    bank: "KCB Bank Tanzania",
    reference: "IRPA-KCB-ED-001",
    paymentSheetId: ID,
    currency: "TZS",
    totalAmount: 25000,
    transferCount: 1,
    transferIds: [],
    status: "AWAITING_FINAL_AUTHORIZATION",
    recordOrigin: "TRIAL",
    createdByUid: "finance-preparer",
    checkedByUid: "finance-checker",
    dioCheckedByUid: "dio-current-holder"
  });
  const sentEmails = [];
  const ctx = {
    authenticate: async () => actor,
    verifyFreshEmail: async user => user,
    resolvePaymentExecutiveDirectorAuthority: async user => user?.uid === actor.uid ? ({
      verified: true,
      current: true,
      authorityRole: "Executive Director",
      authorityCapacity: "holder",
      authoritySourceRecordId: "appointment-ed-current"
    }) : null,
    resolvePaymentFinanceAuthority: async () => false,
    resolvePaymentStaffEmail: async uid => ({
      email: uid === actor.uid ? actor.email : "",
      emailVerified: true,
      disabled: false
    }),
    mailer: { sendPaymentNotice: async message => {
      sentEmails.push(message);
      return { accepted: true, messageId: "ed-declaration-copy-001" };
    }},
    paymentSheetEncryptionKey: SECRET,
    kcbBuni: {},
    firestore: store.firestore,
    storage: store.storage,
    audit: { write: async () => ({ ok: true }) },
    corsHeaders: () => ({})
  };
  const call = (path, method = "GET", body) => handleKcbBankTransferRoute(
    new Request("https://gateway.test" + path, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    }),
    ctx
  );
  const gateResponse = await call("/api/kcb-bank-transfer/access-declaration");
  assert.equal(gateResponse.status, 200);
  const gate = await gateResponse.json();
  assert.equal(gate.accessRole, "EXECUTIVE_DIRECTOR");
  assert.equal(gate.permissions.viewBatches, true);
  assert.equal(gate.permissions.viewTransferRows, true);
  assert.equal(gate.permissions.finalAuthorise, true);
  assert.equal(gate.permissions.finalDisbursement, true);
  assert.equal(gate.permissions.initiateTransfers, true);
  assert.equal(gate.permissions.prepareBatches, false);
  const acknowledged = await call("/api/kcb-bank-transfer/access-declaration", "POST", {
    version: gate.version, accepted: true
  });
  assert.equal(acknowledged.status, 200);
  assert.equal(sentEmails.length, 1);
  const batchesResponse = await call("/api/kcb-bank-transfer/batches");
  assert.equal(batchesResponse.status, 200);
  const batches = await batchesResponse.json();
  assert.equal(batches.batches.length, 1);
  assert.equal(batches.batches[0].id, "KCB-ED-PENDING-001");
  assert.equal(batches.batches[0].status, "AWAITING_FINAL_AUTHORIZATION");
});


test("verified current DIO receives profile-level KCB oversight access without Finance or ED permissions", async () => {
  const { store } = await makeService();
  const actor = { uid: "dio-current-holder", email: "dio@example.org", emailVerified: true,
    firebaseClaims: { signInSecondFactor: "totp" } };
  await store.firestore.create("financeBankTransferBatches", "KCB-DIO-PENDING-001", {
    id: "KCB-DIO-PENDING-001", bank: "KCB Bank Tanzania", reference: "IRPA-KCB-DIO-001",
    paymentSheetId: ID, currency: "TZS", totalAmount: 25000, transferCount: 1,
    transferIds: [], status: "AWAITING_DIO_CHECK", recordOrigin: "TRIAL",
    createdByUid: "finance-preparer", checkedByUid: "finance-checker"
  });
  const ctx = {
    authenticate: async () => actor, verifyFreshEmail: async user => user,
    resolvePaymentExecutiveDirectorAuthority: async () => null,
    resolvePaymentDioAuthority: async user => user?.uid === actor.uid ? ({
      verified: true, current: true, authorityRole: "Director Internal Oversight",
      authorityCapacity: "holder", authoritySourceRecordId: "appointment-dio-current"
    }) : null,
    resolvePaymentFinanceAuthority: async () => false,
    resolvePaymentStaffEmail: async () => ({ email: actor.email, emailVerified: true, disabled: false }),
    mailer: { sendPaymentNotice: async () => ({ accepted: true, messageId: "dio-declaration-copy-001" }) },
    paymentSheetEncryptionKey: SECRET, kcbBuni: {}, firestore: store.firestore,
    storage: store.storage, audit: { write: async () => ({ ok: true }) }, corsHeaders: () => ({})
  };
  const call = (path, method = "GET", body) => handleKcbBankTransferRoute(
    new Request("https://gateway.test" + path, { method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined }), ctx);
  const gateResponse = await call("/api/kcb-bank-transfer/access-declaration");
  assert.equal(gateResponse.status, 200);
  const gate = await gateResponse.json();
  assert.equal(gate.accessRole, "DIRECTOR_INTERNAL_OVERSIGHT");
  assert.equal(gate.permissions.viewBatches, true);
  assert.equal(gate.permissions.viewTransferRows, true);
  assert.equal(gate.permissions.finalAuthorise, false);
  assert.equal(gate.permissions.prepareBatches, false);
  assert.equal(gate.permissions.initiateTransfers, false);
  assert.equal(gate.permissions.oversightReview, true);
  assert.equal(gate.permissions.checkBatches, true);
  const denied = await call("/api/kcb-bank-transfer/eligible-payment-sheets");
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "KCB_DIO_RESERVED_OVERSIGHT_ROLE");
  const acknowledged = await call("/api/kcb-bank-transfer/access-declaration", "POST", {
    version: gate.version, accepted: true
  });
  assert.equal(acknowledged.status, 200);
  const batchesResponse = await call("/api/kcb-bank-transfer/batches");
  assert.equal(batchesResponse.status, 200);
  assert.equal((await batchesResponse.json()).batches[0].id, "KCB-DIO-PENDING-001");
});

test("legacy APPROVED KCB batches are not described as ready for ED dispatch", async () => {
  const { service, store, sentEmails } = await makeService();
  await store.firestore.create("financeBankTransferBatches", "KCB-LEGACY-APPROVED-001", {
    id: "KCB-LEGACY-APPROVED-001", bank: "KCB Bank Tanzania",
    reference: "IRPA-KCB-LEGACY-001", paymentSheetId: ID,
    currency: "TZS", totalAmount: 25000, transferCount: 1,
    transferIds: [], status: "APPROVED", recordOrigin: "TRIAL",
    createdByUid: "finance-maker"
  });
  const result = await service.dispatchOutstandingReminders({
    actor: { uid: "finance-admin", email: "finance-admin@example.org", emailVerified: true }
  });
  assert.equal(result.emailsAccepted, 1);
  assert.match(sentEmails[0].text, /Legacy approval state/);
  assert.match(sentEmails[0].text, /does not prove the required DIO check/);
  assert.doesNotMatch(sentEmails[0].text, /current ED office-holder must perform final authorisation and dispatch/);
});
