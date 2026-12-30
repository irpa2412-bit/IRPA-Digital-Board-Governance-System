import test from "node:test";
import assert from "node:assert/strict";
import { createKcbBankTransferService, handleKcbBankTransferRoute } from "../src/kcbBankTransfer.mjs";
import { encryptPaymentParticulars, sha256Hex } from "../src/paymentSheet.mjs";

const ID = "PAYMENTSHEET-TEST-01";
const SECRET = Buffer.alloc(32, 19).toString("base64url");
const bytes = new TextEncoder().encode("%PDF-1.7\nIRPA test archive\n%%EOF");

function memoryStore() {
  const records = new Map();
  const key = (collection, id) => collection + "/" + id;
  const firestore = {
    async get(collection, id) { return structuredClone(records.get(key(collection, id)) || null); },
    async list(collection, field, value, limit = 100) {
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
  return { firestore, storage, records };
}

async function makeService({ config = {}, fetchImpl, now } = {}) {
  const store = memoryStore();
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
    paymentSheetActualDataGate: async () => false,
    ...config
  };
  const service = createKcbBankTransferService({ firestore: store.firestore, storage: store.storage, env, fetchImpl, now });
  return { service, store, particulars };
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

test("Finance can reach the Gateway-verified authorised Payment Sheet handoff through the KCB route", async () => {
  const { store } = await makeService();
  const request = new Request("https://gateway.test/api/kcb-bank-transfer/eligible-payment-sheets", { method: "GET" });
  const ctx = {
    authenticate: async () => ({ uid: "finance-route-user", email: "finance@example.org", emailVerified: true }),
    verifyFreshEmail: async user => user,
    resolvePaymentFinanceAuthority: async actor => actor?.uid === "finance-route-user",
    paymentSheetEncryptionKey: SECRET,
    kcbBuni: {},
    firestore: store.firestore,
    storage: store.storage,
    audit: { write: async () => ({ ok: true }) },
    corsHeaders: () => ({})
  };
  const response = await handleKcbBankTransferRoute(request, ctx);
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
  const { service } = await makeService();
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
  assert.equal(JSON.stringify(sheets).includes("000123456789"), false);
});

test("prepares encrypted transfer instructions and enforces independent Finance batch approval", async () => {
  const { service, store } = await makeService();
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
  assert.equal(approved.batch.status, "APPROVED");
  const checker = { uid: "finance-checker", email: "checker@example.org", emailVerified: true };
  await assert.rejects(
    () => service.submitBatch({ actor: checker, batchId: prepared.batch.id }),
    error => error.code === "KCB_TRANSFER_CONFIRMATION_REQUIRED"
  );
  const batchRecord = await store.firestore.get("financeBankTransferBatches", prepared.batch.id);
  const transferRecord = await store.firestore.get("financeBankTransfers", prepared.transfers[0].id);
  assert.match(batchRecord.approvalSnapshotHash, /^[a-f0-9]{64}$/);
  transferRecord.amount = 26000;
  await store.firestore.update("financeBankTransfers", transferRecord.id, transferRecord);
  const confirmationPhrase = "SEND " + batchRecord.reference + " " + batchRecord.totalAmount + " " + batchRecord.currency;
  await assert.rejects(
    () => service.submitBatch({ actor: checker, batchId: prepared.batch.id, confirmationPhrase }),
    error => error.code === "KCB_APPROVED_BATCH_TOTAL_CHANGED"
  );
  transferRecord.amount = 25000;
  await store.firestore.update("financeBankTransfers", transferRecord.id, transferRecord);
  await assert.rejects(
    () => service.submitBatch({ actor: checker, batchId: prepared.batch.id, confirmationPhrase }),
    error => error.code === "KCB_BUNI_TRANSFER_CONTRACT_REQUIRED"
  );
  assert.equal((await service.listTransfers({ actor: { uid: "finance-checker", email: "checker@example.org", emailVerified: true }, batchId: prepared.batch.id })).length, 1);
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

test("KCB bank operations fail closed unless the Firebase ID token proves a completed second factor", async () => {
  const { store } = await makeService();
  const context = {
    authenticate: async () => ({ uid: "finance-user", email: "finance@example.org", emailVerified: true, firebaseClaims: {} }),
    verifyFreshEmail: async user => user,
    firestore: store.firestore, storage: store.storage,
    resolvePaymentFinanceAuthority: async () => true
  };
  const response = await handleKcbBankTransferRoute(
    new Request("https://gateway.example/api/kcb-bank-transfer/connection/status"),
    context
  );
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, "BANK_OPERATIONS_2FA_REQUIRED");
});

test("ED bank operations register creates pending signatories and MFA-gated operator grants", async () => {
  const { store } = await makeService();
  let currentActor = {
    uid: "executive-director", email: "ed@example.org", emailVerified: true,
    firebaseClaims: { signInSecondFactor: "totp" },
    verifyExecutiveDirector: async () => ({ verified: true, authorityRole: "Executive Director" })
  };
  const context = {
    authenticate: async () => currentActor,
    verifyFreshEmail: async user => user,
    verifyBankOperatorIdentity: async uid => ({ uid, email: "officer@example.org", displayName: "IRPA Officer" }),
    firestore: store.firestore, storage: store.storage,
    resolvePaymentFinanceAuthority: async () => false
  };
  const signatoryResponse = await handleKcbBankTransferRoute(
    new Request("https://gateway.example/api/kcb-bank-transfer/bank-operations/signatories", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ fullName: "Test Signatory", mandateDescription: "Joint signing mandate", effectiveFrom: "2026-12-31" })
    }), context
  );
  assert.equal(signatoryResponse.status, 201);
  const signatory = (await signatoryResponse.json()).signatory;
  assert.equal(signatory.status, "PENDING_BANK_VERIFICATION");
  assert.equal(signatory.bankMandateVerified, false);
  assert.equal(signatory.operationalAuthority, false);

  const operatorResponse = await handleKcbBankTransferRoute(
    new Request("https://gateway.example/api/kcb-bank-transfer/bank-operations/operators", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ uid: "officer-uid-0001" })
    }), context
  );
  assert.equal(operatorResponse.status, 201);
  const operator = (await operatorResponse.json()).operator;
  assert.equal(operator.status, "PENDING_2FA");
  assert.equal(operator.permissionsActivated, false);
  assert.deepEqual(operator.capabilities, ["BANK_OPERATIONS"]);

  currentActor = {
    uid: "officer-uid-0001", email: "officer@example.org", emailVerified: true,
    firebaseClaims: { signInSecondFactor: "totp" }
  };
  const accessResponse = await handleKcbBankTransferRoute(
    new Request("https://gateway.example/api/kcb-bank-transfer/eligible-payment-sheets"), context
  );
  assert.equal(accessResponse.status, 200);
  const activated = await store.firestore.get("financeBankOperators", "officer-uid-0001");
  assert.equal(activated.status, "ACTIVE");
  assert.equal(activated.permissionsActivated, true);
});
