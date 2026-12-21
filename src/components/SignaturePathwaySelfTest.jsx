import React, { useEffect, useRef, useState } from "react";
import { getIdToken } from "firebase/auth";
import { getGoogleDriveGatewayUrl } from "../firebase/gatewayUrl";
import {
  collection as firestoreCollection,
  doc,
  documentId as firestoreDocumentId,
  getDoc as firestoreGetDoc,
  getDocs as firestoreGetDocs,
  limit as firestoreLimit,
  orderBy as firestoreOrderBy,
  query as firestoreQuery,
  startAfter as firestoreStartAfter
} from "firebase/firestore";
import { runSignatureFirestore } from "../firebase/signatureFirestoreDiagnostics.js";
import { auth, db } from "../firebase/config";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker&inline";
import { renderPdfPageToCanvas } from "../utils/pdfPageRendering.mjs";
import {
  SELF_TEST_DOCUMENT_TIMEOUT_MS,
  SELF_TEST_DOWNLOAD_MAX_BASE64_CHARS,
  SELF_TEST_JSON_MAX_CHARS,
  SELF_TEST_PAGE_SIZE,
  SELF_TEST_PAGE_TIMEOUT_MS,
  decodeSelfTestPdfBase64,
  makeSelfTestFailureResult,
  normalizeSelfTestReconcileResponse,
  safeSelfTestError
} from "../utils/signatureSelfTestSafety.mjs";

pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();


const collection=(...args)=>runSignatureFirestore({operation:"collection",collectionPath:String(args[1]||"unknown"),screen:"Signature Pathway Self-Test",userType:"logged-in administrator"},()=>firestoreCollection(...args));
const getDoc=ref=>runSignatureFirestore({operation:"getDoc",target:ref,screen:"Signature Pathway Self-Test",userType:"logged-in administrator"},()=>firestoreGetDoc(ref));
const getDocs=ref=>runSignatureFirestore({operation:"getDocs",target:ref,screen:"Signature Pathway Self-Test",userType:"logged-in administrator"},()=>firestoreGetDocs(ref));

async function readSelfTestResponseText(response, maxChars) {
  if (!response.body?.getReader) {
    const fallbackText = await response.text();
    if (fallbackText.length > maxChars) throw new Error("Gateway response exceeded the self-test response-size limit.");
    return fallbackText;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let result = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value?.byteLength || 0;
      if (bytes > maxChars) {
        await reader.cancel("self-test response limit exceeded");
        throw new Error("Gateway response exceeded the self-test response-size limit.");
      }
      result += decoder.decode(value, { stream: true });
      if (result.length > maxChars) {
        await reader.cancel("self-test response limit exceeded");
        throw new Error("Gateway response exceeded the self-test response-size limit.");
      }
    }
    result += decoder.decode();
    return result;
  } catch (failure) {
    try { await reader.cancel(); } catch {}
    throw failure;
  } finally {
    reader.releaseLock?.();
  }
}

async function selfTestGatewayPost(path, payload, { signal, maxResponseChars = SELF_TEST_JSON_MAX_CHARS } = {}) {
  const gateway = getGoogleDriveGatewayUrl();
  if (!gateway) throw new Error("Google Drive gateway is not configured.");
  if (!auth.currentUser) throw new Error("Authentication is required.");
  if (signal?.aborted) throw signal.reason || new DOMException("Diagnostic cancelled.", "AbortError");
  const token = await getIdToken(auth.currentUser);
  const response = await fetch(gateway + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    cache: "no-store",
    signal
  });
  if (response.redirected) throw new Error("Gateway redirects are not followed by the self-test.");
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > maxResponseChars) throw new Error("Gateway response exceeded the self-test response-size limit.");
  const responseText = await readSelfTestResponseText(response, maxResponseChars);
  let data;
  try { data = JSON.parse(responseText); }
  catch { throw new Error("Gateway returned a non-JSON self-test response."); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Gateway returned an invalid self-test response shape.");
  if (!response.ok || data.ok === false) {
    const error = new Error("Gateway request failed.");
    error.httpStatus = response.status;
    error.code = String(data.code || "");
    throw error;
  }
  return data;
}

async function selfTestReconcileDocument(document, { signal } = {}) {
  const documentId = String(document.documentId || document.id || "");
  return selfTestGatewayPost("/api/signature-pathway/reconcile", {
    dryRun: true,
    autoDiscover: false,
    documents: [{
      documentId,
      fileId: String(document.fileId || document.driveFileId || document.archiveFileId || document.governanceArchiveFileId || document.sourceFileId || "")
    }]
  }, { signal });
}

async function selfTestDownloadControlledDocument(fileId, documentId, { signal } = {}) {
  if (!fileId || !documentId) throw new Error("Controlled document file ID or canonical Firestore document ID is missing.");
  const result = await selfTestGatewayPost("/api/download", { fileId, documentId }, {
    signal,
    maxResponseChars: SELF_TEST_DOWNLOAD_MAX_BASE64_CHARS + 12000
  });
  return decodeSelfTestPdfBase64(result.base64);
}

function abortError(message = "The self-test was cancelled.") {
  return new DOMException(message, "AbortError");
}

function awaitSelfTestTask(task, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason || abortError());
  return Promise.race([
    Promise.resolve(task),
    new Promise((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason || abortError()), { once: true });
    })
  ]);
}

async function runSelfTestDocumentWithinLimit(item, pageSignal, diagnose) {
  const controller = new AbortController();
  let timer = null;
  const abortFromPage = () => controller.abort(pageSignal.reason || abortError());
  if (pageSignal.aborted) abortFromPage();
  else pageSignal.addEventListener("abort", abortFromPage, { once: true });
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      const failure = new Error("This document exceeded the 15-second diagnostic limit.");
      failure.code = "SELF_TEST_DOCUMENT_TIMEOUT";
      controller.abort(failure);
      reject(failure);
    }, SELF_TEST_DOCUMENT_TIMEOUT_MS);
  });
  const cancelled = new Promise((resolve, reject) => {
    if (controller.signal.aborted) reject(controller.signal.reason || abortError());
    else controller.signal.addEventListener("abort", () => reject(controller.signal.reason || abortError()), { once: true });
  });
  try {
    return await Promise.race([diagnose(item, controller.signal), timeout, cancelled]);
  } finally {
    if (timer) clearTimeout(timer);
    pageSignal.removeEventListener("abort", abortFromPage);
    if (!controller.signal.aborted) controller.abort(abortError("Document diagnostic completed."));
  }
}

async function diagnoseOneControlledDocument(item, signal) {
  const response = await selfTestReconcileDocument(item, { signal });
  const result = normalizeSelfTestReconcileResponse(response, item.documentId);
  if (result.classification === "SIZE_LIMIT") {
    return { ...result, pdfPageCheck: { status: "NOT RUN", pageCount: result.pdfPageCount, pages: [], lastPageFlag: "NOT CHECKED: file exceeds the self-test download limit." } };
  }
  const fileId = result.fileId || driveFileId(item);
  if (!fileId) throw new Error("The controlled document has no verified Drive file reference.");
  const bytes = await selfTestDownloadControlledDocument(fileId, item.documentId, { signal });
  if (signal.aborted) throw signal.reason || abortError();

  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  let pdf = null;
  const destroyLoadingTask = () => { void loadingTask.destroy().catch(() => {}); };
  signal.addEventListener("abort", destroyLoadingTask, { once: true });
  const canvas = document.createElement("canvas");
  try {
    pdf = await loadingTask.promise;
    if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1) throw new Error("PDF contains no readable pages.");
    const metrics = await renderPdfPageToCanvas(pdf, 1, canvas, {
      maxWidth: 560,
      maxPixels: 1_500_000,
      maxSide: 2048,
      signal
    });
    return {
      ...result,
      pdfPageCheck: {
        status: "PASS",
        pageCount: pdf.numPages,
        pages: [{
          pageNumber: 1,
          textCharacters: metrics.textCharacters,
          nonBlankPixelRatio: metrics.nonBlankPixelRatio,
          rendered: true,
          error: null
        }],
        firstPageOnly: true,
        lastPageFlag: "NOT CHECKED: resource-safe self-test renders page 1 only."
      }
    };
  } catch (failure) {
    if (signal.aborted) throw signal.reason || failure;
    return {
      ...result,
      pdfPageCheck: {
        status: "FAIL",
        pageCount: Number.isInteger(pdf?.numPages) ? pdf.numPages : 0,
        pages: [],
        firstPageOnly: true,
        lastPageFlag: "First-page render failed: " + safeSelfTestError(failure),
        error: { name: String(failure?.name || "Error").slice(0, 80), message: safeSelfTestError(failure) }
      }
    };
  } finally {
    signal.removeEventListener("abort", destroyLoadingTask);
    canvas.width = 1;
    canvas.height = 1;
    try {
      if (pdf) await pdf.destroy();
      else await loadingTask.destroy();
    } catch {}
  }
}

function driveFileId(record = {}) {
  return String(record.fileId || record.driveFileId || record.sourceFileId || record.archiveFileId || record.governanceArchiveFileId || record.primaryArchiveFileId || "").trim();
}

export function classifySelfTestRecord(item = {}) {
  return String(item.documentId || item.id || "").startsWith("communicationWebsiteEdits")
    ? "NON_FILE_RECORD"
    : "CONTROLLED_DOCUMENT";
}

export function summarizeSelfTestResults(rows = []) {
  const nonFileRecords = rows.filter(row => row.classification === "NON_FILE_RECORD").length;
  const documents = rows.filter(row => row.classification !== "NON_FILE_RECORD");
  const documentsUnreadable = documents.filter(row => row.checks?.some(check => check.status === "FAIL")).length;
  const documentsNotRun = documents.filter(row => row.checks?.some(check => check.status === "NOT RUN")).length;
  return {
    documentsReadable: Math.max(0, documents.length - documentsUnreadable - documentsNotRun),
    documentsUnreadable,
    documentsNotRun,
    nonFileRecords
  };
}

function diagnosticRow(item, result) {
  if (classifySelfTestRecord(item) === "NON_FILE_RECORD") {
    return {
      documentId: item.documentId,
      title: item.title || item.fileName || item.reference || item.documentId,
      classification: "NON_FILE_RECORD",
      status: "NOT A DOCUMENT",
      checks: [],
      diagnostic: null
    };
  }
  if (!result || result.classification === "NOT_RUN") {
    return {
      documentId: item.documentId,
      title: item.title || item.fileName || item.reference || item.documentId,
      classification: "NOT_RUN",
      status: "NOT RUN",
      checks: [{ name: "Self-test", status: "NOT RUN", reason: safeSelfTestError(result?.reason || "This document was not checked during the current run.") }],
      diagnostic: null
    };
  }
  const detail = [
    "Classification: " + (result.classification || result.status || "UNKNOWN"),
    "Exact failing step: " + (result.step || "(none)"),
    "HTTP status: " + (result.httpStatus ?? "(none)"),
    "Drive error reason: " + (result.driveErrorReason || "(none)"),
    "Drive mimeType: " + (result.mimeType || "(not returned)"),
    "Drive size: " + (result.driveSize ?? "(not returned)") + " bytes; stored size: " + (result.storedSize ?? "(not recorded)") + " bytes",
    "Stored SHA-256: " + (result.storedSha256 || "(not recorded)"),
    "Computed SHA-256: " + (result.computedSha256 || "(not computed)"),
    "Trashed: " + (result.trashed == null ? "(not returned)" : String(result.trashed)),
    "Parents: " + (Array.isArray(result.parents) ? result.parents.join(", ") : "(not returned)"),
    "Drive created: " + (result.createdTime || "(not returned)"),
    "Uploaded by: " + (result.uploadedBy || "(not recorded)"),
    "Uploaded at: " + (result.uploadedAt || "(not recorded)"),
    "PDF parses: " + (result.pdfParses == null ? "(not checked)" : String(result.pdfParses)),
    "PDF pages: " + (result.pdfPageCount ?? "(not parsed)") + "; stored page count: " + (result.storedPageCount ?? "(not recorded)"),
    result.pageCountComparison || "",
    "PDF page check: " + (result.pdfPageCheck?.status || "NOT RUN"),
    "PDF page count: " + (result.pdfPageCheck?.pageCount ?? "(not parsed)"),
    ...(result.pdfPageCheck?.pages || []).map(page => "Page " + page.pageNumber + ": " + page.textCharacters + " text characters; non-blank pixel ratio " + (page.nonBlankPixelRatio ?? "unavailable") + "; render " + (page.rendered ? "PASS" : "FAIL") + (page.error ? "; error " + page.error.name + ": " + page.error.message : "")),
    "Last-page check: " + (result.pdfPageCheck?.lastPageFlag || "NOT RUN"),
    "Drive description.documentId: " + (result.previousDescriptionDocumentId || "(not checked)"),
    "Reason: " + (result.reason || "(no reason returned)")
  ].filter(Boolean).join("\n");
  return {
    documentId: item.documentId,
    title: result.title || item.title || item.fileName || item.reference || item.documentId,
    checks: [{
      name: (result.status || "unreadable") + " · " + (result.fileId || driveFileId(item) || "no file ID"),
      status: result.status === "match" ? "PASS" : result.status === "mismatch" ? "NEEDS REVIEW" : "FAIL",
      reason: "Firestore ID: " + item.documentId + "; file ID: " + (result.fileId || driveFileId(item) || "(none)") + "\n" + detail
    }, {
      name: "PDF page check",
      status: result.pdfPageCheck?.status === "PASS" ? "PASS" : "FAIL",
      reason: result.pdfPageCheck ? "Page count: " + result.pdfPageCheck.pageCount + "\n" + (result.pdfPageCheck.pages || []).map(page => "Page " + page.pageNumber + ": " + page.textCharacters + " text characters; non-blank pixel ratio " + (page.nonBlankPixelRatio ?? "unavailable") + "; " + (page.rendered ? "render PASS" : "render FAIL") + (page.error ? " — " + page.error.name + ": " + page.error.message : "")).join("\n") + "\nLast page: " + result.pdfPageCheck.lastPageFlag : "PDF page check did not complete."
    }],
    diagnostic: result
  };
}

export default function SignaturePathwaySelfTest() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Ready. Run the test to inspect registered controlled documents.");
  const [results, setResults] = useState([]);
  const [progress, setProgress] = useState({ completed: 0, total: 0, active: 0 });
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [discoveryProgress, setDiscoveryProgress] = useState("");
  const [discovery, setDiscovery] = useState(null);
  const [discoveryError, setDiscoveryError] = useState("");
  const [driveHealth, setDriveHealth] = useState({ statusClass: "not_run", classification: "not_run" });
  const [pageNumber, setPageNumber] = useState(1);
  const [pageStartAfter, setPageStartAfter] = useState(null);
  const [pageEndCursor, setPageEndCursor] = useState(null);
  const [hasMoreDocuments, setHasMoreDocuments] = useState(false);
  const selfTestControllerRef = useRef(null);

  useEffect(() => () => {
    selfTestControllerRef.current?.abort(abortError());
  }, []);

  function cancelSelfTest() {
    selfTestControllerRef.current?.abort(abortError("Cancellation requested by the administrator."));
    setMessage("Cancellation requested. The active Gateway request or PDF render is being stopped; unstarted documents will remain marked NOT RUN.");
  }

  async function requireAdministrator() {
    const user = auth.currentUser;
    if (!user?.uid) throw new Error("STEP administrator check failed: sign in first.");
    if (String(user.email || "").trim().toLowerCase() === "irpa2412@gmail.com") return;
    const admin = await getDoc(doc(db, "adminProfiles", user.uid));
    if (!admin.exists() || admin.data()?.active !== true) throw new Error("STEP administrator check failed: active administrator access is required.");
  }

  async function emergencyStorageRequest(payload) {
    const gateway = getGoogleDriveGatewayUrl();
    if (!gateway) throw new Error("Google Drive gateway is not configured.");
    if (!auth.currentUser) throw new Error("Authentication is required.");
    const token = await getIdToken(auth.currentUser);
    const response = await fetch(gateway + "/api/signature-pathway/emergency-storage", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) throw new Error(data.error || "Emergency-storage discovery request failed (HTTP " + response.status + ").");
    return data;
  }

  async function findEmergencyStorage() {
    setDiscoveryBusy(true);
    setDiscovery(null);
    setDiscoveryError("");
    setDiscoveryProgress("Listing root Firestore collections…");
    const runId = window.crypto?.randomUUID ? window.crypto.randomUUID() : "emergency-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    const scannedCollectionIds = [];
    const hits = [];
    let authorized = false;
    let completed = false;
    let auditTime = null;
    let blobInspections = [];
    try {
      await requireAdministrator();
      authorized = true;
      const collectionIds = [];
      let rootCursor = null;
      do {
        const page = await emergencyStorageRequest({ action: "collections", pageToken: rootCursor });
        collectionIds.push(...(page.collectionIds || []));
        rootCursor = page.nextPageToken || null;
      } while (rootCursor);
      const uniqueCollectionIds = [...new Set(collectionIds)];
      for (let index = 0; index < uniqueCollectionIds.length; index += 1) {
        const collectionId = uniqueCollectionIds[index];
        setDiscoveryProgress("Collection " + (index + 1) + " of " + uniqueCollectionIds.length + ": " + collectionId);
        let cursor = null;
        do {
          const page = await emergencyStorageRequest({ action: "scan", collectionId, pageToken: cursor });
          hits.push(...(page.hits || []));
          cursor = page.nextPageToken || null;
        } while (cursor);
        scannedCollectionIds.push(collectionId);
      }
      for (let index = 0; index < hits.length; index += 1) {
        const hit = hits[index];
        setDiscoveryProgress("Record " + (index + 1) + " of " + hits.length + ": inspecting one emergency blob");
        const detail = await emergencyStorageRequest({ action: "inspectBlob", collectionPath: hit.collectionPath, documentId: hit.documentId });
        blobInspections.push(detail);
      }
      completed = true;
      setDiscoveryProgress("Record " + hits.length + " of " + hits.length + " inspected.");
    } catch (error) {
      setDiscoveryError(error?.message || "Emergency-storage discovery failed.");
    } finally {
      if (authorized) {
        try {
          const audit = await emergencyStorageRequest({
            action: "audit", runId, hitCount: hits.length,
            collectionCount: scannedCollectionIds.length, scannedCollectionIds, completed
          });
          auditTime = audit.auditTime || null;
        } catch (error) {
          setDiscoveryError(previous => [previous, "Audit event could not be confirmed: " + (error?.message || "unknown error")].filter(Boolean).join(" "));
        }
      }
      setDiscovery({ hits, scannedCollectionIds, collectionCount: scannedCollectionIds.length, auditTime, completed, blobInspections });
      setDiscoveryProgress(completed
        ? "Discovery complete. " + scannedCollectionIds.length + " collections scanned; " + hits.length + " hit(s)."
        : "Scan incomplete. " + scannedCollectionIds.length + " collection(s) completed; no negative conclusion can be drawn.");
      setDiscoveryBusy(false);
    }
  }

  function copyEmergencyStorageReport() {
    if (!discovery) return;
    const lines = discovery.hits.length
      ? discovery.hits.map(hit => [
          "Collection path: " + hit.collectionPath,
          "Document ID: " + hit.documentId,
          "Fields: " + hit.fields.map(field => field.name + " (" + field.type + ", " + field.sizeBytes + " bytes)").join("; "),
          "Bytes field: " + (hit.hasBytesField ? "yes" : "no"),
          "Base64 field: " + (hit.hasBase64Field ? "yes" : "no"),
          "Chunks field: " + (hit.hasChunksField ? "yes" : "no"),
          "Chunk count: " + hit.chunkCount
        ].join("\n")).join("\n\n") + "\n\nBlob measurements: " + JSON.stringify(discovery.blobInspections || [])
      : (discovery.completed ? "no emergency storage found in " + discovery.collectionCount + " collections scanned" : "Scan incomplete; no conclusion about emergency storage can be drawn") + "\nCollections scanned: " + discovery.scannedCollectionIds.join(", ");
    const report = "Emergency storage discovery report\n" + lines + "\n\nAudit time: " + (discovery.auditTime || "not returned");
    navigator.clipboard.writeText(report).then(() => setDiscoveryProgress("Emergency-storage report copied to clipboard.")).catch(error => setDiscoveryError("Copy failed: " + (error?.message || "Clipboard access unavailable.")));
  }

  async function checkDriveHealth() {
    setDriveHealth({ statusClass: "checking", classification: "checking" });
    try {
      await requireAdministrator();
      const gateway = getGoogleDriveGatewayUrl();
      if (!gateway || !auth.currentUser) throw new Error("Gateway unavailable");
      const token = await getIdToken(auth.currentUser);
      const response = await fetch(gateway + "/api/signature-pathway/drive-health", {
        method: "GET",
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        cache: "no-store",
        redirect: "error"
      });
      const data = await response.json().catch(() => ({}));
      setDriveHealth({
        statusClass: String(data.statusClass || (response.ok ? "ok" : "error")),
        classification: String(data.classification || "unknown")
      });
    } catch {
      setDriveHealth({ statusClass: "error", classification: "gateway_redirect_blocked_or_network_or_authentication" });
    }
  }

  async function reconcile(options = {}) {
    const startAfter = Object.prototype.hasOwnProperty.call(options, "startAfter") ? options.startAfter : pageStartAfter;
    const targetPage = Number(options.targetPage || pageNumber || 1);
    const controller = new AbortController();
    selfTestControllerRef.current = controller;
    const pageTimeout = setTimeout(() => {
      const failure = new Error("The page reached its 60-second self-test limit.");
      failure.code = "SELF_TEST_PAGE_TIMEOUT";
      controller.abort(failure);
    }, SELF_TEST_PAGE_TIMEOUT_MS);

    setBusy(true);
    setResults([]);
    setProgress({ completed: 0, total: 0, active: 0 });
    setMessage("Read-only diagnostic: loading at most 20 controlled-document records, then checking one document at a time. Each document is limited to 15 seconds and the page to 60 seconds. Only PDF page 1 is rendered at reduced scale. No changes will be made.");
    try {
      await awaitSelfTestTask(requireAdministrator(), controller.signal);
      const constraints = [
        firestoreOrderBy(firestoreDocumentId()),
        firestoreLimit(SELF_TEST_PAGE_SIZE)
      ];
      if (startAfter) constraints.push(firestoreStartAfter(startAfter));
      const snapshot = await awaitSelfTestTask(getDocs(firestoreQuery(collection(db, "documents"), ...constraints)), controller.signal);
      if (controller.signal.aborted) throw controller.signal.reason || abortError();

      const rows = snapshot.docs.map(item => ({ documentId: item.id, ...item.data() }));
      const documentRows = rows.filter(item => classifySelfTestRecord(item) !== "NON_FILE_RECORD");
      const endCursor = snapshot.docs.length ? snapshot.docs[snapshot.docs.length - 1] : startAfter;
      setPageStartAfter(startAfter || null);
      setPageEndCursor(endCursor || null);
      setPageNumber(targetPage);
      setHasMoreDocuments(snapshot.docs.length === SELF_TEST_PAGE_SIZE);
      setProgress({ completed: 0, total: documentRows.length, active: 0 });

      const documentResults = new Map();
      let completed = 0;
      let cancelled = false;
      let stopReason = "";

      for (let index = 0; index < documentRows.length; index += 1) {
        const item = documentRows[index];
        if (controller.signal.aborted) {
          cancelled = true;
          stopReason = safeSelfTestError(controller.signal.reason);
          break;
        }
        setProgress({ completed, total: documentRows.length, active: 1 });
        try {
          const result = await runSelfTestDocumentWithinLimit(
            item,
            controller.signal,
            (selected, signal) => diagnoseOneControlledDocument(selected, signal)
          );
          documentResults.set(item.documentId, result);
        } catch (failure) {
          if (controller.signal.aborted) {
            cancelled = true;
            stopReason = safeSelfTestError(controller.signal.reason || failure);
            break;
          }
          documentResults.set(item.documentId, makeSelfTestFailureResult(item, failure));
        }
        completed += 1;
        setProgress({ completed, total: documentRows.length, active: 0 });
      }

      if (cancelled) {
        for (const item of documentRows) {
          if (!documentResults.has(item.documentId)) {
            documentResults.set(item.documentId, {
              documentId: item.documentId,
              title: item.title || item.fileName || item.reference || item.documentId,
              classification: "NOT_RUN",
              status: "NOT RUN",
              reason: stopReason || "The current page ended before this document was checked."
            });
          }
        }
      }

      const output = rows.map(item => diagnosticRow(item, documentResults.get(item.documentId)));
      setResults(output);
      const totals = summarizeSelfTestResults(output);
      const review = output.filter(row => row.classification !== "NON_FILE_RECORD" && row.checks[0]?.status === "NEEDS REVIEW" && !row.checks.some(check => check.status === "FAIL")).length;
      const prefix = "Page " + targetPage + " read-only diagnostics";
      if (cancelled) {
        setMessage(prefix + " stopped. " + completed + " of " + documentRows.length + " document(s) checked; " +
          totals.documentsReadable + " readable, " + totals.documentsUnreadable + " unreadable, " +
          (totals.documentsNotRun || 0) + " not run, " + totals.nonFileRecords + " non-file record(s). " +
          "Use Run Self-Test again to retry this same page. No metadata or document was changed.");
      } else {
        setMessage(prefix + " completed. " + documentRows.length + " document(s) checked sequentially; " +
          totals.documentsReadable + " readable, " + totals.documentsUnreadable + " unreadable, " +
          (totals.documentsNotRun || 0) + " not run, " + totals.nonFileRecords + " non-file record(s)" +
          (review ? "; " + review + " need review" : "") +
          ". Page size " + SELF_TEST_PAGE_SIZE + "; PDF page 1 only; no metadata or document was changed.");
      }
    } catch (failure) {
      const reason = safeSelfTestError(failure, "The read-only self-test could not complete. Sensitive response details were suppressed.");
      setMessage("Read-only diagnostic failed: " + reason + " No success is assumed and no metadata or document was changed.");
    } finally {
      clearTimeout(pageTimeout);
      if (selfTestControllerRef.current === controller) selfTestControllerRef.current = null;
      setBusy(false);
      setProgress(previous => ({ ...previous, active: 0 }));
    }
  }

  function runNextSelfTestPage() {
    if (!pageEndCursor || !hasMoreDocuments || busy) return;
    void reconcile({ startAfter: pageEndCursor, targetPage: pageNumber + 1 });
  }

  return <section className="panel">
    <div className="panel-heading"><div><span className="eyebrow">ADMINISTRATOR DIAGNOSTICS</span><h2>Signature Pathway Self-Test</h2><p className="panel-description">Read-only inspection of up to 20 registered controlled-document records per page: Drive metadata, controlled-route download, SHA-256, byte size and PDF page count. Documents are checked sequentially with a 15-second per-document limit and a 60-second page limit; only PDF page 1 is rendered at reduced scale. No document, Drive file or Firestore record is repaired or changed.</p></div></div>
    <div className="panel" style={{padding:12,marginBottom:14}}>
      <div><strong>Google Drive token refresh health</strong><p className="panel-description">Read-only administrator check through the existing Gateway. Only status class and error classification are displayed; no token or credential details are returned.</p><div role="status">Status: {driveHealth.statusClass} · Classification: {driveHealth.classification}</div></div>
      <button type="button" onClick={checkDriveHealth} disabled={busy}>Check Drive refresh</button>
    </div>
    <div className="panel" style={{padding:12,marginBottom:14}}>
      <div><strong>Find emergency storage</strong><p className="panel-description">Administrator-only inspection of one emergency blob per Worker request. Chunk payloads are reconstructed in Worker memory only; responses contain metadata and measurements, never file bytes.</p></div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <button type="button" onClick={findEmergencyStorage} disabled={discoveryBusy}>{discoveryBusy ? "Scanning…" : "Find emergency storage"}</button>
        <button type="button" className="secondary-button" onClick={copyEmergencyStorageReport} disabled={!discovery}>Copy Report</button>
      </div>
      {discoveryProgress && <p role="status" aria-live="polite" style={{margin:"10px 0 0",fontSize:13}}>{discoveryProgress}</p>}
      {discoveryError && <div className="auth-message" role="alert" style={{marginTop:8}}>{discoveryError}</div>}
      {discovery && (discovery.hits.length ? <div style={{overflowX:"auto",marginTop:12}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr><th style={{textAlign:"left",padding:7}}>Collection path</th><th style={{textAlign:"left",padding:7}}>Document ID</th><th style={{textAlign:"left",padding:7}}>Field metadata</th><th style={{textAlign:"left",padding:7}}>Bytes / Base64 / Chunks</th></tr></thead>
          <tbody>{discovery.hits.map((hit,index)=><tr key={hit.collectionPath + "/" + hit.documentId + index}>
            <td style={{padding:7,verticalAlign:"top",overflowWrap:"anywhere"}}>{hit.collectionPath}</td>
            <td style={{padding:7,verticalAlign:"top",overflowWrap:"anywhere"}}>{hit.documentId}</td>
            <td style={{padding:7,verticalAlign:"top"}}>{hit.fields.map((field,i)=><div key={field.name + i}>{field.name} · {field.type} · {field.sizeBytes} bytes</div>)}</td>
            <td style={{padding:7,verticalAlign:"top"}}>Bytes: {hit.hasBytesField ? "yes" : "no"}<br/>Base64: {hit.hasBase64Field ? "yes" : "no"}<br/>Chunks: {hit.hasChunksField ? "yes" : "no"} · count {hit.chunkCount}</td>
          </tr>)}</tbody>
        </table>
      </div> : <div style={{marginTop:10}}>
        <strong>{discovery.completed ? "no emergency storage found in " + discovery.collectionCount + " collections scanned" : "Scan incomplete; no conclusion about emergency storage can be drawn"}</strong>
        <div style={{fontSize:13,marginTop:5}}>Collections scanned: {discovery.scannedCollectionIds.length ? discovery.scannedCollectionIds.join(", ") : "(none)"}</div>
      </div>)}
      {discovery.blobInspections?.length > 0 && <div style={{overflowX:"auto",marginTop:12}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr><th style={{textAlign:"left",padding:7}}>Blob record</th><th style={{textAlign:"left",padding:7}}>Subcollection</th><th style={{textAlign:"left",padding:7}}>Chunks / indexes</th><th style={{textAlign:"left",padding:7}}>Reconstruction measurements</th></tr></thead>
          <tbody>{discovery.blobInspections.flatMap(record => (record.subcollections || []).map(sub => <tr key={record.documentId + "/" + sub.collectionId}>
            <td style={{padding:7,verticalAlign:"top"}}>{record.documentId}</td>
            <td style={{padding:7,verticalAlign:"top"}}>{sub.collectionId}</td>
            <td style={{padding:7,verticalAlign:"top"}}>{sub.chunkDocumentCount} · contiguous: {sub.indexesContiguous ? "yes" : "no"} · parent totalChunks: {sub.totalChunksParent ?? "not set"}</td>
            <td style={{padding:7,verticalAlign:"top"}}>{sub.byteLength} bytes · PDF: {sub.startsWithPdfHeader ? "yes" : "no"} · SHA-256: {sub.sha256} · pages: {sub.pdfPageCount ?? "not parsed"} · parent size match: {sub.parentSizeMatches === null ? "unknown" : sub.parentSizeMatches ? "yes" : "no"}</td>
          </tr>))}</tbody>
        </table>
      </div>}
    </div>
    <div aria-label="Self-test totals" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,marginBottom:14}}>
      <div className="panel" style={{padding:10}}><strong>{summarizeSelfTestResults(results).documentsReadable}</strong><div className="muted" style={{fontSize:12}}>Documents readable</div></div>
      <div className="panel" style={{padding:10}}><strong>{summarizeSelfTestResults(results).documentsUnreadable}</strong><div className="muted" style={{fontSize:12}}>Documents unreadable</div></div>
      <div className="panel" style={{padding:10}}><strong>{summarizeSelfTestResults(results).documentsNotRun || 0}</strong><div className="muted" style={{fontSize:12}}>Documents not run</div></div>
      <div className="panel" style={{padding:10}}><strong>{summarizeSelfTestResults(results).nonFileRecords}</strong><div className="muted" style={{fontSize:12}}>Non-file records</div></div>
    </div>
    {progress.total > 0 && <div style={{marginBottom:12}}><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:13,marginBottom:5}}><strong>Document checks · page {pageNumber}</strong><span>{progress.completed} / {progress.total} · {progress.active} active (sequential)</span></div><div role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.completed} style={{height:10,borderRadius:99,overflow:"hidden",background:"var(--border)"}}><div style={{height:"100%",width:(progress.total ? progress.completed / progress.total * 100 : 0)+"%",background:"var(--accent,#2563eb)",transition:"width .2s"}} /></div></div>}
    <div className="auth-message" role="status" aria-live="polite" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",marginBottom:12}}>{message}</div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:14}}><button type="button" onClick={() => reconcile()} disabled={busy}>{busy ? "Working…" : "Run Self-Test & Drive Diagnostics"}</button><button type="button" className="secondary-button" onClick={runNextSelfTestPage} disabled={busy || !hasMoreDocuments || !pageEndCursor}>Next 20 documents</button><button type="button" className="secondary-button" onClick={() => reconcile({startAfter:null,targetPage:1})} disabled={busy || pageNumber===1}>Restart at first page</button><button type="button" className="secondary-button" onClick={cancelSelfTest} disabled={!busy}>Cancel self-test</button><button type="button" className="secondary-button" onClick={() => { const report = results.map(row => [row.title || row.documentId, "Firestore ID: " + row.documentId, ...row.checks.map(check => check.status + ": " + check.name + "\n" + check.reason)].join("\n")).join("\n\n"); navigator.clipboard.writeText(report).then(() => setMessage("Full diagnostic report copied to clipboard.")).catch(() => setMessage("Copy failed: clipboard access is unavailable.")); }} disabled={!results.length}>Copy report</button></div>
    {results.map((row,index)=><article key={row.documentId + "-" + index} className="panel" style={{marginBottom:10,padding:12}}>
      <strong style={{display:"block",overflowWrap:"anywhere"}}>{row.title || row.documentId}</strong><small style={{display:"block",overflowWrap:"anywhere"}}>Firestore ID: {row.documentId}</small>
      {row.classification === "NON_FILE_RECORD" ? <div style={{borderTop:"1px solid var(--border)",paddingTop:8,marginTop:8,color:"var(--muted)"}}><strong>NOT A DOCUMENT</strong><div style={{fontSize:13,marginTop:3}}>Edit record (no file)</div></div> : row.checks.map((check,i)=><div key={check.name + i} style={{borderTop:"1px solid var(--border)",paddingTop:8,marginTop:8}}>
        <strong>{check.status}: {check.name}</strong><div style={{fontSize:13,whiteSpace:"pre-wrap",overflowWrap:"anywhere",marginTop:3}}>{check.reason}</div>
      </div>)}
    </article>)}
    {!results.length && <p className="muted">No results yet. Run the self-test to inspect the current page of up to 20 registered documents. Use Next 20 documents to continue through the register.</p>}
  </section>;
}
