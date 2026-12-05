import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { sha256Hex } from "../src/util.mjs";
import { createDocumentRecoveryV2Router } from "../src/documentRecoveryV2.mjs";

const source = new TextEncoder().encode("%PDF-1.7\nworkerd recovery fixture\n%%EOF");
let setupPromise;
async function setup() {
  if (!setupPromise) setupPromise = (async () => {
    const digest = await sha256Hex(source);
    const meta = memoryMeta();
    const storage = memoryStorage();
    await storage.put({ path: "trial/source.pdf", bytes: source, contentType: "application/pdf", metadata: {} });
    await meta.create("envelopes", "ENV-WORKER-V2", {
      id: "ENV-WORKER-V2", createdBy: "worker-owner", dataEnvironment: "TRIAL",
      status: "CompletionFailed", documentId: "DOC-WORKER-V2",
      completion: { finalHash: digest, archivePending: { storageId: "mem-1", finalHash: digest, createdAt: "2026-12-01T00:00:00.000Z", environment: "TRIAL" } },
      signers: [{ id: "S1", status: "Signed", signatureValue: "untouched" }],
      fields: [{ fieldId: "F1", type: "Signature" }],
      events: [{ type: "signer.signed", hash: "immutable-event" }]
    });
    const archived = new Map();
    let putCount = 0;
    const ctx = {
      meta, storage, env: { IRPA_ENVIRONMENT: "trial" },
      recoveryArchive: {
        async lookup(key) { return archived.has(key) ? [key] : []; },
        async put({ key, bytes }) { putCount++; archived.set(key, new Uint8Array(bytes)); return key; },
        async read(key) { return archived.has(key) ? new Uint8Array(archived.get(key)) : null; }
      }
    };
    const operations = {
      getRecoveryQueue: async () => ({ ok: true, items: [] }),
      loadEnvelope: async (_ctx, id) => meta.get("envelopes", id),
      assessRecoveryEvidence: async () => ({ auditChain: { status: "VERIFIED" }, sourceHashStatus: "VERIFIED", finalisationRecord: { latestStage: "ARCHIVE", stages: { ARCHIVE: { status: "FAILED" } } }, stampSlots: Array.from({ length: 12 }, (_, index) => ({ fieldId: "F" + (index + 1), status: "VERIFIED_EXISTING" })) }),
      buildUnarchivedCompletedCopy: async () => ({ bytes: source, hash: digest, generatedAt: "2026-12-01T00:00:00.000Z" }),
      buildEmergencyRetrieval: async () => ({ ok: true, bytes: source, outputHash: digest, label: "UNARCHIVED COPY; NOT COMPLETED" }),
      buildRecoveryPreview: async () => ({ bytes: source })
    };
    const router = createDocumentRecoveryV2Router({
      authenticateFirebaseRequest: async () => ({ user_id: "worker-owner" }),
      buildContext: async () => ctx,
      json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
      corsHeaders: () => ({}),
      operations
    });
    return { digest, router, getPutCount: () => putCount };
  })();
  return setupPromise;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/health") return new Response("ok");
    const state = await setup();
    const response = await state.router(request, { ...env, IRPA_DOCUMENT_RECOVERY_V2_ENABLED: "true" }, path);
    if (response) return response;
    return Response.json({ ok: false, error: "No route" }, { status: 404 });
  }
};
