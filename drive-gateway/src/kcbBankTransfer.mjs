import { decryptPaymentParticulars, encryptPaymentParticulars, sha256Hex } from "./paymentSheet.mjs";

const COLLECTIONS = Object.freeze({
  sheets: "paymentSheets",
  transfers: "financeBankTransfers",
  batches: "financeBankTransferBatches",
  reconciliations: "financeBankReconciliations",
  audit: "financeBankTransferAudit",
  signatories: "financeBankSignatories",
  operators: "financeBankOperators"
});
const KCB_HOSTS = new Set(["uat.buni.kcbgroup.com", "buni.kcbgroup.com"]);
const HEX = /^[a-f0-9]{64}$/i;
const clean = value => String(value ?? "").trim();
const fail = (message, status = 400, code = "KCB_TRANSFER_INVALID") =>
  Object.assign(new Error(message), { status, code });
const iso = value => new Date(value).toISOString();
const nowIso = clock => iso(clock());
const SAFE_ID = /^[A-Za-z0-9_-]{8,100}$/;
let oauthTokenCache = null;

function assertKcbUrl(value, { allowPath = false } = {}) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw fail("KCB BUNI endpoint is not configured.", 503, "KCB_BUNI_CONFIGURATION_INCOMPLETE"); }
  if (url.protocol !== "https:" || !KCB_HOSTS.has(url.hostname) || url.username || url.password || url.search || url.hash ||
      (!allowPath && url.pathname !== "/" )) {
    throw fail("KCB BUNI endpoint must use an approved HTTPS KCB BUNI host.", 503, "KCB_BUNI_ENDPOINT_NOT_ALLOWED");
  }
  return url;
}

function readConfig(env = {}) {
  const environment = clean(env.KCB_BUNI_ENVIRONMENT).toUpperCase();
  const base = clean(env.KCB_BUNI_BASE_URL);
  const tokenUrl = clean(env.KCB_BUNI_TOKEN_URL);
  let validBase = false, validToken = false;
  try { validBase = Boolean(base) && assertKcbUrl(base).origin === base.replace(/\/+$/, ""); } catch {}
  try { validToken = Boolean(tokenUrl) && assertKcbUrl(tokenUrl, { allowPath: true }).pathname === "/token"; } catch {}
  let contract = null, contractError = "";
  try {
    contract = env.KCB_BUNI_TRANSFER_CONTRACT_JSON ? JSON.parse(String(env.KCB_BUNI_TRANSFER_CONTRACT_JSON)) : null;
    if (contract && (contract.version !== 1 || !contract.transfer?.path || !contract.transfer?.requestTemplate ||
      !contract.status?.path || !contract.status?.requestTemplate || !contract.response?.transferReferencePath ||
      !contract.response?.statusPath || !contract.response?.statusMap || !Object.keys(contract.response.statusMap || {}).length)) {
      throw new Error("Required transfer/status request and response mappings are missing.");
    }
    if (contract) {
      for (const operation of [contract.transfer, contract.status]) {
        if (typeof operation.path !== "string" || !operation.path.startsWith("/") || operation.path.startsWith("//") ||
            operation.path.includes("..") || /[\r\n?#]/.test(operation.path)) {
          throw new Error("API operation paths must be relative paths supplied by KCB.");
        }
      }
    }
  } catch (error) {
    contract = null;
    contractError = String(error?.message || "The KCB transfer contract is invalid.").slice(0, 180);
  }
  const credentialsReady = Boolean(clean(env.KCB_BUNI_CLIENT_ID) && clean(env.KCB_BUNI_CLIENT_SECRET));
  const supportedEnvironment = ["SANDBOX", "UAT", "PRODUCTION"].includes(environment);
  const productionAllowed = environment !== "PRODUCTION" || clean(env.KCB_BUNI_PRODUCTION_APPROVED) === "true";
  return {
    environment: supportedEnvironment ? environment : "NOT_CONFIGURED",
    baseUrl: validBase ? base.replace(/\/+$/, "") : "",
    tokenUrl: validToken ? tokenUrl : "",
    credentialsReady,
    contractReady: Boolean(contract),
    contractError,
    supportedEnvironment,
    productionAllowed,
    contract
  };
}

function publicConnectionStatus(config) {
  const oauthReady = Boolean(config.credentialsReady && config.baseUrl && config.tokenUrl && config.supportedEnvironment && config.productionAllowed);
  const transferReady = Boolean(oauthReady && config.contractReady && config.productionAllowed);
  return {
    bank: "KCB Bank Tanzania",
    provider: "KCB BUNI",
    environment: config.environment,
    connectionEnabled: false,
    credentialsConfigured: config.credentialsReady,
    endpointConfigured: Boolean(config.baseUrl && config.tokenUrl),
    transferContractConfigured: config.contractReady,
    contractError: config.contractError || null,
    productionApprovalConfigured: config.productionAllowed && config.environment === "PRODUCTION",
    oauthReady,
    transferReady,
    state: transferReady ? "READY_FOR_CONNECTION_TEST" : oauthReady ? "TRANSFER_CONTRACT_REQUIRED" : "CONFIGURATION_REQUIRED",
    missing: [
      ...(!config.supportedEnvironment ? ["KCB_BUNI_ENVIRONMENT"] : []),
      ...(!config.baseUrl ? ["KCB_BUNI_BASE_URL"] : []),
      ...(!config.tokenUrl ? ["KCB_BUNI_TOKEN_URL"] : []),
      ...(!config.credentialsReady ? ["KCB_BUNI_CLIENT_ID / KCB_BUNI_CLIENT_SECRET"] : []),
      ...(!config.contractReady ? ["KCB_BUNI_TRANSFER_CONTRACT_JSON (official KCB API subscription mapping)"] : []),
      ...(config.environment === "PRODUCTION" && !config.productionAllowed ? ["KCB_BUNI_PRODUCTION_APPROVED"] : [])
    ]
  };
}

function pathValue(source, path) {
  return String(path || "").split(".").reduce((value, key) => value == null ? undefined : value[key], source);
}
function renderTemplate(template, context) {
  if (Array.isArray(template)) return template.map(item => renderTemplate(item, context));
  if (template && typeof template === "object") return Object.fromEntries(Object.entries(template).map(([key, value]) => [key, renderTemplate(value, context)]));
  if (typeof template !== "string") return template;
  const exact = template.match(/^\{\{([a-zA-Z0-9_.]+)\}\}$/);
  if (exact) {
    const value = pathValue(context, exact[1]);
    if (value === undefined || value === null) throw fail("KCB request mapping references an unavailable field: " + exact[1], 503, "KCB_BUNI_MAPPING_INVALID");
    return value;
  }
  return template.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_match, path) => {
    const value = pathValue(context, path);
    if (value === undefined || value === null) throw fail("KCB request mapping references an unavailable field: " + path, 503, "KCB_BUNI_MAPPING_INVALID");
    return String(value);
  });
}
function mappedStatus(value, statusMap) {
  const key = String(value ?? "").trim().toUpperCase();
  const mapped = String(statusMap?.[key] || "UNKNOWN").toUpperCase();
  return ["PROCESSING", "PAID", "FAILED", "REVERSED", "UNKNOWN"].includes(mapped) ? mapped : "UNKNOWN";
}
function summaryTransfer(record) {
  return {
    id: record.id,
    irpaReference: record.idempotencyKey || null,
    paymentSheetId: record.paymentSheetId,
    signerId: record.signerId,
    payee: record.payee,
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    createdAt: record.createdAt,
    bankReference: record.bankReference || null,
    submittedAt: record.submittedAt || record.submittingAt || record.bankAcceptedAt || null,
    completedAt: record.completedAt || null,
    reconciliationStatus: record.reconciliationStatus || "UNMATCHED"
  };
}
function summaryBatch(batch) {
  return {
    id: batch.id,
    reference: batch.reference,
    paymentSheetId: batch.paymentSheetId,
    currency: batch.currency,
    totalAmount: batch.totalAmount,
    transferCount: batch.transferCount,
    status: batch.status,
    recordOrigin: batch.recordOrigin,
    createdAt: batch.createdAt,
    createdByUid: batch.createdByUid,
    approvedByUid: batch.approvedByUid || null,
    submittedAt: batch.submittedAt || null,
    paidCount: batch.paidCount || 0,
    failedCount: batch.failedCount || 0
  };
}
function parseCsv(text) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2 || lines.length > 5001) throw fail("Statement CSV must contain a header and between 1 and 5,000 rows.", 422, "KCB_STATEMENT_CSV_INVALID");
  const parseLine = line => {
    const cells = []; let value = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && quoted && line[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { cells.push(value.trim()); value = ""; }
      else value += char;
    }
    if (quoted) throw fail("Statement CSV contains an unclosed quoted field.", 422, "KCB_STATEMENT_CSV_INVALID");
    cells.push(value.trim());
    return cells;
  };
  const headers = parseLine(lines[0]).map(value => value.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const required = ["irpareference", "bankreference", "amount", "currency", "direction", "status", "transactiondate"];
  if (new Set(headers).size !== headers.length || required.some(header => !headers.includes(header))) {
    throw fail("Statement CSV headers must include irpaReference, bankReference, amount, currency, direction, status and transactionDate.", 422, "KCB_STATEMENT_HEADERS_INVALID");
  }
  return lines.slice(1).map((line, index) => {
    const cells = parseLine(line);
    if (cells.length !== headers.length) throw fail("Statement CSV row " + (index + 2) + " has a different number of columns.", 422, "KCB_STATEMENT_ROW_INVALID");
    const row = Object.fromEntries(headers.map((header, position) => [header, cells[position]]));
    const amount = Number(row.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/i.test(row.currency) || !clean(row.irpareference) || !clean(row.bankreference)) {
      throw fail("Statement CSV row " + (index + 2) + " has invalid payment values.", 422, "KCB_STATEMENT_ROW_INVALID");
    }
    return {
      rowNumber: index + 2,
      irpaReference: clean(row.irpareference),
      bankReference: clean(row.bankreference),
      amount,
      currency: clean(row.currency).toUpperCase(),
      direction: clean(row.direction).toUpperCase(),
      status: clean(row.status).toUpperCase(),
      transactionDate: clean(row.transactiondate)
    };
  });
}

export function createKcbBankTransferService({ firestore, storage, audit, env = {}, fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  if (!firestore || !storage) throw new Error("KCB Bank Transfer Firestore and private Payment Sheet storage adapters are required.");
  const config = readConfig(env);
  const secret = () => String(env.IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY || "");
  const clock = () => new Date(now());
  const financeIdentity = actor => typeof actor?.uid === "string" && actor.uid &&
    typeof actor?.email === "string" && actor.email &&
    typeof actor?.emailVerified === "boolean" && actor.emailVerified;
  const financeOffice = async actor => financeIdentity(actor) &&
    typeof env.resolvePaymentFinanceAuthority === "function" &&
    await env.resolvePaymentFinanceAuthority(actor, "Finance") === true;
  const finance = async actor => {
    if (!financeIdentity(actor)) return false;
    if (await financeOffice(actor)) return true;
    const operator = await firestore.get(COLLECTIONS.operators, String(actor.uid));
    if (!operator || String(operator.email || "").toLowerCase() !== String(actor.email).toLowerCase()) return false;
    if (operator.status === "PENDING_2FA" && String(actor.firebaseClaims?.signInSecondFactor || "").trim()) {
      operator.status = "ACTIVE";
      operator.permissionsActivated = true;
      operator.authorityActivated = false;
      operator.activatedAt = clock().toISOString();
      operator.activatedByUid = String(actor.uid);
      await firestore.update(COLLECTIONS.operators, String(actor.uid), operator);
      await appendAudit(String(actor.uid), "KCB_BANK_OPERATOR_2FA_ACTIVATED", actor, { factor: String(actor.firebaseClaims.signInSecondFactor).slice(0, 40) });
    }
    return operator.status === "ACTIVE" && operator.permissionsActivated === true &&
      operator.authorityActivated === false && Array.isArray(operator.capabilities) &&
      operator.capabilities.includes("BANK_OPERATIONS");
  };
  const requireFinance = async actor => {
    if (!(await finance(actor))) throw fail("Active Finance office authority or an ED-granted bank-system operator assignment is required.", 403, "KCB_FINANCE_ACCESS_FORBIDDEN");
  };
  const appendAudit = async (recordId, event, actor, details = {}) => {
    const item = { id: crypto.randomUUID(), recordId, event, actorUid: String(actor?.uid || ""), at: clock().toISOString(), ...details };
    await firestore.create(COLLECTIONS.audit, item.id, item);
  };
  const save = (collection, id, value) => firestore.update(collection, id, value);
  const get = (collection, id) => firestore.get(collection, id);
  const privateGet = async id => {
    const bytes = await storage.get("payment-sheets/", String(id));
    if (!bytes) throw fail("The authorised Payment Sheet archive file is unavailable.", 409, "KCB_SOURCE_ARCHIVE_MISSING");
    return new Uint8Array(bytes);
  };
  const getToken = async () => {
    if (!config.credentialsReady || !config.baseUrl || !config.tokenUrl || !config.supportedEnvironment || !config.productionAllowed) {
      throw fail("KCB BUNI OAuth credentials and approved endpoints are not configured.", 503, "KCB_BUNI_OAUTH_NOT_CONFIGURED");
    }
    const tokenUrl = assertKcbUrl(config.tokenUrl, { allowPath: true });
    const baseUrl = assertKcbUrl(config.baseUrl);
    if (tokenUrl.origin !== baseUrl.origin) throw fail("KCB token and API endpoints must use the same approved environment host.", 503, "KCB_BUNI_ENVIRONMENT_MISMATCH");
    const secretFingerprint = await sha256Hex(new TextEncoder().encode(String(env.KCB_BUNI_CLIENT_SECRET || "")));
    const cacheKey = baseUrl.origin + "|" + tokenUrl.origin + tokenUrl.pathname + "|" + clean(env.KCB_BUNI_CLIENT_ID) + "|" + secretFingerprint;
    if (oauthTokenCache && oauthTokenCache.key === cacheKey && Date.now() < oauthTokenCache.expiresAt) {
      return { accessToken: oauthTokenCache.accessToken, expiresIn: Math.max(0, Math.floor((oauthTokenCache.expiresAt - Date.now()) / 1000)) };
    }
    const credentials = btoa(clean(env.KCB_BUNI_CLIENT_ID) + ":" + String(env.KCB_BUNI_CLIENT_SECRET || ""));
    const response = await fetchImpl(tokenUrl.toString(), {
      method: "POST",
      headers: { Authorization: "Basic " + credentials, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: "grant_type=client_credentials"
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.access_token) {
      throw fail("KCB BUNI OAuth validation failed. Review the KCB-issued sandbox credentials and subscription.", 502, "KCB_BUNI_OAUTH_FAILED");
    }
    const expiresIn = Math.max(60, Number(body.expires_in || 3600));
    oauthTokenCache = { key: cacheKey, accessToken: String(body.access_token), expiresAt: Date.now() + Math.max(30, expiresIn - 60) * 1000 };
    return { accessToken: String(body.access_token), expiresIn };
  };
  const currentSheetRow = async (paymentSheetId, signerId) => {
    const sheet = await get(COLLECTIONS.sheets, paymentSheetId);
    if (!sheet || sheet.documentType !== "PAYMENT_SHEET" || sheet.designatedFinanceOffice !== "Finance" ||
        sheet.recordOrigin !== "TRIAL" && sheet.recordOrigin !== "ACTUAL") {
      throw fail("Source record is not a recognised Finance Payment Sheet.", 409, "KCB_SOURCE_PAYMENT_SHEET_INVALID");
    }
    const row = (sheet.signers || []).find(item => String(item.signerId) === String(signerId));
    if (!row || row.status !== "AUTHORISED" || row.authorisation?.decision !== "AUTHORISED" || row.confirmed !== true ||
        row.flagged === true || row.paymentMethod !== "bank_account" || row.paymentArchive?.status !== "ARCHIVED" ||
        row.paymentArchive?.destinationQueue !== "AUTHORISED_PAYMENT_SHEETS" || row.paymentArchive?.handoffStatus !== "READY_FOR_PAYMENT") {
      throw fail("Payee row is not currently eligible for KCB bank transfer.", 409, "KCB_SOURCE_ROW_NOT_READY");
    }
    const signed = await privateGet(row.signedStorageId);
    const archived = await privateGet(row.paymentArchive.storageId);
    if (new TextDecoder().decode(signed.subarray(0, 5)) !== "%PDF-" || new TextDecoder().decode(archived.subarray(0, 5)) !== "%PDF-") throw fail("The signed source or private archive is not a PDF file.", 409, "KCB_SOURCE_ARCHIVE_INVALID");
    const signedHash = await sha256Hex(signed), archiveHash = await sha256Hex(archived);
    if (!HEX.test(String(row.signedHash || "")) || signedHash !== row.signedHash ||
        archiveHash !== row.paymentArchive.hash || archiveHash !== signedHash || signedHash !== row.paymentArchive.sourceHash) {
      throw fail("The signed source and Finance archive hashes do not match. Transfer is blocked.", 409, "KCB_SOURCE_ARCHIVE_INTEGRITY_FAILED");
    }
    if (!row.particularsCiphertext) throw fail("Encrypted payee bank particulars are missing.", 409, "KCB_BENEFICIARY_DETAILS_MISSING");
    const particulars = await decryptPaymentParticulars(row.particularsCiphertext, {
      secret: secret(), envelopeId: paymentSheetId, signerId: String(signerId)
    });
    if (!clean(particulars.bankName) || !clean(particulars.accountName) || !clean(particulars.accountNumber)) {
      throw fail("Payee bank name, account name and account number are mandatory.", 422, "KCB_BENEFICIARY_DETAILS_INCOMPLETE");
    }
    return { sheet, row, particulars, signedHash, archiveHash };
  };
  const buildIdempotencyKey = async ({ paymentSheetId, signerId, signedHash, particularsVersion, amount, currency }) =>
    "IRPA-" + (await sha256Hex(new TextEncoder().encode([
      paymentSheetId, signerId, signedHash, String(particularsVersion || 0), String(amount), currency
    ].join("|")))).slice(0, 40).toUpperCase();
  const approvedBatchSnapshotHash = async batch => {
    const transfers = await Promise.all((batch.transferIds || []).map(id => get(COLLECTIONS.transfers, id)));
    if (!transfers.length || transfers.length !== Number(batch.transferCount) || transfers.some(row => !row || row.status !== "PREPARED")) {
      throw fail("The approved batch no longer contains exactly its prepared transfer rows. No bank request was sent.", 409, "KCB_APPROVED_BATCH_ROWS_CHANGED");
    }
    const rows = transfers.map(row => ({
      id: String(row.id), idempotencyKey: String(row.idempotencyKey || ""), paymentSheetId: String(row.paymentSheetId || ""),
      signerId: String(row.signerId || ""), amount: Number(row.amount), currency: String(row.currency || ""),
      sourceSignedHash: String(row.sourceSignedHash || ""), sourceArchiveHash: String(row.sourceArchiveHash || ""),
      particularsVersion: Number(row.particularsVersion || 0), beneficiaryCiphertext: row.beneficiaryCiphertext || null
    })).sort((a, b) => a.id.localeCompare(b.id));
    const currencySet = [...new Set(rows.map(row => row.currency))];
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    if (currencySet.length !== 1 || currencySet[0] !== String(batch.currency) || total !== Number(batch.totalAmount)) {
      throw fail("The approved batch amount, currency or transfer composition has changed. No bank request was sent.", 409, "KCB_APPROVED_BATCH_TOTAL_CHANGED");
    }
    return sha256Hex(new TextEncoder().encode(JSON.stringify(rows)));
  };
  const batchStatus = async batch => {
    const rows = await Promise.all((batch.transferIds || []).map(id => get(COLLECTIONS.transfers, id)));
    const transfers = rows.filter(Boolean);
    batch.paidCount = transfers.filter(row => row.status === "PAID").length;
    batch.failedCount = transfers.filter(row => ["FAILED", "REVERSED"].includes(row.status)).length;
    if (transfers.length && batch.paidCount === transfers.length) batch.status = "PAID";
    else if (batch.paidCount && batch.failedCount) batch.status = "PARTIALLY_PAID";
    else if (batch.paidCount) batch.status = "PARTIALLY_PAID";
    else if (batch.failedCount === transfers.length) batch.status = "FAILED";
    return batch;
  };
  const callKcb = async (operation, payload) => {
    const token = await getToken();
    const base = assertKcbUrl(config.baseUrl);
    const method = String(operation?.method || "POST").toUpperCase();
    if (!["GET", "POST"].includes(method)) throw fail("KCB API operation method must be GET or POST as published in the subscribed specification.", 503, "KCB_BUNI_MAPPING_INVALID");
    const target = new URL(operation.path, base.origin);
    const headers = { Authorization: "Bearer " + token.accessToken, Accept: "application/json" };
    const init = { method, headers };
    if (method === "GET") {
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw fail("KCB GET request mapping must produce an object.", 503, "KCB_BUNI_MAPPING_INVALID");
      for (const [key, value] of Object.entries(payload)) {
        if (value === undefined || value === null || typeof value === "object") throw fail("KCB GET request mapping values must be scalar.", 503, "KCB_BUNI_MAPPING_INVALID");
        target.searchParams.set(key, String(value));
      }
    } else {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(payload);
    }
    const response = await fetchImpl(target.toString(), init);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw fail("KCB BUNI transfer service returned HTTP " + response.status + ". No automatic retry was attempted.", 502, "KCB_BUNI_API_FAILURE");
    return result;
  };

  return Object.freeze({
    connectionStatus() { return publicConnectionStatus(config); },
    async eligibleSheets({ actor }) {
      await requireFinance(actor);
      const sheets = await firestore.list(COLLECTIONS.sheets, undefined, undefined, 100);
      const output = [];
      for (const sheet of sheets) {
        if (!sheet || sheet.documentType !== "PAYMENT_SHEET" || sheet.designatedFinanceOffice !== "Finance" ||
            !["TRIAL", "ACTUAL"].includes(String(sheet.recordOrigin || "")) || !Array.isArray(sheet.signers)) continue;
        let eligibleRows = 0, blockedRows = 0, totalAmount = 0;
        for (const row of sheet.signers) {
          if (row.status !== "AUTHORISED" || row.paymentMethod !== "bank_account") continue;
          try {
            await currentSheetRow(String(sheet.id), String(row.signerId));
            const amount = Number(row.amount);
            if (!Number.isFinite(amount) || amount <= 0) { blockedRows++; continue; }
            eligibleRows++;
            totalAmount += amount;
          } catch {
            blockedRows++;
          }
        }
        if (eligibleRows || blockedRows) output.push({
          id: String(sheet.id), title: String(sheet.title || "Authorised Payment Sheet"),
          period: String(sheet.period || ""), currency: String(sheet.currency || "TZS"),
          recordOrigin: String(sheet.recordOrigin), eligibleRows, blockedRows, totalAmount,
          destinationOffice: "Finance", destinationQueue: "AUTHORISED_PAYMENT_SHEETS",
          status: eligibleRows ? "READY_FOR_TRANSFER_BATCH" : "BLOCKED_ROWS_REQUIRE_REVIEW"
        });
      }
      return output.sort((a, b) => String(b.period).localeCompare(String(a.period))).slice(0, 100);
    },
    async testConnection({ actor }) {
      await requireFinance(actor);
      if (config.environment === "PRODUCTION" && !config.productionAllowed) throw fail("KCB production connection testing requires explicit production approval.", 403, "KCB_PRODUCTION_NOT_APPROVED");
      const token = await getToken();
      await appendAudit("KCB-CONNECTION", "KCB_BUNI_OAUTH_TEST_SUCCEEDED", actor, { environment: config.environment, expiresIn: token.expiresIn });
      return { ok: true, bank: "KCB Bank Tanzania", provider: "KCB BUNI", environment: config.environment, oauthValidated: true, expiresIn: token.expiresIn, transferReady: config.contractReady };
    },
    async prepareBatch({ actor, paymentSheetId }) {
      await requireFinance(actor);
      const id = clean(paymentSheetId);
      if (!SAFE_ID.test(id)) throw fail("Select a valid authorised Payment Sheet.", 422, "KCB_PAYMENT_SHEET_ID_INVALID");
      const sheet = await get(COLLECTIONS.sheets, id);
      if (!sheet || sheet.documentType !== "PAYMENT_SHEET" || sheet.designatedFinanceOffice !== "Finance" ||
          !["TRIAL", "ACTUAL"].includes(String(sheet.recordOrigin || ""))) {
        throw fail("Payment Sheet was not found in the registered Finance queue.", 404, "KCB_PAYMENT_SHEET_NOT_FOUND");
      }
      const candidates = [];
      for (const row of sheet.signers || []) {
        if (row.status !== "AUTHORISED" || row.paymentMethod !== "bank_account") continue;
        const verified = await currentSheetRow(id, row.signerId);
        const amount = Number(row.amount), currency = clean(row.currency || sheet.currency || "TZS").toUpperCase();
        if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(currency)) {
          throw fail("An authorised row contains an invalid amount or currency.", 422, "KCB_TRANSFER_AMOUNT_INVALID");
        }
        const idempotencyKey = await buildIdempotencyKey({
          paymentSheetId: id, signerId: row.signerId, signedHash: verified.signedHash,
          particularsVersion: row.particularsVersion, amount, currency
        });
        const prior = await firestore.list(COLLECTIONS.transfers, "idempotencyKey", idempotencyKey, 2);
        if (prior.length) {
          const reusable = prior.find(item => item.status === "PREPARED" && !clean(item.batchId));
          if (reusable) candidates.push({ transfer: reusable, existing: true });
          continue;
        }
        const transferId = "KCBT-" + idempotencyKey.slice(5, 37);
        const beneficiaryCiphertext = await encryptPaymentParticulars(verified.particulars, {
          secret: secret(), envelopeId: transferId, signerId: String(row.signerId)
        });
        candidates.push({
          existing: false,
          transfer: {
            id: transferId, batchId: "", paymentSheetId: id, signerId: String(row.signerId),
            payee: String(row.signerName || verified.particulars.accountName || "Payee").slice(0, 120),
            amount, currency, beneficiaryCiphertext, idempotencyKey, sourceSignedHash: verified.signedHash,
            sourceArchiveHash: verified.archiveHash, particularsVersion: Number(row.particularsVersion || 0),
            recordOrigin: String(sheet.recordOrigin), status: "PREPARED", reconciliationStatus: "UNMATCHED",
            createdByUid: String(actor.uid), createdAt: clock().toISOString()
          }
        });
      }
      if (!candidates.length) throw fail("No new or unbatched authorised bank-account rows are available. Existing transfer records must be reviewed in the batch register.", 409, "KCB_NO_NEW_READY_TRANSFERS");
      const currencies = [...new Set(candidates.map(item => item.transfer.currency))];
      if (currencies.length !== 1) throw fail("A KCB transfer batch must contain a single currency. No transfer records were written.", 422, "KCB_BATCH_CURRENCY_MIXED");
      const batchId = "KCB-BATCH-" + crypto.randomUUID();
      const batch = {
        id: batchId, reference: "IRPA-KCB-" + crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase(),
        paymentSheetId: id, transferIds: candidates.map(item => item.transfer.id), currency: currencies[0],
        totalAmount: candidates.reduce((sum, item) => sum + item.transfer.amount, 0), transferCount: candidates.length,
        status: "DRAFT", createdByUid: String(actor.uid), createdAt: clock().toISOString(),
        recordOrigin: String(sheet.recordOrigin), bank: "KCB Bank Tanzania", provider: "KCB BUNI"
      };
      await firestore.create(COLLECTIONS.batches, batchId, batch);
      const attached = [];
      try {
        for (const candidate of candidates) {
          const transfer = { ...candidate.transfer, batchId };
          if (candidate.existing) {
            await save(COLLECTIONS.transfers, transfer.id, transfer);
          } else {
            await firestore.create(COLLECTIONS.transfers, transfer.id, transfer);
          }
          attached.push(transfer);
        }
      } catch (error) {
        batch.status = "PREPARATION_FAILED";
        batch.preparationFailedAt = clock().toISOString();
        batch.preparationFailureCode = String(error?.code || "KCB_BATCH_PREPARATION_FAILED").slice(0, 80);
        await save(COLLECTIONS.batches, batchId, batch).catch(() => {});
        await appendAudit(batchId, "KCB_TRANSFER_BATCH_PREPARATION_FAILED", actor, {
          attachedCount: attached.length, expectedCount: candidates.length, reasonCode: batch.preparationFailureCode
        }).catch(() => {});
        throw fail("The KCB batch could not be fully prepared. No bank transfer was submitted; review the incomplete batch before continuing.", 503, "KCB_BATCH_PREPARATION_FAILED");
      }
      await appendAudit(batchId, "KCB_TRANSFER_BATCH_PREPARED", actor, { transferCount: batch.transferCount, totalAmount: batch.totalAmount, currency: batch.currency, paymentSheetId: id });
      return { ok: true, batch: summaryBatch(batch), transfers: attached.map(summaryTransfer) };
    },
    async listBatches({ actor }) {
      await requireFinance(actor);
      const batches = await firestore.list(COLLECTIONS.batches, "bank", "KCB Bank Tanzania", 100);
      const output = [];
      for (const batch of batches.slice(-100).reverse()) {
        const updated = await batchStatus({ ...batch });
        output.push(summaryBatch(updated));
      }
      return output;
    },
    async listTransfers({ actor, batchId }) {
      await requireFinance(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      const records = await Promise.all((batch.transferIds || []).map(id => get(COLLECTIONS.transfers, id)));
      return records.filter(Boolean).map(summaryTransfer);
    },
    async submitForApproval({ actor, batchId }) {
      await requireFinance(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "DRAFT" || String(batch.createdByUid) !== String(actor.uid)) {
        throw fail("Only the batch maker can submit a draft batch for independent review.", 409, "KCB_BATCH_SUBMISSION_STATE");
      }
      if (!batch.transferIds?.length) throw fail("Empty KCB transfer batches cannot be submitted.", 409, "KCB_BATCH_EMPTY");
      batch.status = "AWAITING_SECOND_APPROVAL";
      batch.submittedForApprovalAt = clock().toISOString();
      await save(COLLECTIONS.batches, batchId, batch);
      await appendAudit(batchId, "KCB_TRANSFER_BATCH_SUBMITTED_FOR_APPROVAL", actor, { transferCount: batch.transferCount, totalAmount: batch.totalAmount });
      return { ok: true, batch: summaryBatch(batch) };
    },
    async approveBatch({ actor, batchId, decision, reason = "" }) {
      await requireFinance(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "AWAITING_SECOND_APPROVAL" || String(batch.createdByUid) === String(actor.uid)) {
        throw fail("A different Finance user must review and approve this batch. The maker cannot approve their own batch.", 403, "KCB_TRANSFER_SELF_APPROVAL_FORBIDDEN");
      }
      if (decision !== "APPROVE" && decision !== "REJECT") throw fail("Select APPROVE or REJECT.", 422, "KCB_BATCH_DECISION_INVALID");
      if (decision === "REJECT") {
        batch.status = "REJECTED"; batch.rejectedByUid = String(actor.uid); batch.rejectedAt = clock().toISOString();
      } else {
        batch.approvalSnapshotHash = await approvedBatchSnapshotHash(batch);
        batch.status = "APPROVED"; batch.approvedByUid = String(actor.uid); batch.approvedAt = clock().toISOString();
      }
      batch.approvalReason = clean(reason).slice(0, 500);
      await save(COLLECTIONS.batches, batchId, batch);
      await appendAudit(batchId, decision === "APPROVE" ? "KCB_TRANSFER_BATCH_APPROVED" : "KCB_TRANSFER_BATCH_REJECTED", actor, { makerUid: batch.createdByUid, reason: batch.approvalReason });
      return { ok: true, batch: summaryBatch(batch) };
    },
    async submitBatch({ actor, batchId, confirmationPhrase }) {
      await requireFinance(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "APPROVED" || String(batch.approvedByUid) !== String(actor.uid)) {
        throw fail("Only the independent batch approver may submit this approved batch to the KCB connection.", 403, "KCB_BATCH_SUBMITTER_FORBIDDEN");
      }
      const requiredPhrase = "SEND " + String(batch.reference) + " " + String(batch.totalAmount) + " " + String(batch.currency);
      if (clean(confirmationPhrase) !== requiredPhrase) {
        throw fail("Final transfer confirmation is required. Review the payees and enter the exact batch reference, total and currency confirmation phrase.", 409, "KCB_TRANSFER_CONFIRMATION_REQUIRED");
      }
      if (!batch.approvalSnapshotHash || await approvedBatchSnapshotHash(batch) !== batch.approvalSnapshotHash) {
        throw fail("The approved transfer instructions changed after the independent approval. The batch is locked; reject and prepare a new batch for review.", 409, "KCB_APPROVED_BATCH_CHANGED");
      }
      if (!config.contractReady) throw fail("KCB has not yet supplied the subscribed Tanzania Funds Transfer API contract. The batch remains approved and no bank request was sent.", 503, "KCB_BUNI_TRANSFER_CONTRACT_REQUIRED");
      if (!publicConnectionStatus(config).oauthReady) throw fail("KCB BUNI OAuth credentials and endpoints are not ready. No bank request was sent.", 503, "KCB_BUNI_OAUTH_NOT_CONFIGURED");
      if (!config.productionAllowed) throw fail("KCB production activation has not been explicitly approved.", 403, "KCB_PRODUCTION_NOT_APPROVED");
      if (batch.recordOrigin === "ACTUAL" && (config.environment !== "PRODUCTION" || typeof env.paymentSheetActualDataGate !== "function" || await env.paymentSheetActualDataGate() !== true)) {
        throw fail("Actual payment batches require the verified ACTUAL data gate and the KCB production environment.", 403, "KCB_ACTUAL_TRANSFER_GATE_CLOSED");
      }
      if (batch.recordOrigin === "TRIAL" && config.environment === "PRODUCTION") throw fail("TRIAL data cannot be submitted to the KCB production environment.", 403, "KCB_TRIAL_TO_PRODUCTION_FORBIDDEN");
      // Validate every source row before the first external request so a later stale row cannot cause a partial batch.
      for (const transferId of batch.transferIds || []) {
        const transfer = await get(COLLECTIONS.transfers, transferId);
        if (!transfer || transfer.status !== "PREPARED") throw fail("Every approved transfer row must still be PREPARED. No bank request was sent.", 409, "KCB_APPROVED_BATCH_ROWS_CHANGED");
        const { sheet, row, signedHash, archiveHash } = await currentSheetRow(transfer.paymentSheetId, transfer.signerId);
        if (signedHash !== transfer.sourceSignedHash || archiveHash !== transfer.sourceArchiveHash ||
            Number(row.particularsVersion || 0) !== Number(transfer.particularsVersion || 0) ||
            Number(row.amount) !== Number(transfer.amount) || String(row.currency || sheet.currency || "TZS").toUpperCase() !== transfer.currency) {
          throw fail("A source payment row changed after the transfer batch was approved. No bank request was sent; reject and rebuild the batch.", 409, "KCB_SOURCE_CHANGED_AFTER_APPROVAL");
        }
      }
      const results = [];
      for (const transferId of batch.transferIds || []) {
        const transfer = await get(COLLECTIONS.transfers, transferId);
        if (!transfer || transfer.status !== "PREPARED") continue;
        const { sheet, row, particulars, signedHash, archiveHash } = await currentSheetRow(transfer.paymentSheetId, transfer.signerId);
        if (signedHash !== transfer.sourceSignedHash || archiveHash !== transfer.sourceArchiveHash ||
            Number(row.particularsVersion || 0) !== Number(transfer.particularsVersion || 0) ||
            Number(row.amount) !== Number(transfer.amount) || String(row.currency || sheet.currency || "TZS").toUpperCase() !== transfer.currency) {
          throw fail("A source payment row changed after the transfer batch was prepared. Rebuild the batch.", 409, "KCB_SOURCE_CHANGED_AFTER_PREPARATION");
        }
        const beneficiary = await decryptPaymentParticulars(transfer.beneficiaryCiphertext, { secret: secret(), envelopeId: transfer.id, signerId: transfer.signerId });
        const context = {
          batch: { reference: batch.reference, id: batch.id, currency: batch.currency, totalAmount: batch.totalAmount },
          transfer: { reference: transfer.idempotencyKey, id: transfer.id, amount: transfer.amount, currency: transfer.currency, payee: transfer.payee },
          beneficiary: { bankName: beneficiary.bankName, bankCountry: beneficiary.bankCountry || "", bankCountryName: beneficiary.bankCountryName || "", bankCode: beneficiary.bankCode || "", routingCode: beneficiary.routingCode || "", accountName: beneficiary.accountName, accountNumber: beneficiary.accountNumber, branch: beneficiary.branch || "", swiftCode: beneficiary.swiftCode || "" },
          source: { paymentSheetId: transfer.paymentSheetId, signerId: transfer.signerId, signedHash: transfer.sourceSignedHash }
        };
        const payload = renderTemplate(config.contract.transfer.requestTemplate, context);
        transfer.status = "SUBMITTING"; transfer.submittedByUid = String(actor.uid); transfer.submittingAt = clock().toISOString();
        await save(COLLECTIONS.transfers, transfer.id, transfer);
        try {
          const response = await callKcb(config.contract.transfer, payload);
          const remoteReference = pathValue(response, config.contract.response.transferReferencePath);
          if (remoteReference == null || !clean(remoteReference)) throw fail("KCB accepted a transfer request without returning the configured provider reference. The result is uncertain and must be checked by transaction query.", 502, "KCB_BUNI_PROVIDER_REFERENCE_MISSING");
          transfer.status = "PROCESSING";
          transfer.bankReference = String(remoteReference).slice(0, 160);
          transfer.bankAcceptedAt = clock().toISOString();
          transfer.providerResponseCode = String(pathValue(response, config.contract.response.transferStatusPath) || "ACCEPTED").slice(0, 80);
          await save(COLLECTIONS.transfers, transfer.id, transfer);
          results.push(summaryTransfer(transfer));
          await appendAudit(batchId, "KCB_TRANSFER_SUBMITTED", actor, { transferId: transfer.id, bankReference: transfer.bankReference, idempotencyKey: transfer.idempotencyKey });
        } catch (error) {
          transfer.status = "UNKNOWN";
          transfer.lastErrorCode = String(error?.code || "KCB_SUBMISSION_RESULT_UNKNOWN").slice(0, 80);
          transfer.lastErrorAt = clock().toISOString();
          await save(COLLECTIONS.transfers, transfer.id, transfer);
          results.push(summaryTransfer(transfer));
          await appendAudit(batchId, "KCB_TRANSFER_RESULT_UNKNOWN", actor, { transferId: transfer.id, reasonCode: transfer.lastErrorCode });
        }
      }
      const refreshed = await batchStatus({ ...batch, status: "SUBMITTED", submittedAt: clock().toISOString() });
      if (results.some(row => row.status === "UNKNOWN")) refreshed.status = "SUBMISSION_REVIEW_REQUIRED";
      else refreshed.status = "SUBMITTED";
      await save(COLLECTIONS.batches, batchId, refreshed);
      await appendAudit(batchId, "KCB_TRANSFER_BATCH_SUBMISSION_FINISHED", actor, { submittedCount: results.filter(row => row.status === "PROCESSING").length, unknownCount: results.filter(row => row.status === "UNKNOWN").length });
      return { ok: true, batch: summaryBatch(refreshed), transfers: results };
    },
    async refreshTransferStatus({ actor, transferId }) {
      await requireFinance(actor);
      const transfer = await get(COLLECTIONS.transfers, transferId);
      if (!transfer) throw fail("KCB transfer was not found.", 404, "KCB_TRANSFER_NOT_FOUND");
      if (!config.contractReady) throw fail("The KCB transfer status API contract is not configured.", 503, "KCB_BUNI_TRANSFER_CONTRACT_REQUIRED");
      if (!["PROCESSING", "UNKNOWN"].includes(transfer.status)) return summaryTransfer(transfer);
      const beneficiary = await decryptPaymentParticulars(transfer.beneficiaryCiphertext, { secret: secret(), envelopeId: transfer.id, signerId: transfer.signerId });
      const context = {
        batch: { id: transfer.batchId, reference: transfer.batchId },
        transfer: { reference: transfer.idempotencyKey, id: transfer.id, amount: transfer.amount, currency: transfer.currency, bankReference: transfer.bankReference || "" },
        beneficiary: { accountNumber: beneficiary.accountNumber, accountName: beneficiary.accountName, bankName: beneficiary.bankName, bankCountry: beneficiary.bankCountry || "", bankCountryName: beneficiary.bankCountryName || "", bankCode: beneficiary.bankCode || "", routingCode: beneficiary.routingCode || "" }
      };
      const payload = renderTemplate(config.contract.status.requestTemplate, context);
      const response = await callKcb(config.contract.status, payload);
      const statusValue = pathValue(response, config.contract.response.statusPath);
      const mapped = mappedStatus(statusValue, config.contract.response.statusMap);
      transfer.status = mapped;
      transfer.providerStatus = String(statusValue || "UNKNOWN").slice(0, 80);
      transfer.statusCheckedAt = clock().toISOString();
      const reference = pathValue(response, config.contract.response.bankReferencePath || config.contract.response.transferReferencePath);
      if (reference != null) transfer.bankReference = String(reference).slice(0, 160);
      if (mapped === "PAID") transfer.completedAt = clock().toISOString();
      await save(COLLECTIONS.transfers, transferId, transfer);
      await appendAudit(transfer.batchId, "KCB_TRANSFER_STATUS_REFRESHED", actor, { transferId, status: mapped, bankReference: transfer.bankReference || null });
      const batch = await get(COLLECTIONS.batches, transfer.batchId);
      if (batch) await save(COLLECTIONS.batches, batch.id, await batchStatus(batch));
      return summaryTransfer(transfer);
    },
    async importStatementCsv({ actor, csvText, statementReference = "" }) {
      await requireFinance(actor);
      const rows = parseCsv(csvText);
      const statementId = "KCB-STATEMENT-" + (await sha256Hex(new TextEncoder().encode(String(statementReference || "") + "|" + rows.map(row => [row.irpaReference,row.bankReference,row.amount,row.currency,row.direction,row.status,row.transactionDate].join(":")).join("|")))).slice(0, 32).toUpperCase();
      const existing = await get(COLLECTIONS.reconciliations, statementId);
      if (existing) return { ok: true, idempotent: true, reconciliation: existing.summary };
      const results = [];
      const plannedMatches = [];
      const seenBankReferences = new Set();
      const seenIrpaReferences = new Set();
      const matchedOrigins = new Set();
      for (const row of rows) {
        const candidate = await firestore.list(COLLECTIONS.transfers, "idempotencyKey", row.irpaReference, 10);
        const exact = candidate.filter(item => item.amount === row.amount && item.currency === row.currency);
        const transfer = exact.length === 1 ? exact[0] : null;
        const bankReferenceKey = row.bankReference.toUpperCase();
        const irpaReferenceKey = row.irpaReference.toUpperCase();
        const duplicateBankReference = seenBankReferences.has(bankReferenceKey);
        const duplicateIrpaReference = seenIrpaReferences.has(irpaReferenceKey);
        seenBankReferences.add(bankReferenceKey);
        seenIrpaReferences.add(irpaReferenceKey);
        const priorBankReference = await firestore.list(COLLECTIONS.transfers, "bankReference", row.bankReference, 5);
        if (row.direction !== "DEBIT" || row.status !== "SETTLED" || !transfer || transfer.reconciliationStatus === "RECONCILED" || duplicateBankReference || duplicateIrpaReference || priorBankReference.some(item => item.id !== transfer.id && item.reconciliationStatus === "RECONCILED")) {
          results.push({ rowNumber: row.rowNumber, status: "EXCEPTION", reason: duplicateBankReference || priorBankReference.some(item => item.id !== transfer?.id && item.reconciliationStatus === "RECONCILED") ? "DUPLICATE_BANK_REFERENCE" : duplicateIrpaReference ? "DUPLICATE_IRPA_REFERENCE" : exact.length > 1 ? "AMBIGUOUS_TRANSFER_MATCH" : !transfer ? "NO_EXACT_TRANSFER_MATCH" : row.direction !== "DEBIT" ? "NOT_A_DEBIT" : row.status !== "SETTLED" ? "NOT_SETTLED" : "ALREADY_RECONCILED" });
          continue;
        }
        matchedOrigins.add(String(transfer.recordOrigin || "TRIAL"));
        plannedMatches.push({ row, transfer });
      }
      if (matchedOrigins.size > 1) throw fail("One statement import cannot mix TRIAL and ACTUAL transfer records. Separate the statement files before reconciliation.", 409, "KCB_STATEMENT_ENVIRONMENT_MIXED");
      for (const { row, transfer } of plannedMatches) {
        transfer.status = "PAID";
        transfer.bankReference = row.bankReference;
        transfer.completedAt = row.transactionDate || clock().toISOString();
        transfer.reconciliationStatus = "RECONCILED";
        transfer.reconciledAt = clock().toISOString();
        transfer.reconciledByUid = String(actor.uid);
        await save(COLLECTIONS.transfers, transfer.id, transfer);
        results.push({ rowNumber: row.rowNumber, transferId: transfer.id, status: "RECONCILED", bankReference: row.bankReference });
      }
      const summary = {
        statementReference: clean(statementReference).slice(0, 120),
        rows: rows.length, matched: results.filter(item => item.status === "RECONCILED").length,
        exceptions: results.filter(item => item.status === "EXCEPTION").length,
        importedByUid: String(actor.uid), importedAt: clock().toISOString()
      };
      await firestore.create(COLLECTIONS.reconciliations, statementId, { id: statementId, bank: "KCB Bank Tanzania", recordOrigin: matchedOrigins.values().next().value || "UNMATCHED", summary, results, importedAt: summary.importedAt });
      await appendAudit(statementId, "KCB_BANK_STATEMENT_IMPORTED", actor, summary);
      return { ok: true, idempotent: false, reconciliation: summary, results };
    },
    async listReconciliations({ actor }) {
      await requireFinance(actor);
      const rows = await firestore.list(COLLECTIONS.reconciliations, "bank", "KCB Bank Tanzania", 100);
      return rows.slice(-100).reverse().map(item => ({ id: item.id, ...(item.summary || {}) }));
    },
    async bankOperationsAccessPreflight({ actor }) {
      if (!financeIdentity(actor)) return { allowed: false, requiresTwoFactor: false };
      const factorPresent = Boolean(String(actor.firebaseClaims?.signInSecondFactor || "").trim());
      if (await financeOffice(actor)) return { allowed: factorPresent, requiresTwoFactor: !factorPresent, accessType: "FINANCE" };
      let operator = await get(COLLECTIONS.operators, String(actor.uid));
      if (!operator || String(operator.email || "").toLowerCase() !== String(actor.email).toLowerCase() ||
          !Array.isArray(operator.capabilities) || !operator.capabilities.includes("BANK_OPERATIONS") ||
          !["PENDING_2FA", "ACTIVE"].includes(operator.status)) return { allowed: false, requiresTwoFactor: false };
      if (factorPresent && operator.status === "PENDING_2FA") {
        await finance(actor);
        operator = await get(COLLECTIONS.operators, String(actor.uid));
      }
      return {
        allowed: factorPresent && operator?.status === "ACTIVE" && operator.permissionsActivated === true,
        requiresTwoFactor: !factorPresent || operator?.status === "PENDING_2FA",
        accessType: "BANK_SYSTEM_OPERATOR"
      };
    },
    async bankOperationsAccess({ actor }) {
      await requireFinance(actor);
      return { allowed: true, accessType: await financeOffice(actor) ? "FINANCE" : "BANK_SYSTEM_OPERATOR" };
    },
    async listBankOperations({ actor }) {
      const [signatories, operators] = await Promise.all([
        firestore.list(COLLECTIONS.signatories, "bank", "KCB Bank Tanzania", 100),
        firestore.list(COLLECTIONS.operators, "sourcePortal", "ADMINISTRATIVE_PROFILES", 100)
      ]);
      return {
        signatories: signatories.slice(-100).reverse().map(({ id, fullName, email, employeeUid, bankAccountReference, mandateDescription, status, bankMandateVerified, effectiveFrom, effectiveTo, createdAt }) =>
          ({ id, fullName, email, employeeUid, bankAccountReference, mandateDescription, status, bankMandateVerified, effectiveFrom, effectiveTo, createdAt })),
        operators: operators.slice(-100).reverse().map(({ uid, email, displayName, capabilities, status, permissionsActivated, createdAt, revokedAt }) =>
          ({ uid, email, displayName, capabilities, status, permissionsActivated, createdAt, revokedAt }))
      };
    },
    async addBankSignatory({ actor, body }) {
      const fullName = clean(body?.fullName).slice(0, 160);
      const email = clean(body?.email).toLowerCase().slice(0, 254);
      const employeeUid = clean(body?.employeeUid).slice(0, 128);
      const bankAccountReference = clean(body?.bankAccountReference).slice(0, 120);
      const mandateDescription = clean(body?.mandateDescription).slice(0, 500);
      const effectiveFrom = clean(body?.effectiveFrom).slice(0, 10);
      const effectiveTo = clean(body?.effectiveTo).slice(0, 10);
      if (!fullName || !mandateDescription || !effectiveFrom || (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) {
        throw fail("Provide a signatory name, mandate scope, effective date and a valid email when supplied.", 400, "BANK_SIGNATORY_FIELDS_INVALID");
      }
      const id = crypto.randomUUID();
      const record = {
        id, bank: "KCB Bank Tanzania", fullName, email: email || null, employeeUid: employeeUid || null,
        bankAccountReference: bankAccountReference || null, mandateDescription, effectiveFrom, effectiveTo: effectiveTo || null,
        status: "PENDING_BANK_VERIFICATION", bankMandateVerified: false, operationalAuthority: false,
        sourcePortal: "ADMINISTRATIVE_PROFILES", createdByUid: String(actor.uid), createdAt: clock().toISOString()
      };
      await firestore.create(COLLECTIONS.signatories, id, record);
      await appendAudit(id, "KCB_BANK_SIGNATORY_PROPOSED", actor, { fullName, employeeUid: employeeUid || null, status: record.status });
      return { ok: true, signatory: record };
    },
    async addBankOperator({ actor, body }) {
      const uid = clean(body?.uid).slice(0, 128);
      if (!uid) throw fail("A verified IRPA officer UID is required.", 400, "BANK_OPERATOR_UID_REQUIRED");
      if (typeof env.verifyBankOperatorIdentity !== "function") throw fail("Officer identity verification is unavailable.", 503, "BANK_OPERATOR_IDENTITY_CHECK_UNAVAILABLE");
      const identity = await env.verifyBankOperatorIdentity(uid);
      if (uid === String(actor.uid)) throw fail("The ED cannot grant bank-system operator access to their own account.", 403, "BANK_OPERATOR_SELF_GRANT_FORBIDDEN");
      const existing = await get(COLLECTIONS.operators, uid);
      if (existing?.status === "ACTIVE" || existing?.status === "PENDING_2FA") throw fail("This officer already has an active or pending bank-operator assignment.", 409, "BANK_OPERATOR_ALREADY_ASSIGNED");
      const record = {
        uid, email: identity.email, displayName: identity.displayName || clean(body?.displayName).slice(0, 160),
        capabilities: ["BANK_OPERATIONS"], status: "PENDING_2FA", permissionsActivated: false, authorityActivated: false,
        sourcePortal: "ADMINISTRATIVE_PROFILES", createdByUid: String(actor.uid), createdAt: clock().toISOString()
      };
      await firestore.create(COLLECTIONS.operators, uid, record);
      await appendAudit(uid, "KCB_BANK_OPERATOR_GRANTED_PENDING_2FA", actor, { operatorEmail: record.email, capabilities: record.capabilities });
      return { ok: true, operator: record };
    },
    async revokeBankOperator({ actor, uid, reason }) {
      const record = await get(COLLECTIONS.operators, uid);
      if (!record || ["REVOKED", "EXPIRED"].includes(record.status)) throw fail("An active bank-system operator assignment was not found.", 404, "BANK_OPERATOR_NOT_FOUND");
      record.status = "REVOKED"; record.permissionsActivated = false; record.revokedAt = clock().toISOString();
      record.revokedByUid = String(actor.uid); record.revocationReason = clean(reason).slice(0, 500);
      await save(COLLECTIONS.operators, uid, record);
      await appendAudit(uid, "KCB_BANK_OPERATOR_REVOKED", actor, { reason: record.revocationReason });
      return { ok: true, operator: { uid, status: record.status, permissionsActivated: false } };
    },
    async revokeBankSignatory({ actor, id, reason }) {
      const record = await get(COLLECTIONS.signatories, id);
      if (!record || record.status === "REVOKED") throw fail("A bank signatory record was not found.", 404, "BANK_SIGNATORY_NOT_FOUND");
      record.status = "REVOKED"; record.operationalAuthority = false; record.revokedAt = clock().toISOString();
      record.revokedByUid = String(actor.uid); record.revocationReason = clean(reason).slice(0, 500);
      await save(COLLECTIONS.signatories, id, record);
      await appendAudit(id, "KCB_BANK_SIGNATORY_REVOKED", actor, { reason: record.revocationReason });
      return { ok: true, signatory: { id, status: record.status, operationalAuthority: false } };
    }
  });
}

const localKcbLocks = new Map();
async function withKcbBankLock(ctx, key, operation) {
  const lockKey = "kcb-bank-transfer:" + String(key || "global");
  const namespace = ctx.paymentSheetProcessor;
  if (namespace?.idFromName) {
    const stub = namespace.get(namespace.idFromName(lockKey));
    const acquired = await stub.fetch(new Request("https://payment-sheet-processor/lock", { method: "POST" }));
    const result = await acquired.json().catch(() => ({}));
    if (!acquired.ok || result.ok !== true || !result.token) {
      throw fail(String(result.error || "A concurrent bank-transfer operation is in progress."), acquired.status || 409, String(result.code || "KCB_TRANSFER_CONCURRENT_UPDATE"));
    }
    try { return await operation(); }
    finally {
      await stub.fetch(new Request("https://payment-sheet-processor/unlock", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: result.token })
      })).catch(() => {});
    }
  }
  const previous = localKcbLocks.get(lockKey) || Promise.resolve();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const tail = previous.then(() => gate);
  localKcbLocks.set(lockKey, tail);
  await previous;
  try { return await operation(); }
  finally { release(); if (localKcbLocks.get(lockKey) === tail) localKcbLocks.delete(lockKey); }
}

export async function handleKcbBankTransferRoute(request, ctx) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  const headers = ctx.corsHeaders?.(request) || {};
  const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store, private", "pragma": "no-cache", ...headers } });
  const failResponse = error => json({ ok: false, error: String(error?.message || "KCB Bank Transfer request failed."), code: String(error?.code || "KCB_TRANSFER_FAILURE") }, Number(error?.status) || 500);
  const requireUser = async () => {
    const user = await ctx.authenticate(request);
    if (!user?.uid || !user?.email || user.emailVerified !== true) throw fail("A signed-in, verified IRPA account is required.", 401, "AUTH_REQUIRED");
    if (!String(user.firebaseClaims?.signInSecondFactor || "").trim()) throw fail("Bank operations require a completed Firebase two-factor sign-in. Sign out and sign in again using your enrolled second factor.", 403, "BANK_OPERATIONS_2FA_REQUIRED");
    if (typeof ctx.verifyFreshEmail !== "function") throw fail("Fresh email verification is unavailable.", 503, "FRESH_EMAIL_VERIFICATION_UNAVAILABLE");
    return ctx.verifyFreshEmail(user);
  };
  const requireExecutiveDirector = async actor => {
    if (typeof actor?.verifyExecutiveDirector !== "function") throw fail("Executive Director authority verification is unavailable.", 503, "ED_AUTHORITY_VERIFICATION_UNAVAILABLE");
    const verified = await actor.verifyExecutiveDirector();
    if (verified?.verified !== true) throw fail("Only the active Executive Director may manage bank signatories and system operators.", 403, "ED_AUTHORITY_REQUIRED");
  };
  const service = createKcbBankTransferService({
    firestore: ctx.firestore, storage: ctx.storage, audit: ctx.audit,
    env: { ...ctx.kcbBuni, resolvePaymentFinanceAuthority: ctx.resolvePaymentFinanceAuthority,
      paymentSheetActualDataGate: ctx.paymentSheetActualDataGate,
      verifyBankOperatorIdentity: ctx.verifyBankOperatorIdentity,
      IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY: ctx.paymentSheetEncryptionKey },
    fetchImpl: ctx.fetch || globalThis.fetch, now: ctx.clock || (() => new Date())
  });
  try {
    if (method === "GET" && path === "/api/kcb-bank-transfer/bank-operations/my-access") {
      const user = await ctx.authenticate(request);
      if (!user?.uid || !user?.email || user.emailVerified !== true) throw fail("A signed-in, verified IRPA account is required.", 401, "AUTH_REQUIRED");
      if (typeof ctx.verifyFreshEmail !== "function") throw fail("Fresh email verification is unavailable.", 503, "FRESH_EMAIL_VERIFICATION_UNAVAILABLE");
      const actor = await ctx.verifyFreshEmail(user);
      return json({ ok: true, ...(await service.bankOperationsAccessPreflight({ actor })) });
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/bank-operations/roster") {
      const actor = await requireUser();
      await requireExecutiveDirector(actor);
      return json({ ok: true, ...(await service.listBankOperations({ actor })) });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/bank-operations/signatories") {
      const actor = await requireUser();
      await requireExecutiveDirector(actor);
      const body = await request.json().catch(() => ({}));
      return json(await service.addBankSignatory({ actor, body }), 201);
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/bank-operations/operators") {
      const actor = await requireUser();
      await requireExecutiveDirector(actor);
      const body = await request.json().catch(() => ({}));
      return json(await service.addBankOperator({ actor, body }), 201);
    }
    const operatorRevokePrefix = "/api/kcb-bank-transfer/bank-operations/operators/";
    const operatorRevokeUid = path.startsWith(operatorRevokePrefix) && path.endsWith("/revoke") ? path.slice(operatorRevokePrefix.length, -7) : "";
    if (method === "POST" && /^[A-Za-z0-9_-]{1,128}$/.test(operatorRevokeUid)) {
      const actor = await requireUser();
      await requireExecutiveDirector(actor);
      const body = await request.json().catch(() => ({}));
      return json(await service.revokeBankOperator({ actor, uid: operatorRevokeUid, reason: body.reason }));
    }
    const signatoryRevokePrefix = "/api/kcb-bank-transfer/bank-operations/signatories/";
    const signatoryRevokeId = path.startsWith(signatoryRevokePrefix) && path.endsWith("/revoke") ? path.slice(signatoryRevokePrefix.length, -7) : "";
    if (method === "POST" && /^[A-Za-z0-9_-]{8,100}$/.test(signatoryRevokeId)) {
      const actor = await requireUser();
      await requireExecutiveDirector(actor);
      const body = await request.json().catch(() => ({}));
      return json(await service.revokeBankSignatory({ actor, id: signatoryRevokeId, reason: body.reason }));
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/connection/status") {
      const actor = await requireUser();
      const result = service.connectionStatus();
      await service.bankOperationsAccess({ actor });
      return json({ ok: true, ...result });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/connection/test") {
      const actor = await requireUser();
      return json(await service.testConnection({ actor }));
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/eligible-payment-sheets") {
      const actor = await requireUser();
      return json({ ok: true, sheets: await service.eligibleSheets({ actor }) });
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/batches") {
      const actor = await requireUser();
      return json({ ok: true, batches: await service.listBatches({ actor }) });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/batches") {
      const actor = await requireUser();
      const body = await request.json().catch(() => ({}));
      return json(await withKcbBankLock(ctx, "sheet:" + String(body.paymentSheetId || ""), () => service.prepareBatch({ actor, paymentSheetId: body.paymentSheetId })), 201);
    }
    const batchAction = path.match(/^\/api\/kcb-bank-transfer\/batches\/([A-Za-z0-9_-]{8,100})\/(submit-for-approval|approve|submit|transfers)$/);
    if (batchAction) {
      const actor = await requireUser(), batchId = batchAction[1], action = batchAction[2];
      if (method === "GET" && action === "transfers") return json({ ok: true, transfers: await service.listTransfers({ actor, batchId }) });
      if (method !== "POST") throw fail("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
      if (action === "submit-for-approval") return json(await withKcbBankLock(ctx, batchId, () => service.submitForApproval({ actor, batchId })));
      const body = await request.json().catch(() => ({}));
      if (action === "approve") return json(await withKcbBankLock(ctx, batchId, () => service.approveBatch({ actor, batchId, decision: body.decision, reason: body.reason })));
      if (action === "submit") return json(await withKcbBankLock(ctx, batchId, () => service.submitBatch({ actor, batchId, confirmationPhrase: body.confirmationPhrase })));
    }
    const statusMatch = path.match(/^\/api\/kcb-bank-transfer\/transfers\/([A-Za-z0-9_-]{8,100})\/status$/);
    if (method === "POST" && statusMatch) {
      const actor = await requireUser();
      return json({ ok: true, transfer: await withKcbBankLock(ctx, statusMatch[1], () => service.refreshTransferStatus({ actor, transferId: statusMatch[1] })) });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/reconciliation/import-csv") {
      const actor = await requireUser();
      const body = await request.json().catch(() => ({}));
      if (typeof body.csvText !== "string" || body.csvText.length > 2_000_000) throw fail("Supply a CSV statement up to 2 MB.", 413, "KCB_STATEMENT_TOO_LARGE");
      const lockKey = "statement:" + await sha256Hex(new TextEncoder().encode(String(body.statementReference || "") + "|" + body.csvText));
      return json(await withKcbBankLock(ctx, lockKey, () => service.importStatementCsv({ actor, csvText: body.csvText, statementReference: body.statementReference || "" })), 201);
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/reconciliations") {
      const actor = await requireUser();
      return json({ ok: true, reconciliations: await service.listReconciliations({ actor }) });
    }
    return json({ ok: false, error: "KCB Bank Transfer route not found.", code: "NOT_FOUND" }, 404);
  } catch (error) { return failResponse(error); }
}
