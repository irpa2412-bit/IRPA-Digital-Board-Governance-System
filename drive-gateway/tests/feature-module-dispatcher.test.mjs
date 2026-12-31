import test from "node:test";
import assert from "node:assert/strict";
import { assertFeatureModuleCollectionAccess, dispatchFeatureModule, createRestrictedFeatureModuleContext, featureModuleRoutePrefixes, featureModuleContracts } from "../src/featureModuleDispatcher.mjs";

const request = (path, origin = "https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev") => new Request("https://gw.test" + path, { headers: { Origin: origin } });
const baseContext = () => ({
  authenticate: async () => ({ uid: "verified-user" }),
  firestore: {
    get: async (collection, id) => ({ collection, id }),
    list: async (collection) => [{ collection }],
    create: async (collection, id, fields) => ({ collection, id, fields }),
    update: async (collection, id, fields) => ({ collection, id, fields }),
    nextNumber: async (scope) => ({ scope, number: 7 })
  },
  storage: {
    get: async (path, id) => ({ path, id }),
    put: async item => ({ id: "stored", path: item.path }),
    delete: async (path, id) => ({ deleted: true, path, id })
  },
  audit: { write: async () => ({ ok: true }) },
  mailer: { sendInvitation: async () => ({ ok: true }), sendPaymentSheetLink: async () => ({ accepted: true }), sendPaymentNotice: async () => ({ accepted: true }) },
  verifyFreshEmail: async user => user,
  paymentSheetEncryptionKey: "payment-test-key",
  resolvePaymentFinanceAuthority: async user => user?.uid === "finance-user",
  resolvePaymentStaffEmail: async uid => ({ email: String(uid) + "@example.org", emailVerified: true, disabled: false }),
  resolvePaymentOversightAuthority: async user => user?.uid === "dio-user" ? "Director Internal Oversight" : user?.uid === "ed-user" ? "Executive Director" : null,
  resolvePaymentSheetRequester: async user => user?.uid === "it-specialist-user" ? {active:true,role:"IT Specialist",sourceCollection:"employees"} : user?.uid ? {active:true,role:"Member",sourceCollection:"members"} : {active:false,role:null,sourceCollection:null},
  resolvePaymentSheetAuthoriser: async user => user?.uid === "ed-user" ? { uid: "ed-user", authorityRole: "Executive Director" } : null,
  resolvePaymentSheetAuthoriserEmail: async email => email === "ed@example.org" ? { authorised: true, status: "ASSIGNED", uid: "ed-user", email } : { authorised: false, status: "NO_AUTHORISER" },
  clock: () => new Date("2026-12-14T00:00:00.000Z"),
  id: () => "test-id",
  verifyExecutiveDirector: async () => ({ verified: true, authorityRole: "Executive Director" }),
  verifyStampSessionAuthority: async () => ({ authorityRole: "Executive Director" }),
  signedDocuments: { readCompletedPdf: async () => ({ sealVerified: true }) },
  stampImages: { readEnabled: async () => ({ enabled: true }) },
  myDocuments: { createStampedVersionRecord: async () => ({ created: true }) }
});

test("flag-off modules return 404 before context construction", async () => {
  let constructions = 0;
  for (const path of ["/api/word-signing", "/api/word-signing/envelopes", "/api/payment-sheets", "/api/payment-sheets/prepare", "/api/electronic-stamp", "/api/electronic-stamp/upload", "/api/kcb-bank-transfer", "/api/kcb-bank-transfer/connection/status", "/api/procurement", "/api/procurement/requests"]) {
    for (const env of [{}, { WORD_SIGNING_MODULE_ENABLED: "false", ELECTRONIC_STAMP_MODULE_ENABLED: "false" }]) {
      const response = await dispatchFeatureModule(request(path), env, undefined, async () => { constructions++; return baseContext(); });
      assert.equal(response.status, 404, path);
    }
  }
  assert.equal(constructions, 0);
});

test("disabled KCB routes return a readable CORS-enabled disabled response without constructing module context", async () => {
  let constructions = 0;
  const origin = "https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev";
  const response = await dispatchFeatureModule(
    request("/api/kcb-bank-transfer/access-declaration", origin),
    {},
    undefined,
    async () => { constructions++; return baseContext(); },
    {},
    request => ({
      "Access-Control-Allow-Origin": request.headers.get("Origin"),
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin"
    })
  );
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /GET/);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, "FEATURE_MODULE_DISABLED");
  assert.match(body.error, /KCB Bank Transfer module is not enabled/);
  assert.equal(constructions, 0);
});

test("flag-on dispatch passes one restricted context with no delete capability", async () => {
  let constructions = 0;
  let received;
  const response = await dispatchFeatureModule(
    request("/api/electronic-stamp/versions"),
    { ELECTRONIC_STAMP_MODULE_ENABLED: "true" },
    undefined,
    async moduleName => { constructions++; assert.equal(moduleName, "electronic-stamp"); return baseContext(); },
    { "electronic-stamp": async (_request, context) => { received = context; return Response.json({ ok: true }); } }
  );
  assert.equal(response.status, 200);
  assert.equal(constructions, 1);
  assert.equal(typeof received.authenticate, "function");
  assert.equal(typeof received.firestore.get, "function");
  assert.equal(typeof received.firestore.create, "function");
  assert.equal(typeof received.storage.get, "function");
  assert.equal(typeof received.storage.put, "function");
  assert.equal(typeof received.audit.write, "function");
  assert.equal(typeof received.mailer.sendInvitation, "function");
  assert.equal(typeof received.clock, "function");
  assert.equal(typeof received.id, "function");
  assert.equal(typeof received.verifyStampSessionAuthority, "function");
  assert.equal(typeof received.signedDocuments.readCompletedPdf, "function");
  assert.equal(typeof received.stampImages.readEnabled, "function");
  assert.equal(typeof received.myDocuments.createStampedVersionRecord, "function");
  assert.equal("delete" in received.firestore, false);
  assert.equal("delete" in received.storage, false);
});

test("a module cannot access a Firestore collection outside its declaration", async () => {
  const context = createRestrictedFeatureModuleContext("word-signing", baseContext());
  await assert.rejects(() => context.firestore.get("members", "uid-1"), error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN" && error.status === 403);
  assert.deepEqual(await context.firestore.get("wordSigning_envelopes", "env-1"), { collection: "wordSigning_envelopes", id: "env-1" });
});

test("the Gateway Firestore guard uses the same get-only declaration as the Payment Sheet dispatcher", () => {
  assert.equal(
    assertFeatureModuleCollectionAccess("payment-sheet", "signatureProfiles", "get"),
    "signatureProfiles"
  );
  for (const operation of ["list", "create", "update", "delete"]) {
    assert.throws(
      () => assertFeatureModuleCollectionAccess("payment-sheet", "signatureProfiles", operation),
      error => error.code === "FEATURE_MODULE_COLLECTION_OPERATION_FORBIDDEN" && error.status === 403
    );
  }
  assert.throws(
    () => assertFeatureModuleCollectionAccess("payment-sheet", "employees", "get"),
    error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN" && error.status === 403
  );
});

test("payment-sheet can get one Signature Profile but cannot list or mutate the collection", async () => {
  const payment = createRestrictedFeatureModuleContext("payment-sheet", baseContext());
  const word = createRestrictedFeatureModuleContext("word-signing", baseContext());
  const kcb = createRestrictedFeatureModuleContext("kcb-bank-transfer", baseContext());

  assert.deepEqual(await payment.firestore.get("signatureProfiles", "verified-user"), {
    collection: "signatureProfiles", id: "verified-user"
  });
  for (const operation of [
    () => payment.firestore.list("signatureProfiles"),
    () => payment.firestore.create("signatureProfiles", "other-user", { uid: "other-user" }),
    () => payment.firestore.update("signatureProfiles", "verified-user", { status: "Revoked" }),
    () => payment.firestore.delete("signatureProfiles", "verified-user")
  ]) {
    await assert.rejects(
      operation,
      error => error.code === "FEATURE_MODULE_COLLECTION_OPERATION_FORBIDDEN" && error.status === 403
    );
  }
  await assert.rejects(
    () => word.firestore.get("signatureProfiles", "verified-user"),
    error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN" && error.status === 403
  );
  await assert.rejects(
    () => kcb.firestore.get("signatureProfiles", "verified-user"),
    error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN" && error.status === 403
  );

  const contract = featureModuleContracts().find(item => item.name === "payment-sheet");
  assert.deepEqual(contract.getOnlyCollections, ["signatureProfiles"]);
  assert.deepEqual(contract.collections, ["paymentSheets", "paymentSheets_audit"]);
});

test("storage read and write paths are separately restricted", async () => {
  const context = createRestrictedFeatureModuleContext("electronic-stamp", baseContext());
  await assert.rejects(() => context.storage.get("documents/private/", "file-1"), error => error.code === "FEATURE_MODULE_STORAGE_FORBIDDEN");
  await assert.rejects(() => context.storage.get("executive-director-stamp/images/", "image-id"), error => error.code === "FEATURE_MODULE_STORAGE_FORBIDDEN");
  await assert.rejects(() => context.storage.put({ path: "executive-director-stamp/images/new.png" }), error => error.code === "FEATURE_MODULE_STORAGE_FORBIDDEN");
  assert.deepEqual(await context.storage.get("electronic-stamp/versions/", "version-id"), { path: "electronic-stamp/versions/", id: "version-id" });
  assert.equal((await context.storage.put({ path: "electronic-stamp/versions/v1.pdf" })).id, "stored");
});

test("module exceptions are scoped and do not intercept existing routes", async () => {
  let constructions = 0;
  const failed = await dispatchFeatureModule(
    request("/api/word-signing/submit"),
    { WORD_SIGNING_MODULE_ENABLED: "true" },
    undefined,
    async () => { constructions++; return baseContext(); },
    { "word-signing": async () => { throw new Error("isolated module failure"); } }
  );
  assert.equal(failed.status, 500);
  const body = await failed.json();
  assert.equal(body.module, "word-signing");
  assert.equal(body.error, "FEATURE_MODULE_ERROR");
  assert.equal(constructions, 1);
  assert.equal(await dispatchFeatureModule(request("/health"), {}), null);
  assert.equal(await dispatchFeatureModule(request("/api/signature-workflow/draft"), {}), null);
});

test("feature-module route registration contains all five declared isolated prefixes", () => {
  assert.deepEqual(featureModuleRoutePrefixes(), ["/api/word-signing", "/api/payment-sheets", "/api/kcb-bank-transfer", "/api/procurement", "/api/electronic-stamp"]);
});


test("Procurement module is isolated and OFF by default", async () => {
  let constructions = 0;
  const response = await dispatchFeatureModule(
    request("/api/procurement/requests"),
    {},
    undefined,
    async () => { constructions++; return baseContext(); }
  );
  assert.equal(response.status, 404);
  assert.equal(constructions, 0);
});

test("Procurement module receives only declared collections and its number allocator", async () => {
  const procurement = createRestrictedFeatureModuleContext("procurement", baseContext());
  const payment = createRestrictedFeatureModuleContext("payment-sheet", baseContext());

  assert.equal(typeof procurement.firestore.nextNumber, "function");
  assert.deepEqual(await procurement.firestore.nextNumber("procurement-request"), {
    scope: "procurement-request", number: 7
  });
  assert.deepEqual(await procurement.firestore.get("procurementVendors", "vendor-1"), {
    collection: "procurementVendors", id: "vendor-1"
  });
  assert.deepEqual(await procurement.firestore.get("financeBudgets", "budget-1"), {
    collection: "financeBudgets", id: "budget-1"
  });
  await assert.rejects(
    () => procurement.firestore.get("paymentSheets", "sheet-1"),
    error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN" && error.status === 403
  );
  assert.equal("nextNumber" in payment.firestore, false);
  assert.equal("delete" in procurement.firestore, false);
  await assert.rejects(
    () => procurement.storage.get("procurement/private/", "file-1"),
    error => error.code === "FEATURE_MODULE_STORAGE_FORBIDDEN" && error.status === 403
  );
});

test("Procurement dispatch uses its independent feature flag and restricted context", async () => {
  let constructions = 0;
  let received;
  const response = await dispatchFeatureModule(
    request("/api/procurement/requests"),
    { PROCUREMENT_MODULE_ENABLED: "true" },
    undefined,
    async moduleName => {
      constructions++;
      assert.equal(moduleName, "procurement");
      return baseContext();
    },
    { procurement: async (_request, context) => {
      received = context;
      return Response.json({ ok: true });
    } }
  );
  assert.equal(response.status, 200);
  assert.equal(constructions, 1);
  assert.equal(typeof received.firestore.nextNumber, "function");
  assert.equal(typeof received.firestore.get, "function");
  assert.equal("delete" in received.firestore, false);
});


test("KCB module receives only its declared verified staff email and payment notice capabilities", async () => {
  const kcb = createRestrictedFeatureModuleContext("kcb-bank-transfer", baseContext());
  const payment = createRestrictedFeatureModuleContext("payment-sheet", baseContext());
  const word = createRestrictedFeatureModuleContext("word-signing", baseContext());
  assert.equal(typeof kcb.resolvePaymentStaffEmail, "function");
  assert.deepEqual(await kcb.resolvePaymentStaffEmail("finance-user"), {
    email: "finance-user@example.org", emailVerified: true, disabled: false
  });
  assert.equal(typeof kcb.mailer.sendPaymentNotice, "function");
  assert.equal("resolvePaymentStaffEmail" in payment, false);
  assert.equal("resolvePaymentStaffEmail" in word, false);
  assert.equal("sendPaymentNotice" in word.mailer, false);
  await assert.rejects(() => kcb.firestore.get("members", "uid-1"), error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN");
  assert.deepEqual(await kcb.firestore.get("paymentSheets", "sheet-1"), { collection: "paymentSheets", id: "sheet-1" });
});

test("payment-sheet receives only payment-specific verification, encryption and Finance capabilities",async()=>{
 const payment=createRestrictedFeatureModuleContext("payment-sheet",baseContext());
 const word=createRestrictedFeatureModuleContext("word-signing",baseContext());
 assert.equal(typeof payment.verifyFreshEmail,"function");
 assert.equal(payment.paymentSheetEncryptionKey,"payment-test-key");
 assert.equal(typeof payment.resolvePaymentFinanceAuthority,"function");
 assert.equal(typeof payment.resolvePaymentOversightAuthority,"function");
 assert.equal(typeof payment.resolvePaymentSheetRequester,"function");
 assert.equal(typeof payment.resolvePaymentSheetAuthoriser,"function");
 assert.equal(typeof payment.resolvePaymentSheetAuthoriserEmail,"function");
 assert.equal((await payment.resolvePaymentSheetAuthoriserEmail("ed@example.org")).status,"ASSIGNED");
 assert.deepEqual(await payment.resolvePaymentSheetRequester({uid:"it-specialist-user"}),{active:true,role:"IT Specialist",sourceCollection:"employees"});
 assert.equal(await payment.resolvePaymentOversightAuthority({uid:"dio-user"}),"Director Internal Oversight");
 assert.equal(await payment.resolvePaymentOversightAuthority({uid:"ed-user"}),"Executive Director");
 assert.equal(typeof payment.mailer.sendPaymentSheetLink,"function");
 assert.equal(typeof payment.mailer.sendInvitation,"function");
 assert.equal("verifyFreshEmail" in word,false);
 assert.equal("paymentSheetEncryptionKey" in word,false);
 assert.equal("resolvePaymentFinanceAuthority" in word,false);
 assert.equal("resolvePaymentOversightAuthority" in word,false);
 assert.equal("resolvePaymentSheetRequester" in word,false);
 assert.equal("resolvePaymentSheetAuthoriser" in word,false);
 assert.equal("resolvePaymentSheetAuthoriserEmail" in word,false);
 await assert.rejects(()=>payment.firestore.get("documents","doc-1"),error=>error.code==="FEATURE_MODULE_COLLECTION_FORBIDDEN");
 await assert.rejects(()=>payment.firestore.get("envelopes","env-1"),error=>error.code==="FEATURE_MODULE_COLLECTION_FORBIDDEN");
 assert.deepEqual(await payment.firestore.get("paymentSheets","sheet-1"),{collection:"paymentSheets",id:"sheet-1"});
});
test("payment-sheet cleanup deletion is available only within its declared storage prefix", async () => {
  const payment = createRestrictedFeatureModuleContext("payment-sheet", baseContext());
  const word = createRestrictedFeatureModuleContext("word-signing", baseContext());
  const stamp = createRestrictedFeatureModuleContext("electronic-stamp", baseContext());
  assert.equal(typeof payment.storage.delete, "function");
  assert.deepEqual(await payment.storage.delete("payment-sheets/", "copy-1"), { deleted: true, path: "payment-sheets/", id: "copy-1" });
  await assert.rejects(() => payment.storage.delete("documents/private/", "copy-1"), error => error.code === "FEATURE_MODULE_STORAGE_FORBIDDEN");
  assert.equal("delete" in word.storage, false);
  assert.equal("delete" in stamp.storage, false);
});

test("electronic-stamp capabilities are module-scoped and absent from word-signing", () => {
  const stamp = createRestrictedFeatureModuleContext("electronic-stamp", baseContext());
  const word = createRestrictedFeatureModuleContext("word-signing", baseContext());
  assert.equal(typeof stamp.signedDocuments.readCompletedPdf, "function");
  assert.equal(typeof stamp.stampImages.readEnabled, "function");
  assert.equal(typeof stamp.myDocuments.createStampedVersionRecord, "function");
  assert.equal("signedDocuments" in word, false);
  assert.equal("stampImages" in word, false);
  assert.equal("myDocuments" in word, false);
  assert.equal("delete" in stamp.storage, false);
  assert.equal("delete" in stamp.firestore, false);
});

test("payment sheet has an independent OFF-by-default feature flag", async () => {
  let constructions = 0;
  const path = "/api/payment-sheets/prepare";
  const esignOnly = await dispatchFeatureModule(
    request(path),
    { ESIGN_MODULE_ENABLED: "true" },
    undefined,
    async () => { constructions++; return baseContext(); }
  );
  assert.equal(esignOnly.status, 404);
  assert.equal(constructions, 0);
  const explicitlyEnabled = await dispatchFeatureModule(
    request(path),
    { ESIGN_MODULE_ENABLED: "false", PAYMENT_SHEET_MODULE_ENABLED: "true" },
    undefined,
    async moduleName => { constructions++; assert.equal(moduleName, "payment-sheet"); return baseContext(); },
    { "payment-sheet": async () => Response.json({ ok: true }) }
  );
  assert.equal(explicitlyEnabled.status, 200);
  assert.equal(constructions, 1);
});


test("KCB Bank Transfer is isolated and OFF by default", async () => {
  let constructions = 0;
  const response = await dispatchFeatureModule(
    request("/api/kcb-bank-transfer/connection/status"),
    { PAYMENT_SHEET_MODULE_ENABLED: "true" },
    undefined,
    async () => { constructions++; return baseContext(); }
  );
  assert.equal(response.status, 404);
  assert.equal(constructions, 0);
});

test("KCB Bank Transfer receives only its declared collections and read-only payment-sheet archive access", async () => {
  const context = createRestrictedFeatureModuleContext("kcb-bank-transfer", baseContext());
  assert.equal(typeof context.verifyFreshEmail, "function");
  await assert.rejects(() => context.firestore.get("employees", "employee-1"), error => error.code === "FEATURE_MODULE_COLLECTION_FORBIDDEN");
  assert.equal((await context.firestore.get("paymentSheets", "sheet-1")).collection, "paymentSheets");
  assert.equal((await context.firestore.get("financeBankTransfers", "transfer-1")).collection, "financeBankTransfers");
  assert.deepEqual(await context.storage.get("payment-sheets/", "archive-id"), { path: "payment-sheets/", id: "archive-id" });
  await assert.rejects(() => context.storage.put({ path: "payment-sheets/new.pdf" }), error => error.code === "FEATURE_MODULE_STORAGE_FORBIDDEN");
  assert.equal(context.kcbBuni, undefined);
});
