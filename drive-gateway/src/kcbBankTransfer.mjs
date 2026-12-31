import { decryptPaymentParticulars, encryptPaymentParticulars, sha256Hex } from "./paymentSheet.mjs";

export const KCB_PAYMENT_ACCESS_DECLARATION_VERSION = "2026-12-31-v2";
export const KCB_PAYMENT_ACCESS_DECLARATION_TEXT = [
  "I will access IRPA payment operations only through my own verified IRPA account and only for duties and authority currently assigned to me.",
  "I will complete the required two-factor authentication, protect my credentials and never share, forward or bypass an authenticated session.",
  "I will treat Payment Sheets, payee information, payment amounts, banking particulars and supporting records as confidential and use them only for authorised IRPA work.",
  "I will independently verify the Payment Sheet, payee, amount, currency and supporting authorisation before performing my assigned stage.",
  "I understand that the four separate duties are Finance preparation, independent senior Finance verification, DIO checking, and final ED authorisation with KCB dispatch. The ED alone performs the final authorisation and dispatch after the three prior stages. I will not perform another officer's assigned stage, impersonate another officer or approve my own work.",
  "I understand that a submitted or accepted bank instruction is not proof of settlement. A payment is treated as paid only after a verified final bank status or exact settled bank-statement reconciliation.",
  "I will not repeat or retry a bank instruction when its result is uncertain. I will refer an UNKNOWN or disputed result to Finance for controlled status enquiry and reconciliation.",
  "I understand that payment actions and this declaration acknowledgement are recorded in the IRPA audit trail, and I will promptly report suspected misuse, discrepancy or unauthorised access."
].join("\n");

const COLLECTIONS = Object.freeze({
  sheets: "paymentSheets",
  transfers: "financeBankTransfers",
  batches: "financeBankTransferBatches",
  reconciliations: "financeBankReconciliations",
  audit: "financeBankTransferAudit"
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
    preparedByUid: record.preparedByUid || record.createdByUid || null,
    checkedByUid: record.checkedByUid || null,
    initiatedByUid: record.initiatedByUid || null,
    authorisedByUid: record.authorisedByUid || null,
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
    preparedByUid: batch.createdByUid || null,
    checkedByUid: batch.checkedByUid || batch.approvedByUid || null,
    dioCheckedByUid: batch.dioCheckedByUid || null,
    initiatedByUid: batch.initiatedByUid || null,
    authorisedByUid: batch.authorisedByUid || null,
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
  const validAuthenticatedActor = actor => typeof actor?.uid === "string" && Boolean(actor.uid) &&
    typeof actor?.email === "string" && Boolean(actor.email) &&
    actor?.emailVerified === true;
  const executiveDirectorHolder = async actor => {
    if (!validAuthenticatedActor(actor) || typeof env.resolvePaymentExecutiveDirectorAuthority !== "function") return null;
    const authority = await env.resolvePaymentExecutiveDirectorAuthority(actor);
    if (authority?.verified !== true || authority?.current !== true ||
        String(authority?.authorityRole || "").trim() !== "Executive Director" ||
        String(authority?.authorityCapacity || "").toLowerCase() !== "holder" ||
        !clean(authority?.authoritySourceRecordId)) return null;
    return authority;
  };
  const directorInternalOversightHolder = async actor => {
    if (!validAuthenticatedActor(actor) || typeof env.resolvePaymentDioAuthority !== "function") return null;
    const authority = await env.resolvePaymentDioAuthority(actor);
    if (authority?.verified !== true || authority?.current !== true ||
        String(authority?.authorityRole || "").trim() !== "Director Internal Oversight" ||
        String(authority?.authorityCapacity || "").toLowerCase() !== "holder" ||
        !clean(authority?.authoritySourceRecordId)) return null;
    return authority;
  };
  const finance = async actor => validAuthenticatedActor(actor) &&
    typeof env.resolvePaymentFinanceAuthority === "function" &&
    await env.resolvePaymentFinanceAuthority(actor, "Finance") === true;
  const requireFinance = async actor => {
    if (await executiveDirectorHolder(actor)) {
      throw fail("The Executive Director is reserved for final internal payment authorisation and cannot prepare, verify or initiate a bank transfer.", 403, "KCB_EXECUTIVE_DIRECTOR_RESERVED_VOTE_HOLDER");
    }
    if (await directorInternalOversightHolder(actor)) {
      throw fail("The Director Internal Oversight is reserved for the independent DIO payment check and cannot perform Finance preparation, verification or bank initiation.", 403, "KCB_DIO_RESERVED_OVERSIGHT_ROLE");
    }
    if (!(await finance(actor))) throw fail("This action is restricted to an active, authenticated IRPA Finance officer.", 403, "KCB_FINANCE_ACCESS_FORBIDDEN");
  };
  const requireExecutiveDirectorHolder = async actor => {
    const authority = await executiveDirectorHolder(actor);
    if (!authority) throw fail("Only the current Executive Director office-holder, verified against the active institutional appointment, may cast the final payment vote.", 403, "KCB_EXECUTIVE_DIRECTOR_VOTE_REQUIRED");
    return authority;
  };
  const requirePaymentAccess = async actor => {
    const authority = await executiveDirectorHolder(actor);
    if (authority) return { accessRole: "EXECUTIVE_DIRECTOR", authority };
    const oversightAuthority = await directorInternalOversightHolder(actor);
    if (oversightAuthority) return { accessRole: "DIRECTOR_INTERNAL_OVERSIGHT", authority: oversightAuthority };
    if (await finance(actor)) return { accessRole: "FINANCE", authority: null };
    throw fail("This action requires an active Finance office assignment or a current Executive Director / Director Internal Oversight office-holder identity.", 403, "KCB_PAYMENT_ACCESS_FORBIDDEN");
  };
  const appendAudit = async (recordId, event, actor, details = {}) => {
    const item = { id: crypto.randomUUID(), recordId, event, actorUid: String(actor?.uid || ""), at: clock().toISOString(), ...details };
    await firestore.create(COLLECTIONS.audit, item.id, item);
  };
  const save = (collection, id, value) => firestore.update(collection, id, value);
  const get = (collection, id) => firestore.get(collection, id);
  const nextActionForStatus = status => ({
    PREPARATION_FAILED: "Finance must review the incomplete preparation record; no bank transfer was submitted.",
    DRAFT: "The preparer must submit the batch for independent checking.",
    AWAITING_SECOND_APPROVAL: "The senior Finance verifier must independently verify or reject the batch.",
    AWAITING_DIO_CHECK: "The current DIO office-holder must independently check or reject the Finance-verified batch.",
    APPROVED: "Legacy approval state: this record does not prove the required DIO check. Do not dispatch it; return it for controlled review and rebuild under the current Finance verification → DIO check → ED final-authorisation workflow.",
    AWAITING_FINAL_AUTHORIZATION: "The current ED office-holder must review the checked batch, authorise it and dispatch the transaction to KCB.",
    AUTHORISED_FOR_BANK_INITIATION: "The ED-authorised batch is awaiting or resuming the ED-controlled KCB dispatch.",
    BANK_SUBMISSION_IN_PROGRESS: "The Gateway is processing the bank submission. Do not retry if the result is uncertain.",
    SUBMITTED: "Finance must monitor the bank response and reconcile settlement. Submission is not proof of payment.",
    PROCESSING: "Finance must monitor the bank response and reconcile settlement. Submission is not proof of payment.",
    UNKNOWN: "Finance must resolve the uncertain result through a controlled status enquiry or reconciliation. Do not automatically retry.",
    SUBMISSION_REVIEW_REQUIRED: "Finance must resolve the uncertain result through a controlled status enquiry or reconciliation. Do not automatically retry.",
    PARTIALLY_PAID: "Finance must review the remaining unsettled transfers and reconciliation exceptions.",
    PAID: "The batch has been verified as settled and reconciled in IRPA-DBGS.",
    REJECTED: "The batch was rejected. The preparer must review the reason before any replacement batch is prepared.",
    FAILED: "Finance must review the failed transfer records and follow the controlled correction process.",
    REVERSED: "Finance must review the bank reversal and reconcile the institutional records."
  }[String(status || "").toUpperCase()] || "Finance must review the outstanding payment status in the KCB workspace.");
  const openStatuses = new Set(["PREPARATION_FAILED","DRAFT","AWAITING_SECOND_APPROVAL","AWAITING_DIO_CHECK","APPROVED","AWAITING_FINAL_AUTHORIZATION","AUTHORISED_FOR_BANK_INITIATION","SUBMITTED","SUBMISSION_REVIEW_REQUIRED","PROCESSING","UNKNOWN","PARTIALLY_PAID","FAILED","REVERSED"]);
  const participantRoleLabels = Object.freeze({
    preparer: "Prepared by",
    checker: "Finance verified by",
    dioChecker: "DIO checked by",
    initiator: "Dispatched by ED",
    authoriser: "Authorised and dispatched by ED",
    requester: "Payment Sheet requester",
    sheetAuthoriser: "Payment Sheet authoriser",
    rejector: "Batch reviewer"
  });
  const getBatchParticipants = async batch => {
    const participants = new Map();
    const add = (uid, role) => {
      const value = clean(uid);
      if (!value || value.length > 256) return;
      if (!participants.has(value)) participants.set(value, new Set());
      participants.get(value).add(role);
    };
    add(batch.createdByUid, participantRoleLabels.preparer);
    add(batch.checkedByUid || batch.approvedByUid, participantRoleLabels.checker);
    add(batch.dioCheckedByUid, participantRoleLabels.dioChecker);
    add(batch.initiatedByUid, participantRoleLabels.initiator);
    add(batch.authorisedByUid, participantRoleLabels.authoriser);
    add(batch.rejectedByUid, participantRoleLabels.rejector);
    const sheet = await get(COLLECTIONS.sheets, String(batch.paymentSheetId || "")).catch(() => null);
    if (sheet) {
      for (const uid of [sheet.requesterUid, sheet.documentOwnerUid, sheet.authoriserUid, sheet.ownerUid, sheet.requestedByUid, sheet.createdByUid]) {
        add(uid, participantRoleLabels.requester);
      }
      for (const row of sheet.signers || []) {
        const decision = row.authorisation || row.authorization || {};
        add(decision.authorisedByUid || decision.authorizedByUid || decision.decidedByUid || decision.actorUid, participantRoleLabels.sheetAuthoriser);
      }
    }
    return [...participants.entries()].map(([uid, roles]) => ({ uid, roles: [...roles] }));
  };
  const notifyBatchParticipants = async (batch, { eventKey, reminder = false, detail = "" } = {}) => {
    if (!batch || !clean(batch.id) || typeof env.resolvePaymentStaffEmail !== "function" || typeof env.sendPaymentNotice !== "function") {
      return { sent: 0, failed: 0, skipped: true };
    }
    const participants = await getBatchParticipants(batch).catch(() => []);
    const timestamp = clock().toISOString();
    const nowMs = new Date(timestamp).getTime();
    const notificationState = { ...(batch.emailNotificationState || {}) };
    const reminderState = { ...(batch.outstandingReminderByUid || {}) };
    let sent = 0, failed = 0;
    for (const participant of participants) {
      const uidHash = (await sha256Hex(new TextEncoder().encode(participant.uid))).slice(0, 40);
      const eventHash = (await sha256Hex(new TextEncoder().encode(String(eventKey || batch.status)))).slice(0, 24);
      const stateKey = eventHash + "_" + uidHash;
      if (reminder) {
        const prior = Date.parse(String(reminderState[uidHash] || ""));
        if (Number.isFinite(prior) && nowMs - prior < 24 * 60 * 60 * 1000) continue;
      } else if (notificationState[stateKey]?.sentAt) {
        continue;
      }
      try {
        const identity = await env.resolvePaymentStaffEmail(participant.uid);
        const email = clean(identity?.email).toLowerCase();
        if (identity?.emailVerified !== true || identity?.disabled === true || !email) {
          throw fail("The participant does not have a current verified IRPA email address.", 409, "PAYMENT_PARTICIPANT_EMAIL_UNVERIFIED");
        }
        const status = String(batch.status || "UNKNOWN").toUpperCase();
        const subject = (reminder ? "Reminder: " : "IRPA payment update: ") + String(batch.reference || batch.id);
        const text = [
          "IRPA Digital Board Governance System — Finance payment notification",
          "",
          "Dear IRPA officer,",
          "You are receiving this notice because your recorded role is involved in this payment workflow.",
          "Payment batch: " + String(batch.reference || batch.id),
          "Payment Sheet reference: " + String(batch.paymentSheetId || "Not recorded"),
          "Current status: " + status.replace(/_/g, " "),
          "Your recorded role(s): " + participant.roles.join(", "),
          "Batch total: " + String(batch.totalAmount ?? "Not available") + " " + String(batch.currency || ""),
          "Outstanding action: " + nextActionForStatus(status),
          ...(detail ? ["Additional update: " + String(detail).slice(0, 240)] : []),
          "",
          "Open IRPA-DBGS and navigate to Finance → KCB Bank Transfer & Reconciliation to review the authenticated payment record.",
          "This notification contains no bank account particulars or signed payment document. Do not reply with banking details.",
          "A bank submission or acceptance is not proof of settlement. An uncertain result must be checked and reconciled; do not retry it automatically.",
          "",
          "IRPA Finance"
        ].join("\n");
        const delivery = await env.sendPaymentNotice({ email, subject, text });
        if (delivery?.accepted !== true) throw fail("The mail provider did not confirm acceptance of the notification.", 502, "PAYMENT_EMAIL_NOT_ACCEPTED");
        const sentAt = clock().toISOString();
        reminderState[uidHash] = sentAt;
        if (!reminder) notificationState[stateKey] = { sentAt, messageId: clean(delivery.messageId || "").slice(0, 160), eventKey: String(eventKey || batch.status) };
        batch.emailNotificationState = notificationState;
        batch.outstandingReminderByUid = reminderState;
        await save(COLLECTIONS.batches, String(batch.id), batch);
        await appendAudit(batch.id, reminder ? "KCB_OUTSTANDING_PAYMENT_REMINDER_SENT" : "KCB_PAYMENT_EMAIL_NOTIFICATION_SENT", null, {
          recipientUid: participant.uid, recipientUidHash: uidHash, roles: participant.roles,
          status, eventKey: String(eventKey || batch.status), messageId: clean(delivery.messageId || "").slice(0, 160) || null
        });
        sent++;
      } catch (error) {
        failed++;
        await appendAudit(batch.id, reminder ? "KCB_OUTSTANDING_PAYMENT_REMINDER_FAILED" : "KCB_PAYMENT_EMAIL_NOTIFICATION_FAILED", null, {
          recipientUid: participant.uid, recipientUidHash: uidHash, roles: participant.roles,
          status: String(batch.status || "UNKNOWN"), eventKey: String(eventKey || batch.status),
          reasonCode: String(error?.code || "PAYMENT_EMAIL_DELIVERY_FAILED").slice(0, 80)
        }).catch(() => {});
      }
    }
    return { sent, failed, skipped: false };
  };
  const declarationRecordId = async uid => "KCB-ACCESS-DECL-" + (await sha256Hex(new TextEncoder().encode(
    String(uid) + "|" + KCB_PAYMENT_ACCESS_DECLARATION_VERSION
  ))).slice(0, 40).toUpperCase();
  const dispatchOutstandingRemindersCore = async actor => {
    const batches = await firestore.list(COLLECTIONS.batches, "bank", "KCB Bank Tanzania", 100);
    let sent = 0, failed = 0, examined = 0;
    for (const batch of batches.slice(-100)) {
      if (!openStatuses.has(String(batch.status || "").toUpperCase())) continue;
      examined++;
      const result = await notifyBatchParticipants(batch, { reminder: true, eventKey: "OUTSTANDING_" + String(batch.status || "UNKNOWN") });
      sent += result.sent || 0;
      failed += result.failed || 0;
    }
    await appendAudit("KCB-OUTSTANDING-REMINDERS", "KCB_OUTSTANDING_PAYMENT_REMINDERS_DISPATCHED", actor, {
      batchesExamined: examined, emailsAccepted: sent, emailFailures: failed,
      dispatchSource: actor?.uid === "GATEWAY_SCHEDULER" ? "SCHEDULED_WORKER" : "AUTHENTICATED_FINANCE"
    });
    return { ok: true, batchesExamined: examined, emailsAccepted: sent, emailFailures: failed, reminderIntervalHours: 24 };
  };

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
    else if (transfers.length > 0 && batch.failedCount === transfers.length) batch.status = "FAILED";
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
    async getPaymentAccessDeclaration({ actor }) {
      const access = await requirePaymentAccess(actor);
      const id = await declarationRecordId(actor.uid);
      const record = await get(COLLECTIONS.audit, id);
      const email = clean(actor.email).toLowerCase();
      const isExecutiveDirector = access.accessRole === "EXECUTIVE_DIRECTOR";
      const isDirectorInternalOversight = access.accessRole === "DIRECTOR_INTERNAL_OVERSIGHT";
      return {
        required: true,
        version: KCB_PAYMENT_ACCESS_DECLARATION_VERSION,
        declarationText: KCB_PAYMENT_ACCESS_DECLARATION_TEXT,
        acknowledged: record?.status === "ACKNOWLEDGED" &&
          record?.declarationVersion === KCB_PAYMENT_ACCESS_DECLARATION_VERSION &&
          clean(record?.email).toLowerCase() === email,
        acknowledgedAt: record?.acknowledgedAt || null,
        email,
        accessRole: access.accessRole,
        permissions: {
          viewBatches: true,
          viewTransferRows: true,
          finalAuthorise: isExecutiveDirector,
          finalDisbursement: isExecutiveDirector,
          prepareBatches: access.accessRole === "FINANCE",
          checkBatches: isDirectorInternalOversight,
          initiateTransfers: isExecutiveDirector,
          importReconciliation: access.accessRole === "FINANCE",
          oversightReview: isDirectorInternalOversight
        }
      };
    },
    async acknowledgePaymentAccessDeclaration({ actor, version, accepted }) {
      await requirePaymentAccess(actor);
      if (accepted !== true) throw fail("Acknowledge the payment operations declaration before proceeding.", 422, "KCB_PAYMENT_DECLARATION_ACKNOWLEDGEMENT_REQUIRED");
      if (String(version || "") !== KCB_PAYMENT_ACCESS_DECLARATION_VERSION) throw fail("The payment operations declaration changed. Reload the current declaration and review it again.", 409, "KCB_PAYMENT_DECLARATION_VERSION_MISMATCH");
      const id = await declarationRecordId(actor.uid);
      const existing = await get(COLLECTIONS.audit, id);
      const email = clean(actor.email).toLowerCase();
      if (existing?.status === "ACKNOWLEDGED" && existing?.declarationVersion === KCB_PAYMENT_ACCESS_DECLARATION_VERSION && clean(existing?.email).toLowerCase() === email) {
        return { ok: true, acknowledged: true, idempotent: true, version: KCB_PAYMENT_ACCESS_DECLARATION_VERSION, acknowledgedAt: existing.acknowledgedAt };
      }
      if (typeof env.resolvePaymentStaffEmail !== "function" || typeof env.sendPaymentNotice !== "function") {
        throw fail("The verified institutional email delivery service is unavailable. Payment access remains blocked.", 503, "KCB_PAYMENT_DECLARATION_EMAIL_UNAVAILABLE");
      }
      const identity = await env.resolvePaymentStaffEmail(String(actor.uid));
      const verifiedEmail = clean(identity?.email).toLowerCase();
      if (identity?.emailVerified !== true || identity?.disabled === true || !verifiedEmail || verifiedEmail !== email) {
        throw fail("A current verified email address matching this authenticated IRPA account is required for the declaration copy.", 403, "KCB_PAYMENT_DECLARATION_EMAIL_UNVERIFIED");
      }
      const declarationHash = await sha256Hex(new TextEncoder().encode(KCB_PAYMENT_ACCESS_DECLARATION_TEXT));
      const text = [
        "IRPA Digital Board Governance System",
        "Payment Operations Access Declaration — " + KCB_PAYMENT_ACCESS_DECLARATION_VERSION,
        "",
        "Dear IRPA officer,",
        "This is a copy of the payment operations declaration you are acknowledging at the authenticated, two-factor-protected access gate.",
        "",
        KCB_PAYMENT_ACCESS_DECLARATION_TEXT,
        "",
        "Acknowledging this email copy is not an approval of a payment, transfer batch or bank instruction. The Gateway records your acknowledgement only after this email is accepted and the acknowledgement audit record is successfully saved. If the gate does not confirm acknowledgement, payment access remains blocked.",
        "",
        "Authenticated officer: " + String(actor.uid),
        "Declaration version: " + KCB_PAYMENT_ACCESS_DECLARATION_VERSION,
        "Declaration text SHA-256: " + declarationHash,
        "",
        "IRPA Finance"
      ].join("\n");
      let delivery;
      try {
        delivery = await env.sendPaymentNotice({
          email, subject: "IRPA Payment Operations — your access declaration copy", text
        });
      } catch (error) {
        await appendAudit("KCB-PAYMENT-ACCESS-DECLARATION", "KCB_PAYMENT_ACCESS_DECLARATION_EMAIL_FAILED", actor, {
          declarationVersion: KCB_PAYMENT_ACCESS_DECLARATION_VERSION,
          recipientUid: String(actor.uid), reasonCode: String(error?.code || "DECLARATION_EMAIL_FAILED").slice(0, 80)
        }).catch(() => {});
        throw fail("The declaration email could not be accepted. Payment access remains blocked; retry the declaration after resolving email delivery.", 503, "KCB_PAYMENT_DECLARATION_EMAIL_FAILED");
      }
      if (delivery?.accepted !== true) {
        await appendAudit("KCB-PAYMENT-ACCESS-DECLARATION", "KCB_PAYMENT_ACCESS_DECLARATION_EMAIL_FAILED", actor, {
          declarationVersion: KCB_PAYMENT_ACCESS_DECLARATION_VERSION,
          recipientUid: String(actor.uid), reasonCode: "PAYMENT_EMAIL_NOT_ACCEPTED"
        }).catch(() => {});
        throw fail("The declaration email was not accepted for delivery. Payment access remains blocked.", 503, "KCB_PAYMENT_DECLARATION_EMAIL_FAILED");
      }
      const acknowledgedAt = clock().toISOString();
      const record = {
        id, recordId: "KCB-PAYMENT-ACCESS-DECLARATION", event: "KCB_PAYMENT_ACCESS_DECLARATION_ACKNOWLEDGED",
        actorUid: String(actor.uid), at: acknowledgedAt, status: "ACKNOWLEDGED",
        declarationVersion: KCB_PAYMENT_ACCESS_DECLARATION_VERSION, declarationTextHash: declarationHash,
        email, emailMessageId: clean(delivery.messageId || "").slice(0, 160), emailSubmittedAt: acknowledgedAt,
        acknowledgedAt
      };
      try {
        if (existing) await save(COLLECTIONS.audit, id, record);
        else await firestore.create(COLLECTIONS.audit, id, record);
      } catch (error) {
        const raced = await get(COLLECTIONS.audit, id);
        if (raced?.status !== "ACKNOWLEDGED" || raced?.declarationVersion !== KCB_PAYMENT_ACCESS_DECLARATION_VERSION || clean(raced?.email).toLowerCase() !== email) {
          throw fail("The declaration email was accepted but the acknowledgement could not be recorded. Payment access remains blocked until the audit record is saved.", 503, "KCB_PAYMENT_DECLARATION_AUDIT_FAILED");
        }
      }
      return { ok: true, acknowledged: true, idempotent: false, version: KCB_PAYMENT_ACCESS_DECLARATION_VERSION, acknowledgedAt };
    },
    async dispatchOutstandingReminders({ actor }) {
      await requireFinance(actor);
      return dispatchOutstandingRemindersCore(actor);
    },
    async dispatchScheduledOutstandingReminders() {
      return dispatchOutstandingRemindersCore({ uid: "GATEWAY_SCHEDULER" });
    },

    async eligibleSheets({ actor }) {
      await requireFinance(actor);
      const sheets = await firestore.list(COLLECTIONS.sheets, undefined, undefined, 5000);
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
      await notifyBatchParticipants(batch, { eventKey: "BATCH_PREPARED" });
      return { ok: true, batch: summaryBatch(batch), transfers: attached.map(summaryTransfer) };
    },
    async listBatches({ actor }) {
      await requirePaymentAccess(actor);
      const batches = await firestore.list(COLLECTIONS.batches, "bank", "KCB Bank Tanzania", 100);
      const output = [];
      for (const batch of batches.slice(-100).reverse()) {
        const updated = await batchStatus({ ...batch });
        output.push(summaryBatch(updated));
      }
      return output;
    },
    async listTransfers({ actor, batchId }) {
      await requirePaymentAccess(actor);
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
      await notifyBatchParticipants(batch, { eventKey: "AWAITING_SECOND_APPROVAL" });
      return { ok: true, batch: summaryBatch(batch) };
    },
    async approveBatch({ actor, batchId, decision, reason = "" }) {
      await requireFinance(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "AWAITING_SECOND_APPROVAL" || String(batch.createdByUid) === String(actor.uid)) {
        throw fail("A different Finance user must independently check this batch. The preparer cannot check their own batch.", 403, "KCB_TRANSFER_SELF_APPROVAL_FORBIDDEN");
      }
      if (typeof env.resolvePaymentSeniorFinanceVerifier !== "function") {
        throw fail("The current senior Finance verifier cannot be established from the Employee Register. Finance verification is blocked.", 503, "KCB_SENIOR_FINANCE_VERIFIER_UNAVAILABLE");
      }
      if (await env.resolvePaymentSeniorFinanceVerifier(actor, String(batch.createdByUid || "")) !== true) {
        throw fail("Only the most senior eligible active Finance officer other than the preparer may verify this payment batch.", 403, "KCB_SENIOR_FINANCE_VERIFIER_REQUIRED");
      }
      if (decision !== "APPROVE" && decision !== "REJECT") throw fail("Select APPROVE or REJECT.", 422, "KCB_BATCH_DECISION_INVALID");
      if (decision === "REJECT") {
        batch.status = "REJECTED"; batch.rejectedByUid = String(actor.uid); batch.rejectedAt = clock().toISOString();
      } else {
        batch.approvalSnapshotHash = await approvedBatchSnapshotHash(batch);
        batch.status = "AWAITING_DIO_CHECK";
        batch.checkedByUid = String(actor.uid); batch.checkedAt = clock().toISOString();
        // Retain the legacy field as a compatibility alias; it represents the independent checker, not final authorisation.
        batch.approvedByUid = String(actor.uid); batch.approvedAt = batch.checkedAt;
        for (const transferId of batch.transferIds || []) {
          const transfer = await get(COLLECTIONS.transfers, transferId);
          if (!transfer || transfer.status !== "PREPARED") throw fail("A transfer row changed while the independent check was being recorded.", 409, "KCB_CHECKED_BATCH_ROWS_CHANGED");
          transfer.checkedByUid = String(actor.uid); transfer.checkedAt = batch.checkedAt;
          await save(COLLECTIONS.transfers, transferId, transfer);
        }
      }
      batch.approvalReason = clean(reason).slice(0, 500);
      await save(COLLECTIONS.batches, batchId, batch);
      await appendAudit(batchId, decision === "APPROVE" ? "KCB_TRANSFER_BATCH_APPROVED" : "KCB_TRANSFER_BATCH_REJECTED", actor, { makerUid: batch.createdByUid, reason: batch.approvalReason });
      await notifyBatchParticipants(batch, { eventKey: "CHECK_" + decision });
      return { ok: true, batch: summaryBatch(batch) };
    },
    async oversightCheckBatch({ actor, batchId, decision, reason = "" }) {
      const authority = await directorInternalOversightHolder(actor);
      if (!authority) throw fail("Only the current Director Internal Oversight office-holder may perform the DIO payment check.", 403, "KCB_DIO_AUTHORITY_REQUIRED");
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "AWAITING_DIO_CHECK") throw fail("The batch must first pass independent Finance verification before DIO checking.", 409, "KCB_DIO_CHECK_STATE");
      if ([batch.createdByUid, batch.checkedByUid || batch.approvedByUid].map(String).includes(String(actor.uid))) throw fail("The DIO checker must be separate from the Finance preparer and verifier.", 403, "KCB_DIO_CHECK_NOT_INDEPENDENT");
      if (decision !== "APPROVE" && decision !== "REJECT") throw fail("Select APPROVE or REJECT.", 422, "KCB_BATCH_DECISION_INVALID");
      batch.dioCheckedByUid = String(actor.uid);
      batch.dioCheckedAt = clock().toISOString();
      batch.dioCheckReason = clean(reason).slice(0, 500);
      if (decision === "REJECT") {
        batch.status = "REJECTED";
        batch.rejectedByUid = String(actor.uid);
        batch.rejectedAt = batch.dioCheckedAt;
      } else {
        batch.status = "AWAITING_FINAL_AUTHORIZATION";
        batch.approvalSnapshotHash = await approvedBatchSnapshotHash(batch);
      }
      for (const transferId of batch.transferIds || []) {
        const transfer = await get(COLLECTIONS.transfers, transferId);
        if (!transfer || transfer.status !== "PREPARED") throw fail("A transfer row changed during DIO checking.", 409, "KCB_DIO_CHECK_ROWS_CHANGED");
        transfer.dioCheckedByUid = String(actor.uid);
        transfer.dioCheckedAt = batch.dioCheckedAt;
        await save(COLLECTIONS.transfers, transferId, transfer);
      }
      await save(COLLECTIONS.batches, batchId, batch);
      await appendAudit(batchId, decision === "APPROVE" ? "KCB_TRANSFER_BATCH_DIO_CHECKED" : "KCB_TRANSFER_BATCH_DIO_REJECTED", actor, {
        preparedByUid: batch.createdByUid, financeVerifiedByUid: batch.checkedByUid || batch.approvedByUid,
        dioCheckedByUid: batch.dioCheckedByUid, reason: batch.dioCheckReason
      });
      await notifyBatchParticipants(batch, { eventKey: "DIO_CHECK_" + decision });
      return { ok: true, batch: summaryBatch(batch) };
    },
    async initiateBatch({ actor }) {
      await requireFinance(actor);
      throw fail("Transfer dispatch is reserved to the Executive Director's final authorisation. Finance must not initiate a separate bank transaction.", 403, "KCB_ED_RESERVED_FINAL_DISPATCH");
    },
    async authoriseBatch({ actor, batchId, confirmationPhrase }) {
      const executiveDirector = await requireExecutiveDirectorHolder(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "AWAITING_FINAL_AUTHORIZATION" && batch.status !== "AUTHORISED_FOR_BANK_INITIATION") throw fail("The batch must complete Finance preparation, senior Finance verification and DIO checking before ED authorisation and dispatch.", 409, "KCB_FINAL_AUTHORIZATION_REQUIRED");
      const priorActors = [batch.createdByUid, batch.checkedByUid || batch.approvedByUid, batch.dioCheckedByUid].map(String);
      if (!batch.dioCheckedByUid || priorActors.includes(String(actor.uid))) throw fail("The ED must be a distinct person, separate from the Finance preparer, senior Finance verifier and DIO checker.", 403, "KCB_ED_VOTE_HOLDER_NOT_INDEPENDENT");
      if (executiveDirector.authorityDelegationVerified === true || String(executiveDirector.authorityCapacity || "").toLowerCase() !== "holder") throw fail("An ED delegate or alternate cannot cast the reserved Executive Director payment vote.", 403, "KCB_ED_DELEGATE_CANNOT_CAST_FINAL_VOTE");
      const requiredPhrase = "SEND " + String(batch.reference) + " " + String(batch.totalAmount) + " " + String(batch.currency);
      if (clean(confirmationPhrase) !== requiredPhrase) throw fail("Final authorisation confirmation is required. Review the payees and enter the exact batch reference, total and currency confirmation phrase.", 409, "KCB_TRANSFER_CONFIRMATION_REQUIRED");
      if (!batch.approvalSnapshotHash || await approvedBatchSnapshotHash(batch) !== batch.approvalSnapshotHash) throw fail("The approved transfer instructions changed after independent review. The batch is locked; reject and prepare a new batch.", 409, "KCB_APPROVED_BATCH_CHANGED");
      const authorisedTransfers = [];
      for (const transferId of batch.transferIds || []) {
        const transfer = await get(COLLECTIONS.transfers, transferId);
        if (!transfer || transfer.status !== "PREPARED") throw fail("Every approved transfer row must still be PREPARED. No bank request was sent.", 409, "KCB_APPROVED_BATCH_ROWS_CHANGED");
        const { sheet, row, signedHash, archiveHash } = await currentSheetRow(transfer.paymentSheetId, transfer.signerId);
        if (signedHash !== transfer.sourceSignedHash || archiveHash !== transfer.sourceArchiveHash || Number(row.particularsVersion || 0) !== Number(transfer.particularsVersion || 0) || Number(row.amount) !== Number(transfer.amount) || String(row.currency || sheet.currency || "TZS").toUpperCase() !== transfer.currency) throw fail("A source payment row changed after the batch was checked. No bank request was sent; reject and rebuild the batch.", 409, "KCB_SOURCE_CHANGED_AFTER_APPROVAL");
        authorisedTransfers.push(transfer);
      }
      for (const transfer of authorisedTransfers) {
        transfer.authorisedByUid = String(actor.uid);
        transfer.initiatedByUid = String(actor.uid);
        transfer.edFinalVote = true;
        transfer.edAuthorisedAt = clock().toISOString();
        await save(COLLECTIONS.transfers, transfer.id, transfer);
      }
      batch.authorisedByUid = String(actor.uid);
      batch.authorisedAt = batch.authorisedAt || clock().toISOString();
      batch.initiatedByUid = String(actor.uid);
      batch.initiatedAt = batch.initiatedAt || batch.authorisedAt;
      batch.authoriserRole = "Executive Director";
      batch.authoriserCapacity = "HOLDER";
      batch.authoritySourceCollection = executiveDirector.authoritySourceCollection || null;
      batch.authoritySourceRecordId = executiveDirector.authoritySourceRecordId;
      batch.authorityVerificationMethod = executiveDirector.verificationMethod || "Gateway current Executive Director office-holder verification";
      batch.edFinalVote = true;
      batch.status = "AUTHORISED_FOR_BANK_INITIATION";
      await save(COLLECTIONS.batches, batchId, batch);
      await appendAudit(batchId, "KCB_TRANSFER_BATCH_ED_FINAL_AUTHORISATION_RECORDED", actor, {
        preparedByUid: batch.createdByUid, checkedByUid: batch.checkedByUid || batch.approvedByUid,
        initiatedByUid: batch.initiatedByUid, authorisedByUid: batch.authorisedByUid,
        authoriserRole: batch.authoriserRole, authoriserCapacity: batch.authoriserCapacity,
        authoritySourceCollection: batch.authoritySourceCollection, authoritySourceRecordId: batch.authoritySourceRecordId,
        authorityVerificationMethod: batch.authorityVerificationMethod, transferCount: batch.transferCount,
        totalAmount: batch.totalAmount, currency: batch.currency, bankRequestSent: false
      });
      await notifyBatchParticipants(batch, { eventKey: "ED_FINAL_AUTHORISATION_RECORDED_DISPATCHING" });
      return await this.submitBatch({ actor, batchId });
    },
    async submitBatch({ actor, batchId }) {
      const executiveDirector = await requireExecutiveDirectorHolder(actor);
      const batch = await get(COLLECTIONS.batches, batchId);
      if (!batch) throw fail("KCB transfer batch was not found.", 404, "KCB_BATCH_NOT_FOUND");
      if (batch.status !== "AUTHORISED_FOR_BANK_INITIATION" || !batch.edFinalVote || !batch.authorisedByUid) throw fail("Only the current ED office-holder can dispatch an ED-authorised batch to KCB.", 409, "KCB_ED_AUTHORISATION_REQUIRED");
      if (String(actor.uid) !== String(batch.authorisedByUid) || executiveDirector.authorityCapacity === "delegate") throw fail("The authenticated ED office-holder who gave final authorisation must be the dispatching authority.", 403, "KCB_ED_DISPATCHER_MISMATCH");
      const priorActors = [batch.createdByUid, batch.checkedByUid || batch.approvedByUid, batch.dioCheckedByUid].map(String);
      if (priorActors.includes(String(actor.uid))) throw fail("The ED disburser must be distinct from the Finance preparer, senior Finance verifier and DIO checker.", 403, "KCB_ED_DISPATCH_NOT_INDEPENDENT");
      if (!batch.approvalSnapshotHash || await approvedBatchSnapshotHash(batch) !== batch.approvalSnapshotHash) throw fail("The authorised transfer instructions changed. No bank request was sent; the batch is locked for review.", 409, "KCB_APPROVED_BATCH_CHANGED");
      if (!config.contractReady) throw fail("KCB has not yet supplied the subscribed Tanzania Funds Transfer API contract. No bank request was sent.", 503, "KCB_BUNI_TRANSFER_CONTRACT_REQUIRED");
      if (!publicConnectionStatus(config).oauthReady) throw fail("KCB BUNI OAuth credentials and endpoints are not ready. No bank request was sent.", 503, "KCB_BUNI_OAUTH_NOT_CONFIGURED");
      if (!config.productionAllowed) throw fail("KCB production activation has not been explicitly approved.", 403, "KCB_PRODUCTION_NOT_APPROVED");
      if (batch.recordOrigin === "ACTUAL" && (config.environment !== "PRODUCTION" || typeof env.paymentSheetActualDataGate !== "function" || await env.paymentSheetActualDataGate() !== true)) throw fail("Actual payment batches require the verified ACTUAL data gate and the KCB production environment.", 403, "KCB_ACTUAL_TRANSFER_GATE_CLOSED");
      if (batch.recordOrigin === "TRIAL" && config.environment === "PRODUCTION") throw fail("TRIAL data cannot be submitted to the KCB production environment.", 403, "KCB_TRIAL_TO_PRODUCTION_FORBIDDEN");
      for (const transferId of batch.transferIds || []) {
        const transfer = await get(COLLECTIONS.transfers, transferId);
        if (!transfer || transfer.status !== "PREPARED") throw fail("Every authorised transfer row must still be PREPARED. No bank request was sent.", 409, "KCB_APPROVED_BATCH_ROWS_CHANGED");
        const { sheet, row, signedHash, archiveHash } = await currentSheetRow(transfer.paymentSheetId, transfer.signerId);
        if (signedHash !== transfer.sourceSignedHash || archiveHash !== transfer.sourceArchiveHash || Number(row.particularsVersion || 0) !== Number(transfer.particularsVersion || 0) || Number(row.amount) !== Number(transfer.amount) || String(row.currency || sheet.currency || "TZS").toUpperCase() !== transfer.currency) throw fail("A source payment row changed after ED authorisation. No bank request was sent; reject and rebuild the batch.", 409, "KCB_SOURCE_CHANGED_AFTER_APPROVAL");
      }
      batch.bankInitiatedByUid = String(actor.uid);
      batch.bankInitiatedAt = clock().toISOString();
      batch.status = "BANK_SUBMISSION_IN_PROGRESS";
      await save(COLLECTIONS.batches, batchId, batch);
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
        transfer.status = "SUBMITTING";
        transfer.preparedByUid = String(batch.createdByUid);
        transfer.checkedByUid = String(batch.checkedByUid || batch.approvedByUid);
        transfer.initiatedByUid = String(batch.initiatedByUid);
        transfer.authorisedByUid = String(batch.authorisedByUid);
        transfer.authoriserRole = "Executive Director";
        transfer.authoriserCapacity = "HOLDER";
        transfer.authoritySourceCollection = batch.authoritySourceCollection || null;
        transfer.authoritySourceRecordId = batch.authoritySourceRecordId || null;
        transfer.edFinalVote = true;
        transfer.bankInitiatedByUid = String(actor.uid);
        transfer.submittedByUid = String(actor.uid); transfer.submittingAt = clock().toISOString();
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
      await notifyBatchParticipants(refreshed, { eventKey: "BANK_SUBMISSION_" + refreshed.status });
      return { ok: true, batch: summaryBatch(refreshed), transfers: results };
    },
    async refreshTransferStatus({ actor, transferId }) {
      await requirePaymentAccess(actor);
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
      const previousTransferStatus = String(transfer.status || "UNKNOWN");
      transfer.status = mapped;
      transfer.providerStatus = String(statusValue || "UNKNOWN").slice(0, 80);
      transfer.statusCheckedAt = clock().toISOString();
      const reference = pathValue(response, config.contract.response.bankReferencePath || config.contract.response.transferReferencePath);
      if (reference != null) transfer.bankReference = String(reference).slice(0, 160);
      if (mapped === "PAID") transfer.completedAt = clock().toISOString();
      await save(COLLECTIONS.transfers, transferId, transfer);
      await appendAudit(transfer.batchId, "KCB_TRANSFER_STATUS_REFRESHED", actor, { transferId, status: mapped, bankReference: transfer.bankReference || null });
      const batch = await get(COLLECTIONS.batches, transfer.batchId);
      if (batch) {
        const updatedBatch = await batchStatus(batch);
        await save(COLLECTIONS.batches, batch.id, updatedBatch);
        if (previousTransferStatus !== mapped) await notifyBatchParticipants(updatedBatch, { eventKey: "TRANSFER_STATUS_" + mapped + "_" + transfer.id, detail: "Transfer row status changed to " + mapped + "." });
      }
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
      const touchedBatchIds = [...new Set(plannedMatches.map(item => String(item.transfer.batchId || "")).filter(Boolean))];
      const summary = {
        statementReference: clean(statementReference).slice(0, 120),
        rows: rows.length, matched: results.filter(item => item.status === "RECONCILED").length,
        exceptions: results.filter(item => item.status === "EXCEPTION").length,
        importedByUid: String(actor.uid), importedAt: clock().toISOString()
      };
      await firestore.create(COLLECTIONS.reconciliations, statementId, { id: statementId, bank: "KCB Bank Tanzania", recordOrigin: matchedOrigins.values().next().value || "UNMATCHED", summary, results, importedAt: summary.importedAt });
      await appendAudit(statementId, "KCB_BANK_STATEMENT_IMPORTED", actor, summary);
      for (const batchId of touchedBatchIds) {
        const currentBatch = await get(COLLECTIONS.batches, batchId);
        if (!currentBatch) continue;
        const updatedBatch = await batchStatus(currentBatch);
        await save(COLLECTIONS.batches, batchId, updatedBatch);
        await notifyBatchParticipants(updatedBatch, { eventKey: "STATEMENT_RECONCILIATION_" + updatedBatch.status });
      }
      return { ok: true, idempotent: false, reconciliation: summary, results };
    },
    async listReconciliations({ actor }) {
      await requirePaymentAccess(actor);
      const rows = await firestore.list(COLLECTIONS.reconciliations, "bank", "KCB Bank Tanzania", 100);
      return rows.slice(-100).reverse().map(item => ({ id: item.id, ...(item.summary || {}) }));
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

export async function runKcbPaymentReminderSchedule(ctx) {
  const service = createKcbBankTransferService({
    firestore: ctx.firestore,
    storage: ctx.storage,
    audit: ctx.audit,
    env: {
      ...ctx.kcbBuni,
      resolvePaymentFinanceAuthority: ctx.resolvePaymentFinanceAuthority,
      paymentSheetActualDataGate: ctx.paymentSheetActualDataGate,
      IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY: ctx.paymentSheetEncryptionKey,
      resolvePaymentStaffEmail: ctx.resolvePaymentStaffEmail,
      sendPaymentNotice: ctx.mailer?.sendPaymentNotice
    },
    fetchImpl: ctx.fetch || globalThis.fetch,
    now: ctx.clock || (() => new Date())
  });
  return withKcbBankLock(ctx, "outstanding-reminders", () => service.dispatchScheduledOutstandingReminders());
}

export async function handleKcbBankTransferRoute(request, ctx) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  const headers = ctx.corsHeaders?.(request) || {};
  const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store, private", "pragma": "no-cache", ...headers } });
  const failResponse = error => json({ ok: false, error: String(error?.message || "KCB Bank Transfer request failed."), code: String(error?.code || "KCB_TRANSFER_FAILURE") }, Number(error?.status) || 500);
  const requireUser = async () => {
    const user = await ctx.authenticate(request);
    if (!user?.uid || !user?.email || user.emailVerified !== true) throw fail("A signed-in, verified IRPA account is required.", 401, "AUTH_REQUIRED");
    if (!String(user.firebaseClaims?.signInSecondFactor || "").trim()) throw fail("Every KCB bank-operation user must complete Firebase two-factor sign-in. Sign out and sign in again using an enrolled second factor.", 403, "KCB_BANK_OPERATIONS_2FA_REQUIRED");
    if (typeof ctx.verifyFreshEmail !== "function") throw fail("Fresh email verification is unavailable.", 503, "FRESH_EMAIL_VERIFICATION_UNAVAILABLE");
    return ctx.verifyFreshEmail(user);
  };
  const service = createKcbBankTransferService({
    firestore: ctx.firestore, storage: ctx.storage, audit: ctx.audit,
    env: { ...ctx.kcbBuni, resolvePaymentFinanceAuthority: ctx.resolvePaymentFinanceAuthority,
      resolvePaymentExecutiveDirectorAuthority: ctx.resolvePaymentExecutiveDirectorAuthority,
      resolvePaymentDioAuthority: ctx.resolvePaymentDioAuthority,
      paymentSheetActualDataGate: ctx.paymentSheetActualDataGate,
      IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY: ctx.paymentSheetEncryptionKey,
      resolvePaymentStaffEmail: ctx.resolvePaymentStaffEmail, sendPaymentNotice: ctx.mailer?.sendPaymentNotice },
    fetchImpl: ctx.fetch || globalThis.fetch, now: ctx.clock || (() => new Date())
  });
  const requirePaymentUser = async () => {
    const actor = await requireUser();
    const declaration = await service.getPaymentAccessDeclaration({ actor });
    if (!declaration.acknowledged) throw fail("Acknowledge the current payment operations declaration and receive its copy at your verified IRPA email before using payment operations.", 428, "KCB_PAYMENT_DECLARATION_REQUIRED");
    return actor;
  };
  try {
    if (method === "GET" && path === "/api/kcb-bank-transfer/access-declaration") {
      const actor = await requireUser();
      return json(await service.getPaymentAccessDeclaration({ actor }));
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/access-declaration") {
      const actor = await requireUser();
      const body = await request.json().catch(() => ({}));
      return json(await withKcbBankLock(ctx, "access-declaration:" + actor.uid, () => service.acknowledgePaymentAccessDeclaration({
        actor, version: body.version, accepted: body.accepted
      })));
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/reminders/dispatch") {
      const actor = await requirePaymentUser();
      return json(await withKcbBankLock(ctx, "outstanding-reminders", () => service.dispatchOutstandingReminders({ actor })));
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/connection/status") {
      await requirePaymentUser();
      const result = service.connectionStatus();
      return json({ ok: true, ...result });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/connection/test") {
      const actor = await requirePaymentUser();
      return json(await service.testConnection({ actor }));
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/eligible-payment-sheets") {
      const actor = await requireUser();
      const declaration = await service.getPaymentAccessDeclaration({ actor });
      if (declaration.accessRole === "EXECUTIVE_DIRECTOR") throw fail("The Executive Director is reserved for final internal payment authorisation and cannot prepare or verify a bank transfer.", 403, "KCB_EXECUTIVE_DIRECTOR_RESERVED_VOTE_HOLDER");
      if (declaration.accessRole === "DIRECTOR_INTERNAL_OVERSIGHT") throw fail("The Director Internal Oversight is reserved for the independent DIO payment check and cannot perform Finance preparation or verification.", 403, "KCB_DIO_RESERVED_OVERSIGHT_ROLE");
      if (!declaration.acknowledged) throw fail("Acknowledge the current payment operations declaration and receive its copy at your verified IRPA email before using payment operations.", 428, "KCB_PAYMENT_DECLARATION_REQUIRED");
      return json({ ok: true, sheets: await service.eligibleSheets({ actor }) });
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/batches") {
      const actor = await requirePaymentUser();
      return json({ ok: true, batches: await service.listBatches({ actor }) });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/batches") {
      const actor = await requirePaymentUser();
      const body = await request.json().catch(() => ({}));
      return json(await withKcbBankLock(ctx, "sheet:" + String(body.paymentSheetId || ""), () => service.prepareBatch({ actor, paymentSheetId: body.paymentSheetId })), 201);
    }
    const batchAction = path.match(/^\/api\/kcb-bank-transfer\/batches\/([A-Za-z0-9_-]{8,100})\/(submit-for-approval|approve|oversight-check|initiate|authorise|submit|transfers)$/);
    if (batchAction) {
      const actor = await requirePaymentUser(), batchId = batchAction[1], action = batchAction[2];
      if (method === "GET" && action === "transfers") return json({ ok: true, transfers: await service.listTransfers({ actor, batchId }) });
      if (method !== "POST") throw fail("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
      if (action === "submit-for-approval") return json(await withKcbBankLock(ctx, batchId, () => service.submitForApproval({ actor, batchId })));
      const body = await request.json().catch(() => ({}));
      if (action === "approve") return json(await withKcbBankLock(ctx, batchId, () => service.approveBatch({ actor, batchId, decision: body.decision, reason: body.reason })));
      if (action === "oversight-check") return json(await withKcbBankLock(ctx, batchId, () => service.oversightCheckBatch({ actor, batchId, decision: body.decision, reason: body.reason })));
      if (action === "initiate") return json(await withKcbBankLock(ctx, batchId, () => service.initiateBatch({ actor, batchId })));
      if (action === "authorise") return json(await withKcbBankLock(ctx, batchId, () => service.authoriseBatch({ actor, batchId, confirmationPhrase: body.confirmationPhrase })));
      if (action === "submit") return json(await withKcbBankLock(ctx, batchId, () => service.submitBatch({ actor, batchId })));
    }
    const statusMatch = path.match(/^\/api\/kcb-bank-transfer\/transfers\/([A-Za-z0-9_-]{8,100})\/status$/);
    if (method === "POST" && statusMatch) {
      const actor = await requirePaymentUser();
      return json({ ok: true, transfer: await withKcbBankLock(ctx, statusMatch[1], () => service.refreshTransferStatus({ actor, transferId: statusMatch[1] })) });
    }
    if (method === "POST" && path === "/api/kcb-bank-transfer/reconciliation/import-csv") {
      const actor = await requirePaymentUser();
      const body = await request.json().catch(() => ({}));
      if (typeof body.csvText !== "string" || body.csvText.length > 2_000_000) throw fail("Supply a CSV statement up to 2 MB.", 413, "KCB_STATEMENT_TOO_LARGE");
      const lockKey = "statement:" + await sha256Hex(new TextEncoder().encode(String(body.statementReference || "") + "|" + body.csvText));
      return json(await withKcbBankLock(ctx, lockKey, () => service.importStatementCsv({ actor, csvText: body.csvText, statementReference: body.statementReference || "" })), 201);
    }
    if (method === "GET" && path === "/api/kcb-bank-transfer/reconciliations") {
      const actor = await requirePaymentUser();
      return json({ ok: true, reconciliations: await service.listReconciliations({ actor }) });
    }
    return json({ ok: false, error: "KCB Bank Transfer route not found.", code: "NOT_FOUND" }, 404);
  } catch (error) { return failResponse(error); }
}
