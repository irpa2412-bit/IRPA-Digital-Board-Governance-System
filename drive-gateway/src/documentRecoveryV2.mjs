rebuild/document-recovery-phase3
import { canonicalJson, sha256Hex, HttpError } from "./util.mjs";

const FLAG = "IRPA_DOCUMENT_RECOVERY_V2_ENABLED";
const ID_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;
const STATUS = new Set(["PASS", "FAIL", "NOT_CHECKED"]);
const safeError = error => ({
  code: String(error?.code || error?.failureCode || error?.name || "RECOVERY_STAGE_FAILED").replace(/[^A-Z0-9_-]/gi, "").slice(0, 64) || "RECOVERY_STAGE_FAILED",
  message: String(error?.message || "Recovery stage failed.").replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED EMAIL]").replace(/https?:\/\/\S+/gi, "[URL REDACTED]").slice(0, 240)
});
const ownerOf = envelope => [envelope?.createdBy, envelope?.createdByUid, envelope?.ownerUid, envelope?.senderUid].filter(Boolean).map(String);
const withoutVersion = value => {
  const copy = { ...value };
  delete copy._v;
  delete copy.recordHash;
  return copy;
};
const digestRecord = async value => sha256Hex(canonicalJson(withoutVersion(value)));

async function persistAttempt(ctx, key, next, create = false) {
  const recordHash = await digestRecord(next);
  const payload = { ...next, recordHash };
  if (create) await ctx.meta.create("documentRecoveryAttempts", key, payload);
  else {
    const current = await ctx.meta.get("documentRecoveryAttempts", key);
    if (!current) throw Object.assign(new Error("Recovery attempt disappeared before stage persistence."), { code: "ATTEMPT_RECORD_MISSING" });
    await ctx.meta.update("documentRecoveryAttempts", key, payload, { ifVersion: current._v });
  }
  const stored = await ctx.meta.get("documentRecoveryAttempts", key);
  if (!stored || stored.recordHash !== recordHash || await digestRecord(stored) !== recordHash) {
    throw Object.assign(new Error("Recovery attempt write failed read-back SHA-256 verification."), { code: "ATTEMPT_WRITE_HASH_MISMATCH" });
  }
  return stored;
}

async function beginAttempt(ctx, { envelopeId, operation, input, idempotencyKey }) {
  const inputHash = await sha256Hex(canonicalJson(input ?? null));
  const key = await sha256Hex(canonicalJson({ envelopeId, operation, inputHash, idempotencyKey }));
  let existing = await ctx.meta.get("documentRecoveryAttempts", key);
  if (existing?.state === "RUNNING") {
    throw Object.assign(new Error("An identical recovery request is already in progress."), { status: 409, code: "RECOVERY_ATTEMPT_IN_PROGRESS" });
  }
  const stages = [];
  const record = {
    attemptKey: key, envelopeId, operation, environment: "TRIAL", inputHash,
    idempotencyKey, sequence: 0, state: "RUNNING", stages,
    result: null, terminalError: null
  };
  if (existing) {
    record.sequence = Number(existing.sequence || 0);
    record.stages = Array.isArray(existing.stages) ? existing.stages : [];
    await persistAttempt(ctx, key, record, false);
  } else {
    try {
      await persistAttempt(ctx, key, record, true);
    } catch (error) {
      if (error?.code === "ATTEMPT_WRITE_HASH_MISMATCH") throw error;
      const concurrent = await ctx.meta.get("documentRecoveryAttempts", key);
      if (concurrent?.state === "RUNNING") {
        throw Object.assign(new Error("An identical recovery request is already in progress."), { status: 409, code: "RECOVERY_ATTEMPT_IN_PROGRESS" });
      }
      throw error;
    }
  }
  return { key, record };
}

async function appendStage(ctx, attempt, stageCode, status, error = null, details = {}) {
  if (!STATUS.has(status)) throw new Error("Invalid recovery stage status.");
  const current = await ctx.meta.get("documentRecoveryAttempts", attempt.key);
  if (!current) throw Object.assign(new Error("Recovery attempt record is missing."), { code: "ATTEMPT_RECORD_MISSING" });
  const entry = {
    sequence: Number(current.sequence || 0) + 1,
    stageCode, status,
    ...(error ? { error: safeError(error) } : {}),
    ...(details.inputSha256 ? { inputSha256: details.inputSha256 } : {}),
    ...(details.outputSha256 ? { outputSha256: details.outputSha256 } : {})
  };
  const next = { ...withoutVersion(current), sequence: entry.sequence, stages: [...(current.stages || []), entry] };
  return persistAttempt(ctx, attempt.key, next, false);
}

async function finishAttempt(ctx, attempt, state, result = null, error = null) {
  const current = await ctx.meta.get("documentRecoveryAttempts", attempt.key);
  if (!current) throw Object.assign(new Error("Recovery attempt record is missing at completion."), { code: "ATTEMPT_RECORD_MISSING" });
  const next = {
    ...withoutVersion(current), state,
    result: result ? {
      ok: result.ok === true,
      source: result.source || null,
      sha256: result.sha256 || null,
      code: result.code || null
    } : null,
    terminalError: error ? safeError(error) : null
  };
  return persistAttempt(ctx, attempt.key, next, false);
}

async function runStages(ctx, attempt, stagePlan, action) {
  const results = {};
  let failed = false;
  for (const stageCode of stagePlan) {
    if (failed) {
      await appendStage(ctx, attempt, stageCode, "NOT_CHECKED");
      continue;
    }
    try {
      const detail = await action(stageCode, results);
      results[stageCode] = detail;
      await appendStage(ctx, attempt, stageCode, "PASS", null, detail || {});
    } catch (error) {
      failed = true;
      await appendStage(ctx, attempt, stageCode, "FAIL", error);
      results.error = error;
    }
  }
  return { results, failed };
}

async function loadAndAuthorize(ctx, user, envelopeId, loadEnvelope) {
  const envelope = typeof loadEnvelope === "function"
    ? await loadEnvelope(ctx, envelopeId)
    : await ctx.meta.get("envelopes", envelopeId) || (ctx.firestore?.get ? await ctx.firestore.get("envelopes", envelopeId) : null);
  if (!envelope) throw new HttpError(404, "Recovery record not found.");
  if (!user?.uid || !ownerOf(envelope).includes(String(user.uid))) throw new HttpError(403, "This envelope belongs to another owner.");
  const environment = String(envelope.dataEnvironment || envelope.environment || envelope.recordOrigin || "").trim().toUpperCase();
  if (environment !== "TRIAL") throw Object.assign(new HttpError(409, "V2 recovery is restricted to TRIAL data."), { code: "RECOVERY_TRIAL_ONLY" });
  return envelope;
}

async function perform(ctx, user, envelopeId, operation, input, request, plan, action, operations) {
  const envelope = await loadAndAuthorize(ctx, user, envelopeId, operations.loadEnvelope);
  const idempotencyKey = String(request.headers.get("x-irpa-recovery-idempotency-key") || await sha256Hex(operation + "|" + envelopeId + "|" + (request.method || "GET") + "|" + (request.url || ""))).slice(0, 128);
  const attempt = await beginAttempt(ctx, { envelopeId, operation, input: input ?? { status: envelope.status }, idempotencyKey });
  const outcome = await runStages(ctx, attempt, plan, (stage, results) => action(stage, envelope, results));
  if (outcome.failed) {
    const error = outcome.results.error;
    await finishAttempt(ctx, attempt, "FAILED", null, error);
    throw Object.assign(new HttpError(409, safeError(error).message), { code: safeError(error).code, attemptKey: attempt.key, stages: (await ctx.meta.get("documentRecoveryAttempts", attempt.key)).stages });
  }
  await finishAttempt(ctx, attempt, "COMPLETE", outcome.results.result || null);
  return { envelope, attemptKey: attempt.key, stages: (await ctx.meta.get("documentRecoveryAttempts", attempt.key)).stages, results: outcome.results };
}

function responseJson(json, corsHeaders, body, status = 200, request = null) {
  return json(body, status, request ? corsHeaders(request) : {});
}

async function archiveAgain(ctx, envelope, input) {
  const adapter = ctx.recoveryArchive;
  if (!adapter || typeof adapter.lookup !== "function" || typeof adapter.put !== "function" || typeof adapter.read !== "function") {
    throw Object.assign(new Error("A deterministic archive adapter with lookup, put and read-back is not configured."), { code: "ARCHIVE_ADAPTER_UNAVAILABLE" });
  }
  const bytes = input.bytes;
  const expectedHash = await sha256Hex(bytes);
  if (expectedHash !== input.expectedHash) throw Object.assign(new Error("Archive input SHA-256 did not match the recorded digest."), { code: "HASH_MISMATCH" });
  const archiveKey = ["TRIAL", envelope.id, input.artifactKind || "COMPLETED_PDF", expectedHash].join(":");
  const matches = await adapter.lookup(archiveKey);
  if (!Array.isArray(matches)) throw Object.assign(new Error("Archive lookup returned an invalid result."), { code: "ARCHIVE_LOOKUP_INVALID" });
  if (matches.length > 1) throw Object.assign(new Error("More than one archive destination matches the deterministic recovery key."), { code: "ARCHIVE_DESTINATION_AMBIGUOUS" });
  let destination = matches[0] || null;
  if (!destination) {
    const beforeHash = await sha256Hex(bytes);
    if (beforeHash !== expectedHash) throw Object.assign(new Error("Archive input changed before write."), { code: "HASH_MISMATCH" });
    destination = await adapter.put({ key: archiveKey, bytes, sha256: expectedHash, environment: "TRIAL", envelopeId: envelope.id });
  }
  const storedBytes = await adapter.read(destination);
  if (!(storedBytes instanceof Uint8Array) || !storedBytes.length) throw Object.assign(new Error("Archive read-back returned no bytes."), { code: "ARCHIVE_READBACK_MISSING" });
  const afterHash = await sha256Hex(storedBytes);
  if (afterHash !== expectedHash) throw Object.assign(new Error("Archive read-back SHA-256 did not match the source."), { code: "HASH_MISMATCH" });
  return { destination, sha256: afterHash, created: matches.length === 0 };
}

export function createDocumentRecoveryV2Router({ authenticateFirebaseRequest, buildContext, json, corsHeaders, operations = {} } = {}) {
  const runOperation = (ctx, user, envelopeId, operation, input, request, plan, action) => perform(ctx, user, envelopeId, operation, input, request, plan, action, operations);
  return async function documentRecoveryV2Router(request, env, pathname) {
    if (String(env?.[FLAG] || "") !== "true") return null;
    const isRecoveryPath = pathname === "/api/recovery/envelopes" || pathname.startsWith("/api/recovery/envelopes/");
    const isDiagnosticPath = /^\/api\/envelopes\/[A-Za-z0-9_-]{3,64}\/diagnose-finalisation$/.test(pathname);
    const isRetryPath = /^\/api\/envelopes\/[A-Za-z0-9_-]{3,64}\/retry(?:-completion)?$/.test(pathname);
    if (!isRecoveryPath && !isDiagnosticPath && !isRetryPath) return null;
    const emergency = /\/emergency-retrieval$/.test(pathname);
    const archive = /\/archive-again$/.test(pathname);
    const diagnosis = isDiagnosticPath;
    if (emergency && request.method !== "POST") return json({ ok: false, code: "METHOD_NOT_ALLOWED" }, 405, corsHeaders(request));
    if (archive && request.method !== "POST") return json({ ok: false, code: "METHOD_NOT_ALLOWED" }, 405, corsHeaders(request));
    if (isRetryPath && request.method !== "POST") return json({ ok: false, code: "METHOD_NOT_ALLOWED" }, 405, corsHeaders(request));
    if (!emergency && !archive && !isRetryPath && !diagnosis && request.method !== "GET") return json({ ok: false, code: "METHOD_NOT_ALLOWED" }, 405, corsHeaders(request));
    if (diagnosis && request.method !== "POST") return json({ ok: false, code: "METHOD_NOT_ALLOWED" }, 405, corsHeaders(request));
    let claims;
    try { claims = await authenticateFirebaseRequest(request, env); }
    catch { return json({ ok: false, code: "AUTH_REQUIRED", error: "A valid IRPA sign-in is required." }, 401, corsHeaders(request)); }
    const uid = String(claims?.user_id || "").trim();
    if (!uid) return json({ ok: false, code: "AUTH_REQUIRED" }, 401, corsHeaders(request));
    try {
      const user = { uid, isAdmin: false, isOwner: false };
      const ctx = await buildContext(env, claims, user);
      const envelopeMatch = pathname.match(/(?:recovery\/envelopes\/|\/api\/envelopes\/)([A-Za-z0-9_-]{3,64})/);
      if (pathname !== "/api/recovery/envelopes" && !envelopeMatch) return json({ ok: false, code: "NOT_FOUND" }, 404, corsHeaders(request));
      const id = envelopeMatch?.[1];
      if (pathname === "/api/recovery/envelopes") {
        const url = new URL(request.url);
        const requestedLimit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 25));
        const requestedOffset = Math.max(0, Math.min(10000, Number(url.searchParams.get("offset")) || 0));
        const result = await operations.getRecoveryQueue(ctx, user, { limit: 50, offset: 0, recordAccess: false });
        const trialItems = [];
        for (const item of result.items || []) {
          const envelope = await operations.loadEnvelope(ctx, item.envelopeId);
          const environment = String(envelope?.dataEnvironment || envelope?.environment || envelope?.recordOrigin || "").trim().toUpperCase();
          if (environment === "TRIAL") trialItems.push(item);
        }
        const items = trialItems.slice(requestedOffset, requestedOffset + requestedLimit);
        return json({ ...result, total: trialItems.length, limit: requestedLimit, offset: requestedOffset, items, v2: true }, 200, corsHeaders(request));
      }
      if (isRetryPath) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "RETRY_FINALISATION"];
        const attempt = await runOperation(ctx, user, id, "retry-finalisation", { explicit: true }, request, plan, async stage => {
          if (stage === "RETRY_FINALISATION") throw Object.assign(new Error("Retry is disabled because the current finalisation path generates timestamps and is not proven to preserve the no-write recovery invariant."), { code: "RECOVERY_RETRY_MUTATION_FORBIDDEN" });
        });
        return json({ ok: true, ...attempt }, 200, corsHeaders(request));
      }
      if (diagnosis) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "READ_FINALISATION_RECORD", "READ_EVIDENCE", "ASSESS_STAGES"];
        const attempt = await runOperation(ctx, user, id, "diagnose-finalisation", null, request, plan, async stage => {
          if (stage === "READ_FINALISATION_RECORD") return { stageRecord: (await operations.loadEnvelope(ctx, id))?.finalisationRecord || null };
          if (stage === "READ_EVIDENCE") return { evidence: await operations.assessRecoveryEvidence(ctx, user, id, { recordAccess: false }) };
          if (stage === "ASSESS_STAGES") {
            const evidence = (await operations.assessRecoveryEvidence(ctx, user, id, { recordAccess: false }));
            const hasStage = evidence.finalisationRecord?.stages && Object.keys(evidence.finalisationRecord.stages).length > 0;
            if (!hasStage) throw Object.assign(new Error("No recorded finalisation stage exists for this envelope."), { code: "FINALISATION_STAGE_NOT_RECORDED" });
            return { diagnostic: { readOnly: true, finalisationRecord: evidence.finalisationRecord, sourceHashStatus: evidence.sourceHashStatus, auditChain: evidence.auditChain, stampSlots: evidence.stampSlots } };
          }
        });
        return json({ ok: true, readOnly: true, ...attempt.results.ASSESS_STAGES?.diagnostic, attemptKey: attempt.attemptKey, stages: attempt.stages }, 200, corsHeaders(request));
      }
      if (pathname.endsWith("/archive-again")) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "READ_ARCHIVE_PENDING", "LOOKUP_ARCHIVE_DESTINATION", "VERIFY_INPUT_BYTES", "WRITE_ARCHIVE", "READ_BACK_ARCHIVE", "VERIFY_OUTPUT_HASH"];
        let archived;
        const attempt = await runOperation(ctx, user, id, "archive-again", null, request, plan, async (stage, envelope, results) => {
          if (stage === "READ_ARCHIVE_PENDING") {
            const pending = envelope.completion?.archivePending;
            if (!pending?.storageId || !/^[a-f0-9]{64}$/i.test(String(pending.finalHash || ""))) throw Object.assign(new Error("The envelope has no valid archivePending storage reference and SHA-256."), { code: "ARCHIVE_PENDING_MISSING" });
            if (String(pending.environment || "").trim().toUpperCase() !== "TRIAL") throw Object.assign(new Error("The preserved archive record is not explicitly marked TRIAL."), { code: "ARCHIVE_PENDING_ENV_MISMATCH" });
            const bytes = await ctx.storage.get(pending.storageId);
            if (!(bytes instanceof Uint8Array) || !bytes.length) throw Object.assign(new Error("The preserved archive bytes are unavailable."), { code: "PRESERVED_COPY_MISSING" });
            const actualHash = await sha256Hex(bytes);
            if (actualHash !== String(pending.finalHash).toLowerCase() || actualHash !== String(envelope.completion?.finalHash || "").toLowerCase()) throw Object.assign(new Error("Preserved archive bytes do not match both recorded SHA-256 values."), { code: "HASH_MISMATCH" });
            return { bytes, expectedHash: actualHash, artifactKind: "COMPLETED_PDF" };
          }
          if (stage === "LOOKUP_ARCHIVE_DESTINATION") {
            const pending = results.READ_ARCHIVE_PENDING;
            const adapter = ctx.recoveryArchive;
            if (!adapter || typeof adapter.lookup !== "function" || typeof adapter.put !== "function" || typeof adapter.read !== "function") throw Object.assign(new Error("A deterministic archive adapter with lookup, put and read-back is not configured."), { code: "ARCHIVE_ADAPTER_UNAVAILABLE" });
            const key = ["TRIAL", envelope.id, "COMPLETED_PDF", pending.expectedHash].join(":");
            const matches = await adapter.lookup(key);
            if (!Array.isArray(matches) || matches.length > 1) throw Object.assign(new Error("Archive lookup returned an ambiguous or invalid destination set."), { code: "ARCHIVE_DESTINATION_AMBIGUOUS" });
            return { archiveKey: key, destination: matches[0] || null, exists: matches.length === 1 };
          }
          if (stage === "VERIFY_INPUT_BYTES") {
            const pending = results.READ_ARCHIVE_PENDING;
            const hash = await sha256Hex(pending.bytes);
            if (hash !== pending.expectedHash) throw Object.assign(new Error("Archive input SHA-256 did not match the recorded digest."), { code: "HASH_MISMATCH" });
            return { inputSha256: hash };
          }
          if (stage === "WRITE_ARCHIVE") {
            const found = results.LOOKUP_ARCHIVE_DESTINATION;
            if (found.exists) return { destination: found.destination, alreadyPresent: true };
            const pending = results.READ_ARCHIVE_PENDING;
            const destination = await ctx.recoveryArchive.put({ key: found.archiveKey, bytes: pending.bytes, sha256: pending.expectedHash, environment: "TRIAL", envelopeId: envelope.id });
            return { destination, alreadyPresent: false };
          }
          if (stage === "READ_BACK_ARCHIVE") {
            const write = results.WRITE_ARCHIVE;
            const bytes = await ctx.recoveryArchive.read(write.destination);
            if (!(bytes instanceof Uint8Array) || !bytes.length) throw Object.assign(new Error("Archive read-back returned no bytes."), { code: "ARCHIVE_READBACK_MISSING" });
            return { bytes };
          }
          if (stage === "VERIFY_OUTPUT_HASH") {
            const pending = results.READ_ARCHIVE_PENDING;
            const readback = results.READ_BACK_ARCHIVE;
            const hash = await sha256Hex(readback.bytes);
            if (hash !== pending.expectedHash) throw Object.assign(new Error("Archive read-back SHA-256 did not match the source."), { code: "HASH_MISMATCH" });
            archived = { destination: results.WRITE_ARCHIVE.destination, sha256: hash, created: !results.WRITE_ARCHIVE.alreadyPresent };
            return { outputSha256: hash };
          }
        });
        return json({ ok: true, attemptKey: attempt.attemptKey, stages: attempt.stages, archive: archived || null }, 200, corsHeaders(request));
      }
      if (pathname.endsWith("/evidence")) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "READ_EVIDENCE"];
        const attempt = await runOperation(ctx, user, id, "evidence", null, request, plan, async stage => {
          if (stage === "READ_EVIDENCE") return { evidence: await operations.assessRecoveryEvidence(ctx, user, id, { recordAccess: false }) };
        });
        return json({ ok: true, ...attempt.results.READ_EVIDENCE.evidence, attemptKey: attempt.attemptKey, stages: attempt.stages }, 200, corsHeaders(request));
      }
      if (pathname.endsWith("/completed-copy.pdf")) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "READ_ARCHIVE_PENDING", "VERIFY_INPUT_BYTES", "RETURN_RESULT", "VERIFY_OUTPUT_HASH"];
        const attempt = await runOperation(ctx, user, id, "completed-copy", null, request, plan, async (stage, envelope, results) => {
          if (stage === "READ_ARCHIVE_PENDING" && !envelope.completion?.archivePending?.createdAt) throw Object.assign(new Error("The preserved copy has no recorded creation metadata; refusing to generate a timestamp."), { code: "PRESERVED_COPY_TIMESTAMP_MISSING" });
          if (stage === "VERIFY_INPUT_BYTES") {
            const copy = await operations.buildUnarchivedCompletedCopy(ctx, user, id);
            const actualHash = await sha256Hex(copy.bytes);
            if (actualHash !== copy.hash) throw Object.assign(new Error("Preserved PDF SHA-256 verification failed."), { code: "HASH_MISMATCH" });
            return { copy, inputSha256: actualHash };
          }
          if (stage === "RETURN_RESULT") {
            const copy = results.VERIFY_INPUT_BYTES.copy;
            return { result: { ok: true, source: "preserved-copy", sha256: copy.hash }, copy };
          }
          if (stage === "VERIFY_OUTPUT_HASH") {
            const copy = results.RETURN_RESULT.copy;
            const actualHash = await sha256Hex(copy.bytes);
            if (actualHash !== copy.hash) throw Object.assign(new Error("Served preserved PDF SHA-256 verification failed."), { code: "HASH_MISMATCH" });
            return { outputSha256: actualHash };
          }
        });
        const copy = attempt.results.RETURN_RESULT.copy;
        return new Response(copy.bytes, { status: 200, headers: { ...corsHeaders(request), "content-type": "application/pdf", "cache-control": "no-store, private", "x-irpa-copy-source": "preserved-copy", "x-irpa-document-sha256": copy.hash, "x-irpa-copy-status": "UNARCHIVED_NOT_COMPLETED", "x-irpa-stage-log": JSON.stringify(attempt.stages) } });
      }
      if (emergency) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "VERIFY_AUDIT_CHAIN", "VERIFY_SOURCE_HASH", "VERIFY_STAMP_EVIDENCE", "BUILD_EMERGENCY_COPY", "VERIFY_EMERGENCY_OUTPUT"];
        const attempt = await runOperation(ctx, user, id, "emergency-retrieval", null, request, plan, async (stage, envelope, results) => {
          if (stage === "VERIFY_AUDIT_CHAIN") {
            const evidence = await operations.assessRecoveryEvidence(ctx, user, id, { recordAccess: false });
            if (evidence.auditChain?.status !== "VERIFIED") throw Object.assign(new Error("The signing audit chain is not verified."), { code: "AUDIT_CHAIN_FAILED" });
            return { evidence };
          }
          if (stage === "VERIFY_SOURCE_HASH") {
            const evidence = results.VERIFY_AUDIT_CHAIN.evidence;
            if (evidence.sourceHashStatus !== "VERIFIED") throw Object.assign(new Error("The original source PDF hash is not verified."), { code: evidence.sourceHashCode || "SOURCE_HASH_MISMATCH" });
            return { sourceSha256: evidence.sourceHash };
          }
          if (stage === "VERIFY_STAMP_EVIDENCE") {
            const evidence = results.VERIFY_AUDIT_CHAIN.evidence;
            if (evidence.stampSlots?.length !== 12 || evidence.stampSlots.some(row => row.status !== "VERIFIED_EXISTING")) throw Object.assign(new Error("All 12 existing stamp records must be verified before emergency retrieval."), { code: "STAMP_EVIDENCE_NOT_VERIFIED" });
            return { verifiedStampCount: 12 };
          }
          if (stage === "BUILD_EMERGENCY_COPY") {
            const result = await operations.buildEmergencyRetrieval(ctx, user, id);
            if (!result.ok) throw Object.assign(new Error(result.errorClass || "Emergency retrieval failed."), { code: result.failureCode || "EMERGENCY_RETRIEVAL_FAILED" });
            return { result: { ok: true, source: "emergency-build", sha256: result.outputHash }, copy: result };
          }
          if (stage === "VERIFY_EMERGENCY_OUTPUT") {
            const copy = results.BUILD_EMERGENCY_COPY.copy;
            const actualHash = await sha256Hex(copy.bytes);
            if (!copy?.outputHash || actualHash !== copy.outputHash) throw Object.assign(new Error("Emergency output SHA-256 verification failed."), { code: "HASH_MISMATCH" });
            return { outputSha256: actualHash };
          }
        });
        const result = attempt.results.BUILD_EMERGENCY_COPY.copy;
        return new Response(result.bytes, { status: 200, headers: { ...corsHeaders(request), "content-type": "application/pdf", "cache-control": "no-store, private", "x-irpa-copy-source": "emergency-build", "x-irpa-output-sha256": result.outputHash, "x-irpa-copy-label": result.label, "x-irpa-stage-log": JSON.stringify(attempt.stages) } });
      }
      if (pathname.endsWith("/preview.pdf")) {
        const plan = ["LOAD_ENVELOPE", "AUTHORIZE_OWNER", "VALIDATE_TRIAL", "VERIFY_SOURCE_HASH", "BUILD_PREVIEW"];
        const attempt = await runOperation(ctx, user, id, "preview", null, request, plan, async (stage, envelope, results) => {
          if (stage === "VERIFY_SOURCE_HASH") {
            const evidence = await operations.assessRecoveryEvidence(ctx, user, id, { recordAccess: false });
            if (evidence.sourceHashStatus !== "VERIFIED") throw Object.assign(new Error("The original source PDF hash is not verified."), { code: evidence.sourceHashCode || "SOURCE_HASH_MISMATCH" });
            return { sourceSha256: evidence.sourceHash };
          }
          if (stage === "BUILD_PREVIEW") return { result: { ok: true, source: "preview" }, preview: await operations.buildRecoveryPreview(ctx, user, id) };
        });
        const preview = attempt.results.BUILD_PREVIEW.preview;
        return new Response(preview.bytes, { status: 200, headers: { ...corsHeaders(request), "content-type": "application/pdf", "cache-control": "no-store", "x-irpa-recovery-preview": "non-authoritative", "x-irpa-stage-log": JSON.stringify(attempt.stages) } });
      }
      return json({ ok: false, code: "NOT_FOUND" }, 404, corsHeaders(request));
    } catch (error) {
      const status = Number(error?.status) || 500;
      const body = { ok: false, code: error?.code || "RECOVERY_V2_FAILED", error: safeError(error).message };
      if (error?.attemptKey) body.attemptKey = error.attemptKey;
      if (error?.stages) body.stages = error.stages;
      return json(body, status, corsHeaders(request));
    }
  };
}

export const DOCUMENT_RECOVERY_V2_FLAG = FLAG;
export const DOCUMENT_RECOVERY_V2_STAGE_STATUS = Object.freeze(["PASS", "FAIL", "NOT_CHECKED"]);

import { buildSignedPdf } from "./pdf.mjs";
import { sha256Hex, canonicalJson, HttpError } from "./util.mjs";
import { assessRecoveryEvidence } from "./signatureRecovery.mjs";
import { buildUnarchivedCompletedCopy } from "./courtRecoveryCopy.mjs";
import { resolveEnvelopeFinalisationEnvironment, verifyChain } from "./signing.mjs";

const isOwner=(envelope,user)=>Boolean(user?.uid)&&[
  envelope?.createdBy,envelope?.createdByUid,envelope?.ownerUid,envelope?.senderUid
].includes(user.uid);
const safeError=error=>String(error?.message||error||"Unknown error").slice(0,240);
const fail=(stageCode,error)=>({stageCode,status:"FAIL",errorCode:String(error?.code||error?.name||"RECOVERY_STAGE_FAILED"),message:safeError(error)});
const pass=(stageCode,details={})=>({stageCode,status:"PASS",errorCode:null,message:null,...details});
const notChecked=(stageCode,reason="NOT_CHECKED")=>({stageCode,status:"NOT_CHECKED",errorCode:null,message:reason});
const attemptId=async(envelopeId,operation,sourceHash)=>"recovery-"+(await sha256Hex([envelopeId,operation,sourceHash||"NO_SOURCE_HASH"].join("|"))).slice(0,48);

async function loadOwnerTrialEnvelope(ctx,user,envelopeId){
  if(!user?.uid)throw new HttpError(401,"Authentication required.");
  const envelope=await ctx.meta.get("envelopes",envelopeId);
  if(!envelope)throw new HttpError(404,"Envelope not found.");
  if(!isOwner(envelope,user))throw new HttpError(403,"Only the envelope owner may use document recovery.");
  if(!["TRIAL","STAGING"].includes(String(ctx.env?.IRPA_ENVIRONMENT||"").trim().toUpperCase())||
     String(envelope.dataEnvironment||"").trim().toUpperCase()!=="TRIAL"){
    const error=new HttpError(409,"Document Recovery V2 is restricted to TRIAL runtime and TRIAL envelope data.");
    error.code="RECOVERY_TRIAL_ONLY";
    throw error;
  }
  await resolveEnvelopeFinalisationEnvironment(ctx,envelope);
  return envelope;
}

async function verifyLogRecord(record){
  if(!record||typeof record!=="object")throw Object.assign(new Error("RECOVERY_LOG_READBACK_MISSING"),{code:"RECOVERY_LOG_READBACK_MISSING"});
  const { _v, recordHash, ...payload }=record;
  const actual=await sha256Hex(canonicalJson(payload));
  if(!recordHash||actual!==recordHash)throw Object.assign(new Error("RECOVERY_LOG_HASH_MISMATCH"),{code:"RECOVERY_LOG_HASH_MISMATCH"});
  return true;
}
async function persistLog(ctx,envelopeId,operation,sourceHash,stages,resultCode){
  const id=await attemptId(envelopeId,operation,sourceHash);
  const payload={schema:"IRPA-DOCUMENT-RECOVERY-LOG-1",attemptId:id,envelopeId,operation,sourceHash:sourceHash||null,resultCode,
    stages:stages.map((stage,index)=>({sequence:index+1,...stage}))};
  const record={...payload,recordHash:await sha256Hex(canonicalJson(payload))};
  const existing=await ctx.meta.get("documentRecoveryLogs",id);
  if(existing){await verifyLogRecord(existing);return {attemptId:id,reused:true};}
  try{
    await ctx.meta.create("documentRecoveryLogs",id,record);
    const saved=await ctx.meta.get("documentRecoveryLogs",id);
    await verifyLogRecord(saved);
    return{attemptId:id,reused:false};
  }catch(error){
    const raced=await ctx.meta.get("documentRecoveryLogs",id);
    if(raced){await verifyLogRecord(raced);return{attemptId:id,reused:true};}
    throw error;
  }
}

export async function runDocumentRecoveryV2(ctx,user,operation,envelopeId){
  if(!["diagnose","evidence","completed-copy"].includes(operation))throw new HttpError(400,"Unsupported recovery operation.");
  const stages=[];
  let envelope=null,sourceHash=null;
  try{
    envelope=await loadOwnerTrialEnvelope(ctx,user,envelopeId);
    stages.push(pass("AUTHORIZE"),pass("TRIAL_ENVIRONMENT"),pass("LOAD_ENVELOPE"));
  }catch(error){stages.push(fail("AUTHORIZE_OR_ENVIRONMENT",error));throw error;}
  if(operation==="evidence"){
    let result;
    try{result=await assessRecoveryEvidence(ctx,user,envelopeId,{recordAccess:false});sourceHash=result.sourceHash||null;stages.push(pass("ASSESS_EVIDENCE",{sourceHash}));}
    catch(error){stages.push(fail("ASSESS_EVIDENCE",error));await persistLog(ctx,envelopeId,operation,null,stages,"FAIL");throw error;}
    const log=await persistLog(ctx,envelopeId,operation,null,stages,"PASS");
    return {...result,recoveryAttempt:log};
  }
  if(operation==="completed-copy"){
    sourceHash=String(envelope.completion?.archivePending?.finalHash||"").toLowerCase()||null;
    let result;
    try{result=await buildUnarchivedCompletedCopy(ctx,user,envelopeId);stages.push(pass("LOOKUP_ARCHIVE_PENDING"),pass("VERIFY_PRESERVED_COPY",{sha256:result.hash}));}
    catch(error){stages.push(fail("LOOKUP_OR_VERIFY_PRESERVED_COPY",error));await persistLog(ctx,envelopeId,operation,sourceHash,stages,"FAIL");throw error;}
    const log=await persistLog(ctx,envelopeId,operation,sourceHash,stages,"PASS");
    return {...result,generatedAt:result.generatedAt||"NOT RECORDED",recoveryAttempt:log};
  }

  const report={schema:"IRPA-FINALISATION-DIAGNOSTIC-2",envelopeId:String(envelope.id),status:envelope.status,readOnly:true,
    generatedAt:envelope.finalisationRecord?.generatedAt||envelope.completion?.completedAt||"NOT RECORDED",
    timezone:"East Africa Time (UTC+3)",steps:[],fieldChecks:[],
    summary:{passed:0,failed:0,notChecked:0,firstFailedStage:null}};
  const storedStages=envelope.finalisationRecord?.stages;
  const stageRecorded=storedStages&&typeof storedStages==="object"&&Object.keys(storedStages).length>0;
  report.steps.push(stageRecorded?pass("FINALISATION_STAGE_RECORD"):fail("FINALISATION_STAGE_RECORD",Object.assign(new Error("FINALISATION_STAGE_NOT_RECORDED"),{code:"FINALISATION_STAGE_NOT_RECORDED"})));
  stages.push(stageRecorded?pass("VERIFY_FINALISATION_STAGE"):fail("VERIFY_FINALISATION_STAGE",Object.assign(new Error("FINALISATION_STAGE_NOT_RECORDED"),{code:"FINALISATION_STAGE_NOT_RECORDED"})));
  const auditValid=await verifyChain(Array.isArray(envelope.events)?envelope.events:[]);
  report.steps.push(auditValid?pass("AUDIT_CHAIN"):fail("AUDIT_CHAIN",new Error("AUDIT_CHAIN_HASH_MISMATCH")));
  stages.push(auditValid?pass("VERIFY_AUDIT_CHAIN"):fail("VERIFY_AUDIT_CHAIN",new Error("AUDIT_CHAIN_HASH_MISMATCH")));
  const fields=(Array.isArray(envelope.fields)?envelope.fields:[]).filter(field=>[1,3].includes(Number(field?.page)));
  report.fieldChecks=fields.map(field=>({page:Number(field.page),fieldId:String(field.fieldId||"UNKNOWN_FIELD").slice(0,100),
    type:String(field.type||"Unknown"),rotation:Number(field.rotation||0),
    position:{x:Number(field.x),y:Number(field.y),width:Number(field.width),height:Number(field.height)},
    status:["Signature","Initials","Date","Name","Title","Text","Number","Comment","Remarks","Checkbox"].includes(field.type)&&[0,90,180,270].includes(Number(field.rotation||0))&&[field.x,field.y,field.width,field.height].every(value=>Number.isFinite(Number(value)))?"PASS":"FAIL"}));
  let document=null,bytes=null,finalBytes=null;
  try{
    if(!["CompletionFailed","Completing","Completed"].includes(envelope.status))throw new Error("Envelope status is not eligible for finalisation diagnosis.");
    document=await ctx.meta.get("documents",envelope.documentId);
    if(!document?.primaryStorageId)throw new Error("The original PDF storage reference is missing.");
    bytes=await ctx.storage.get(document.primaryStorageId);
    if(!(bytes instanceof Uint8Array)||!bytes.length)throw new Error("The original PDF is unavailable.");
    sourceHash=await sha256Hex(bytes);
    const expected=String(envelope.documentHash||document.sha256||document.hash||"").toLowerCase();
    if(expected&&sourceHash!==expected)throw Object.assign(new Error("The source PDF hash does not match its recorded value."),{code:"SOURCE_HASH_MISMATCH"});
    report.steps.push(pass("SOURCE_HASH",{sha256:sourceHash}));
    stages.push(pass("VERIFY_SOURCE",{sha256:sourceHash}));
  }catch(error){report.steps.push(fail("SOURCE_HASH",error));stages.push(fail("VERIFY_SOURCE",error));}
  if(bytes&&sourceHash&&report.steps.find(step=>step.stageCode==="SOURCE_HASH")?.status==="PASS"){
    try{
      const recordedCompletedAt=envelope.completion?.completedAt||envelope.finalisationRecord?.completedAt||"NOT RECORDED";
      finalBytes=await buildSignedPdf(bytes,{envelopeId:envelope.id,documentId:envelope.documentId,title:envelope.title,
        originalHash:envelope.documentHash||sourceHash,chainHead:envelope.events?.at(-1)?.hash||"GENESIS",
        events:envelope.events||[],completedAt:recordedCompletedAt,
        signers:(envelope.signers||[]).map(s=>({id:s.id,uid:s.uid,name:s.name,email:s.email,signedAt:s.signedAt,ip:s.ip,
          signatureType:s.signatureType,signatureValue:s.signatureValue,fieldValues:s.fieldValues||{},
          signerDeclarations:s.signerDeclarations||{},signerNameMatch:s.signerNameMatch||null,
          declarationDiscrepancy:s.declarationDiscrepancy||null})),fields:envelope.fields||[]});
      report.steps.push(pass("PDF_BUILD",{byteLength:finalBytes.byteLength,completedAt:recordedCompletedAt}));
      const outputHash=await sha256Hex(finalBytes);
      report.steps.push(pass("HASH",{byteLength:finalBytes.byteLength,sha256:outputHash}));
      stages.push(pass("BUILD_AND_HASH_OUTPUT",{sha256:outputHash}));
    }catch(error){report.steps.push(fail("PDF_BUILD",error),notChecked("HASH","PDF_BUILD_FAILED"));stages.push(fail("BUILD_AND_HASH_OUTPUT",error));}
  }else{
    report.steps.push(notChecked("PDF_BUILD","SOURCE_HASH_NOT_VERIFIED"),notChecked("HASH","SOURCE_HASH_NOT_VERIFIED"));
    stages.push(notChecked("BUILD_AND_HASH_OUTPUT","SOURCE_HASH_NOT_VERIFIED"));
  }
  report.steps.push(notChecked("CERTIFICATE","CRYPTOGRAPHIC_EVIDENCE_NOT_CREATED_OR_CHECKED"),
    notChecked("ARCHIVE","NO_ARCHIVE_WRITE_OR_PERMISSION_PROBE_PERFORMED"),
    notChecked("DISTRIBUTION","NO_EMAIL_SENT_OR_TRANSPORT_PROBED"));
  stages.push(notChecked("CRYPTOGRAPHIC_EVIDENCE"),notChecked("ARCHIVE"),notChecked("DISTRIBUTION"));
  report.summary.passed=report.steps.filter(step=>step.status==="PASS").length;
  report.summary.failed=report.steps.filter(step=>step.status==="FAIL").length;
  report.summary.notChecked=report.steps.filter(step=>step.status==="NOT_CHECKED").length;
  report.summary.firstFailedStage=report.steps.find(step=>step.status==="FAIL")?.stageCode||null;
  const log=await persistLog(ctx,envelopeId,operation,sourceHash,stages,report.summary.failed?"FAIL":"PASS");
  report.recoveryAttempt=log;
  return report;
}
main
