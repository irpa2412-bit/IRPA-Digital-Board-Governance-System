import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { createDocumentRecoveryV2Router } from "../src/documentRecoveryV2.mjs";

let statePromise;
async function createState() {
  const baseMeta = memoryMeta();
  const baseStorage = memoryStorage();
  await baseMeta.create("envelopes", "ENV-WORKER-V2", {
    id: "ENV-WORKER-V2", createdBy: "worker-owner", dataEnvironment: "TRIAL",
    status: "CompletionFailed", documentId: "DOC-WORKER-V2",
    signers: [{ id: "S1", signatureValue: "immutable-signature" }],
    fields: [{ fieldId: "F1", value: "immutable-stamp" }],
    events: [{ type: "signer.signed", hash: "immutable-audit-hash" }]
  });
  await baseMeta.create("documents", "DOC-WORKER-V2", { id: "DOC-WORKER-V2", primaryStorageId: "source-1" });
  const metaCalls = [], storageCalls = [], firestoreCalls = [], writes = [], firestoreWrites = [];
  const meta = {};
  for (const method of ["get", "list", "create", "update", "delete"]) {
    meta[method] = async (...args) => {
      metaCalls.push({ method, collection: args[0] });
      if (["create", "update", "delete"].includes(method)) writes.push({ adapter: "meta", method, collection: args[0] });
      return baseMeta[method](...args);
    };
  }
  const storage = {};
  for (const method of ["get", "put", "delete"]) {
    storage[method] = async (...args) => {
      storageCalls.push({ method });
      if (["put", "delete"].includes(method)) writes.push({ adapter: "storage", method });
      return baseStorage[method](...args);
    };
  }
  const firestore = {};
  for (const method of ["get", "create", "set", "update", "delete"]) {
    firestore[method] = async (...args) => {
      firestoreCalls.push({ method });
      if (["create", "set", "update", "delete"].includes(method)) firestoreWrites.push({ method });
      return null;
    };
  }
  const ctx = { meta, storage, firestore, env: { IRPA_ENVIRONMENT: "trial" } };
  const operations = {
    getRecoveryQueue: async () => ({ ok: true, items: [] }),
    loadEnvelope: async (_ctx, id) => meta.get("envelopes", id),
    assessRecoveryEvidence: async () => ({
      auditChain: { status: "VERIFIED" }, sourceHashStatus: "VERIFIED",
      finalisationRecord: { latestStage: null, stages: {} }, stampSlots: []
    }),
    buildUnarchivedCompletedCopy: async () => { throw new Error("not used by diagnosis"); },
    buildEmergencyRetrieval: async () => { throw new Error("not used by diagnosis"); },
    buildRecoveryPreview: async () => { throw new Error("not used by diagnosis"); }
  };
  const router = createDocumentRecoveryV2Router({
    authenticateFirebaseRequest: async () => ({ user_id: "worker-owner" }),
    buildContext: async () => ctx,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({}), operations
  });
  return { baseMeta, router, metaCalls, storageCalls, firestoreCalls, writes, firestoreWrites };
}
async function state() {
  if (!statePromise) statePromise = createState();
  return statePromise;
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/health") return new Response("ok");
    const current = await state();
    if (path === "/__test/state") return Response.json({
      metaCalls: current.metaCalls, storageCalls: current.storageCalls,
      firestoreCalls: current.firestoreCalls, writes: current.writes,
      firestoreWrites: current.firestoreWrites
    });
    const response = await current.router(request, { ...env, IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "true" }, path);
    if (response) return response;
    return Response.json({ ok: false, error: "No route" }, { status: 404 });
  }
};
