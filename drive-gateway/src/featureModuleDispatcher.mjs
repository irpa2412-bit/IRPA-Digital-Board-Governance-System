import { handleWordSigningRoute } from "./word-signing/router.mjs";
import { handleElectronicStampRoute } from "./electronic-stamp/router.mjs";
import { handlePaymentSheetRoute } from "./paymentSheetRouter.mjs";
import { handleKcbBankTransferRoute } from "./kcbBankTransfer.mjs";
import { handleProcurementRoute } from "./procurementRouter.mjs";

const MODULES = [
  {
    name: "word-signing",
    prefix: "/api/word-signing",
    flag: "WORD_SIGNING_MODULE_ENABLED",
    collections: ["wordSigning_envelopes", "wordSigning_versions", "wordSigning_audit"],
    readStoragePaths: ["word-signing/versions/"],
    writeStoragePaths: ["word-signing/versions/"],
    handle: handleWordSigningRoute
  },
  {
    name: "payment-sheet",
    prefix: "/api/payment-sheets",
    flag: "PAYMENT_SHEET_MODULE_ENABLED",
    collections: ["paymentSheets", "paymentSheets_audit"],
    getOnlyCollections: ["signatureProfiles"],
    readStoragePaths: ["payment-sheets/"],
    writeStoragePaths: ["payment-sheets/"],
    handle: handlePaymentSheetRoute
  },
  {
    name: "kcb-bank-transfer",
    prefix: "/api/kcb-bank-transfer",
    flag: "KCB_BANK_TRANSFER_MODULE_ENABLED",
    collections: ["paymentSheets", "financeBankTransfers", "financeBankTransferBatches", "financeReconciliations", "financeBankTransferAudit"],
    readStoragePaths: ["payment-sheets/"],
    writeStoragePaths: [],
    handle: handleKcbBankTransferRoute
  },
  {
    name: "procurement",
    prefix: "/api/procurement",
    flag: "PROCUREMENT_MODULE_ENABLED",
    collections: [
      "employees","members","staffFormWorkflowRequests","financeBudgets","procurementVendors","procurementRequests","procurementQuotations","procurementQuotationHashes",
      "procurementVendorScores","procurementVendorBlacklist","procurementVendorProbation",
      "workflowActions","systemSettings","financeTransactions","financePaymentTrace","procurementAudit"
    ],
    readStoragePaths: [],
    writeStoragePaths: [],
    handle: handleProcurementRoute
  },
  {
    name: "electronic-stamp",
    prefix: "/api/electronic-stamp",
    flag: "ELECTRONIC_STAMP_MODULE_ENABLED",
    collections: ["stampVersions_envelopes", "stampVersions_versions", "stampVersions_audit"],
    readStoragePaths: ["electronic-stamp/versions/"],
    writeStoragePaths: ["electronic-stamp/versions/"],
    handle: handleElectronicStampRoute
  }
];

function assertCollection(module, collection, operation) {
  const name = String(collection || "");
  const fullyDeclared = module.collections.includes(name);
  const getOnlyDeclared = (module.getOnlyCollections || []).includes(name);
  if (!fullyDeclared && !getOnlyDeclared) {
    const error = new Error("Feature module Firestore collection is not declared: " + name);
    error.code = "FEATURE_MODULE_COLLECTION_FORBIDDEN";
    error.status = 403;
    throw error;
  }
  if (getOnlyDeclared && operation !== "get") {
    const error = new Error("Feature module Firestore operation is not declared: " + String(operation || "unknown") + " " + name);
    error.code = "FEATURE_MODULE_COLLECTION_OPERATION_FORBIDDEN";
    error.status = 403;
    throw error;
  }
  return name;
}

// Shared by the dispatcher wrapper and the Gateway's underlying Firestore guard,
// so both enforcement layers apply the same per-module collection contract.
export function assertFeatureModuleCollectionAccess(moduleName, collection, operation) {
  const module = MODULES.find(item => item.name === moduleName);
  if (!module) throw new Error("Unknown feature module context.");
  return assertCollection(module, collection, operation);
}

export function createRestrictedFeatureModuleContext(moduleName, base) {
  const module = MODULES.find(item => item.name === moduleName);
  if (!module) throw new Error("Unknown feature module context.");
  const firestore = Object.freeze({
    get: async (collection, id) => base.firestore.get(assertCollection(module, collection, "get"), id),
    list: async (collection, ...args) => base.firestore.list(assertCollection(module, collection, "list"), ...args),
    create: async (collection, id, fields) => base.firestore.create(assertCollection(module, collection, "create"), id, fields),
    update: async (collection, id, fields, mask) => base.firestore.update(assertCollection(module, collection, "update"), id, fields, mask),
    ...(module.name === "procurement" && typeof base.firestore.nextNumber === "function"
      ? { nextNumber: (...args) => base.firestore.nextNumber(...args) }
      : {}),
    ...(module.name === "payment-sheet" ? { delete: async (collection, id) => {
      const name=assertCollection(module,collection,"delete");
      if(name!=="paymentSheets"||typeof base.firestore.delete!=="function"){
        const error=new Error("Payment-sheet cleanup may delete only paymentSheets records.");
        error.code="FEATURE_MODULE_DELETE_FORBIDDEN";error.status=403;throw error;
      }
      return base.firestore.delete(name,id);
    }} : {})
  });
  const storage = Object.freeze({
    async get(path, id) {
      const value = String(path || "");
      if (!module.readStoragePaths.some(prefix => value.startsWith(prefix))) {
        const error = new Error("Feature module storage path is not declared.");
        error.code = "FEATURE_MODULE_STORAGE_FORBIDDEN";
        error.status = 403;
        throw error;
      }
      return base.storage.get(value, id);
    },
    async put(item) {
      const value = String(item?.path || "");
      if (!module.writeStoragePaths.some(prefix => value.startsWith(prefix))) {
        const error = new Error("Feature module storage path is not declared.");
        error.code = "FEATURE_MODULE_STORAGE_FORBIDDEN";
        error.status = 403;
        throw error;
      }
      return base.storage.put(item);
    },
    ...(module.name === "payment-sheet" ? {
      async delete(path, id) {
        const value = String(path || "");
        if (!module.readStoragePaths.some(prefix => value.startsWith(prefix)) || !String(id || "").trim() || typeof base.storage.delete !== "function") {
          const error = new Error("Feature module storage delete path is not declared.");
          error.code = "FEATURE_MODULE_STORAGE_FORBIDDEN";
          error.status = 403;
          throw error;
        }
        return base.storage.delete(value, id);
      }
    } : {})
  });
  return Object.freeze({
    authenticate: base.authenticate,
    ...(module.name === "payment-sheet" || module.name === "kcb-bank-transfer" ? {verifyFreshEmail: base.verifyFreshEmail} : {}),
    ...(module.name === "payment-sheet" ? {paymentSheetEncryptionKey:base.paymentSheetEncryptionKey,paymentSheetActualDataGate:base.paymentSheetActualDataGate,resolvePaymentFinanceAuthority:base.resolvePaymentFinanceAuthority,resolvePaymentOversightAuthority:base.resolvePaymentOversightAuthority,resolvePaymentSheetRequester:base.resolvePaymentSheetRequester,resolvePaymentSheetAuthoriser:base.resolvePaymentSheetAuthoriser,resolvePaymentSheetAuthoriserEmail:base.resolvePaymentSheetAuthoriserEmail,resolvePaymentSheetAuthoriserUid:base.resolvePaymentSheetAuthoriserUid} : {}),
    ...(module.name === "kcb-bank-transfer" ? {paymentSheetEncryptionKey:base.paymentSheetEncryptionKey,paymentSheetActualDataGate:base.paymentSheetActualDataGate,resolvePaymentFinanceAuthority:base.resolvePaymentFinanceAuthority,resolvePaymentSeniorFinanceVerifier:base.resolvePaymentSeniorFinanceVerifier,resolvePaymentExecutiveDirectorAuthority:base.resolvePaymentExecutiveDirectorAuthority,resolvePaymentDioAuthority:base.resolvePaymentDioAuthority,resolvePaymentStaffEmail:base.resolvePaymentStaffEmail,kcbBuni:base.kcbBuni,fetch:base.fetch} : {}),
    ...(["payment-sheet", "kcb-bank-transfer"].includes(module.name) ? {paymentSheetProcessor:base.paymentSheetProcessor} : {}),
    firestore: Object.freeze({
      ...firestore,
      ...(module.name === "procurement" && typeof base.firestore.nextNumber === "function" ? {nextNumber: (...args) => base.firestore.nextNumber(...args)} : {})
    }),
    storage,
    audit: base.audit,
    mailer: module.name === "payment-sheet" ? Object.freeze({sendInvitation: message => base.mailer?.sendPaymentSheetLink?.({email:message?.email,link:message?.link,kind:"signer"}),sendPaymentSheetLink: base.mailer?.sendPaymentSheetLink}) : module.name === "kcb-bank-transfer" ? Object.freeze({sendPaymentNotice: base.mailer?.sendPaymentNotice}) : Object.freeze(Object.fromEntries(Object.entries(base.mailer || {}).filter(([name]) => name !== "sendPaymentNotice"))),
    appUrl: module.name === "payment-sheet" ? base.appUrl : undefined,
    clock: base.clock,
    id: base.id,
    verifyExecutiveDirector: base.verifyExecutiveDirector,
    ...(module.name === "electronic-stamp" ? {
      signedDocuments: base.signedDocuments,
      stampImages: base.stampImages,
      myDocuments: base.myDocuments
    } : {}),
    verifyStampSessionAuthority: base.verifyStampSessionAuthority,
    corsHeaders: base.corsHeaders
  });
}

export async function dispatchFeatureModule(request, env, pathname = new URL(request.url).pathname, createContext, handlerOverrides = {}, getCorsHeaders = () => ({})) {
  const module = MODULES.find(item => pathname === item.prefix || pathname.startsWith(item.prefix + "/"));
  if (!module) return null;
  if (env[module.flag] !== "true") {
    const message = module.name === "kcb-bank-transfer"
      ? "KCB Bank Transfer module is not enabled in this environment. The Finance handoff is coded but the connection flag remains OFF."
      : "The " + module.name + " feature module is not enabled in this environment.";
    return Response.json({ ok: false, error: message, code: "FEATURE_MODULE_DISABLED" }, {
      status: 404,
      headers: { "cache-control": "no-store", ...getCorsHeaders(request) }
    });
  }
  try {
    if (typeof createContext !== "function") throw new Error("Feature module context factory is unavailable.");
    const baseContext = await createContext(module.name);
    const context = createRestrictedFeatureModuleContext(module.name, baseContext);
    const handler = handlerOverrides[module.name] || module.handle;
    return await handler(request, context);
  } catch (error) {
    return Response.json({
      error: "FEATURE_MODULE_ERROR",
      module: module.name,
      code: String(error?.code || "FEATURE_MODULE_FAILURE").slice(0, 80),
      message: String(error?.message || "Module request failed").slice(0, 240)
    }, { status: Number(error?.status) >= 400 && Number(error?.status) < 600 ? Number(error.status) : 500 });
  }
}

export function featureModuleRoutePrefixes() {
  return MODULES.map(({ prefix }) => prefix);
}

export function featureModuleContracts() {
  return MODULES.map(({ name, prefix, flag, collections, getOnlyCollections, readStoragePaths, writeStoragePaths }) => ({
    name, prefix, flag, collections: [...collections], getOnlyCollections: [...(getOnlyCollections || [])],
    readStoragePaths: [...readStoragePaths], writeStoragePaths: [...writeStoragePaths]
  }));
}
