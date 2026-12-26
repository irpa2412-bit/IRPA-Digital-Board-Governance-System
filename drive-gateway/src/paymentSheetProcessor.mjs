import { PDFDocument } from "pdf-lib";
import {
  decodeAndValidateMaskedPaymentPng,
  expectedPaymentPagePixels,
  validatePreparedPaymentInput,
  sha256Hex
} from "./paymentSheet.mjs";

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const MAX_PNG_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_PNG_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS_PER_PAGE = 2_100_000;
const MAX_TOTAL_PIXELS = 12_500_000;
const MAX_COPY_BYTES = 15 * 1024 * 1024;
// Keep each SQLite BLOB below the conservative 2 MB value-size assumption.
const SQLITE_CHUNK_BYTES = 1_500_000;

const failure = (message, status = 400, code = "PAYMENT_SHEET_PROCESSOR_INVALID") =>
  Object.assign(new Error(message), { status, code });
const json = (value, status = 200) =>
  Response.json(value, { status, headers: { "cache-control": "no-store" } });
const isFile = value => value && typeof value.arrayBuffer === "function" && typeof value.name === "string";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array(value || []);
}

function metadataFor(bytes) {
  return { byteLength: bytes.byteLength, chunkCount: Math.ceil(bytes.byteLength / SQLITE_CHUNK_BYTES) };
}

export class PaymentSheetProcessingDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.schemaReady = null;
  }

  async ensureSchema() {
    if (!this.schemaReady) {
      this.schemaReady = Promise.resolve().then(() => {
        this.state.storage.sql.exec(
          "CREATE TABLE IF NOT EXISTS payment_artifact_chunks (" +
          "upload_id TEXT NOT NULL, artifact_key TEXT NOT NULL, chunk_index INTEGER NOT NULL, " +
          "chunk_count INTEGER NOT NULL, byte_length INTEGER NOT NULL, data BLOB NOT NULL, " +
          "PRIMARY KEY(upload_id, artifact_key, chunk_index))"
        );
        this.state.storage.sql.exec(
          "CREATE INDEX IF NOT EXISTS payment_artifact_upload_idx ON payment_artifact_chunks(upload_id)"
        );
        this.state.storage.sql.exec(
          "CREATE TABLE IF NOT EXISTS payment_sheet_lock (" +
          "lock_id TEXT PRIMARY KEY, lock_token TEXT NOT NULL, expires_at INTEGER NOT NULL)"
        );
      });
    }
    await this.schemaReady;
  }

  writeArtifact(uploadId, artifactKey, bytes) {
    const value = asBytes(bytes);
    const info = metadataFor(value);
    for (let index = 0; index < info.chunkCount; index += 1) {
      const start = index * SQLITE_CHUNK_BYTES;
      const chunk = value.slice(start, Math.min(value.byteLength, start + SQLITE_CHUNK_BYTES));
      if (chunk.byteLength >= 2 * 1024 * 1024) throw failure("SQLite artifact chunk exceeds the 2 MB safety ceiling.", 413, "PAYMENT_SHEET_SQLITE_CHUNK_TOO_LARGE");
      this.state.storage.sql.exec(
        "INSERT INTO payment_artifact_chunks(upload_id, artifact_key, chunk_index, chunk_count, byte_length, data) VALUES(?, ?, ?, ?, ?, ?)",
        uploadId, artifactKey, index, info.chunkCount, value.byteLength, chunk
      );
    }
    return info;
  }

  async writeStreamArtifact(uploadId, artifactKey, stream, expectedLength) {
    const reader = stream.getReader();
    const buffer = new Uint8Array(SQLITE_CHUNK_BYTES);
    let filled = 0, total = 0, chunkIndex = 0;
    const flush = () => {
      if (!filled) return;
      const chunk = buffer.slice(0, filled);
      if (chunk.byteLength >= 2 * 1024 * 1024) throw failure("SQLite artifact chunk exceeds the 2 MB safety ceiling.", 413, "PAYMENT_SHEET_SQLITE_CHUNK_TOO_LARGE");
      this.state.storage.sql.exec(
        "INSERT INTO payment_artifact_chunks(upload_id, artifact_key, chunk_index, chunk_count, byte_length, data) VALUES(?, ?, ?, ?, ?, ?)",
        uploadId, artifactKey, chunkIndex, -1, expectedLength, chunk
      );
      chunkIndex += 1;
      filled = 0;
    };
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const part = asBytes(value);
        total += part.byteLength;
        if (total > expectedLength || total > MAX_UPLOAD_BYTES) throw failure("Payment upload stream exceeded its declared size.", 413, "PAYMENT_SHEET_UPLOAD_TOO_LARGE");
        let offset = 0;
        while (offset < part.byteLength) {
          const take = Math.min(buffer.byteLength - filled, part.byteLength - offset);
          buffer.set(part.subarray(offset, offset + take), filled);
          filled += take;
          offset += take;
          if (filled === buffer.byteLength) flush();
        }
      }
      flush();
    } finally {
      reader.releaseLock();
    }
    if (total !== expectedLength || chunkIndex < 1) throw failure("Payment upload stream length did not match its declared file size.", 422, "PAYMENT_SHEET_UPLOAD_LENGTH_INVALID");
    this.state.storage.sql.exec(
      "UPDATE payment_artifact_chunks SET chunk_count = ? WHERE upload_id = ? AND artifact_key = ?",
      chunkIndex, uploadId, artifactKey
    );
    return { byteLength: total, chunkCount: chunkIndex };
  }

  readChunk(uploadId, artifactKey, index) {
    const rows = this.state.storage.sql.exec(
      "SELECT data, chunk_count, byte_length FROM payment_artifact_chunks WHERE upload_id = ? AND artifact_key = ? AND chunk_index = ?",
      uploadId, artifactKey, index
    ).toArray();
    if (!rows.length) return null;
    return { bytes: asBytes(rows[0].data), chunkCount: Number(rows[0].chunk_count), byteLength: Number(rows[0].byte_length) };
  }

  readArtifact(uploadId, artifactKey, info) {
    const result = new Uint8Array(Number(info.byteLength));
    let offset = 0;
    for (let index = 0; index < Number(info.chunkCount); index += 1) {
      const part = this.readChunk(uploadId, artifactKey, index);
      if (!part || part.chunkCount !== Number(info.chunkCount) || part.byteLength !== Number(info.byteLength)) {
        throw failure("A temporary payment artifact is incomplete.", 409, "PAYMENT_SHEET_PROCESSOR_ARTIFACT_MISSING");
      }
      result.set(part.bytes, offset);
      offset += part.bytes.byteLength;
    }
    if (offset !== result.byteLength) throw failure("A temporary payment artifact has an invalid length.", 409, "PAYMENT_SHEET_PROCESSOR_ARTIFACT_INVALID");
    return result;
  }

  async acquirePaymentSheetLock() {
    const token=crypto.randomUUID(),deadline=Date.now()+20000,leaseMs=120000;
    while(Date.now()<deadline){
      const now=Date.now();
      this.state.storage.sql.exec(
        "INSERT INTO payment_sheet_lock(lock_id,lock_token,expires_at) VALUES('record',?,?) " +
        "ON CONFLICT(lock_id) DO UPDATE SET lock_token=excluded.lock_token,expires_at=excluded.expires_at " +
        "WHERE payment_sheet_lock.expires_at <= ?",
        token,now+leaseMs,now
      );
      const rows=this.state.storage.sql.exec("SELECT lock_token FROM payment_sheet_lock WHERE lock_id='record'").toArray();
      if(String(rows[0]?.lock_token||"")===token)return token;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    throw failure("Another payment-sheet operation is still being committed. Refresh and retry.",409,"PAYMENT_SHEET_CONCURRENT_UPDATE");
  }

  async prepare(request) {
    const uploadId = String(request.headers.get("X-IRPA-Payment-Upload-Id") || "");
    const ownerUid = String(request.headers.get("X-IRPA-Payment-Owner-Uid") || "");
    if (!uuidPattern.test(uploadId) || !ownerUid) throw failure("Authenticated payment preparation context is missing.", 401, "PAYMENT_SHEET_PROCESSOR_AUTH_REQUIRED");
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_UPLOAD_BYTES) throw failure("Payment-sheet upload exceeds the 30 MB limit.", 413, "PAYMENT_SHEET_UPLOAD_TOO_LARGE");

    let form;
    try { form = await request.formData(); }
    catch { throw failure("Payment-sheet upload must use multipart form data.", 400, "PAYMENT_SHEET_MULTIPART_INVALID"); }

    let input;
    try { input = JSON.parse(String(form.get("manifest") || "")); }
    catch { throw failure("Payment-sheet manifest is invalid.", 400, "PAYMENT_SHEET_MANIFEST_INVALID"); }
    if (String(input?.requesterUid || "") !== ownerUid || String(input?.documentOwnerUid || "") !== ownerUid) {
      throw failure("Only the authenticated document owner may prepare this payment sheet.", 403, "PAYMENT_SHEET_OWNER_REQUIRED");
    }
    const config = validatePreparedPaymentInput(input);
    let source = form.get("source");
    if (!isFile(source) || !/\.pdf$/i.test(source.name) || (source.type && source.type !== "application/pdf")) {
      throw failure("The requester source must be a PDF.", 422, "PAYMENT_SHEET_SOURCE_INVALID");
    }
    const sourceLength = Number(source.size || 0);
    if (!sourceLength || sourceLength > MAX_SOURCE_BYTES) {
      throw failure("The original source PDF exceeds the 10 MB limit.", 413, "PAYMENT_SHEET_SOURCE_TOO_LARGE");
    }
    const existing = this.state.storage.sql.exec(
      "SELECT COUNT(*) AS count FROM payment_artifact_chunks WHERE upload_id = ?", uploadId
    ).toArray();
    if (Number(existing[0]?.count || 0) > 0) throw failure("Payment preparation upload ID already exists.", 409, "PAYMENT_SHEET_PROCESSOR_UPLOAD_EXISTS");

    const sourceInfo = await this.writeStreamArtifact(uploadId, "source", source.stream(), sourceLength);
    const sourceBytes = this.readArtifact(uploadId, "source", sourceInfo);
    let sourcePdf;
    try { sourcePdf = await PDFDocument.load(sourceBytes, { updateMetadata: false }); }
    catch { throw failure("The original source is not a valid PDF.", 422, "PAYMENT_SHEET_SOURCE_INVALID"); }
    const sourcePages = sourcePdf.getPages();
    const pageCount = sourcePages.length;
    if (pageCount < 1 || pageCount > 20) throw failure("Source PDF page count exceeds the 20-page preparation limit.", 422, "PAYMENT_SHEET_SOURCE_PAGE_COUNT");

    const preparedPages = [];
    let pngBytes = 0;
    for (const [name, value] of form.entries()) {
      if (name === "manifest" || name === "source" || !isFile(value)) continue;
      if (name.startsWith("copy:") || /\.pdf$/i.test(value.name) || value.type === "application/pdf") {
        throw failure("Signer PDF uploads are prohibited. Upload one masked PNG per signer per page.", 422, "PAYMENT_SHEET_SIGNER_PDF_FORBIDDEN");
      }
      const match = name.match(/^page:([A-Za-z0-9_-]{1,100}):([1-9][0-9]{0,2})$/);
      if (!match || value.type !== "image/png" || !/\.png$/i.test(value.name)) {
        throw failure("Every signer page upload must be a PNG file with its signer and page identity.", 422, "PAYMENT_SHEET_PAGE_NOT_PNG");
      }
      const byteLength = Number(value.size || 0);
      if (!byteLength || byteLength > MAX_PNG_BYTES) throw failure("Each signer PNG page must be no larger than 8 MB.", 413, "PAYMENT_SHEET_PNG_TOO_LARGE");
      pngBytes += byteLength;
      if (pngBytes > MAX_PNG_TOTAL_BYTES || sourceLength + pngBytes > MAX_UPLOAD_BYTES) {
        throw failure("Payment-sheet PNG uploads exceed the aggregate upload limit.", 413, "PAYMENT_SHEET_UPLOAD_TOO_LARGE");
      }
      preparedPages.push({ signerId: match[1], pageNumber: Number(match[2]), file: value, byteLength });
    }
    if (!preparedPages.length) throw failure("No signer PNG pages were uploaded.", 422, "PAYMENT_SHEET_SIGNER_PAGE_MISSING");
    if (sourceBytes.byteLength + pngBytes > MAX_UPLOAD_BYTES) throw failure("Payment-sheet upload exceeds the 30 MB limit.", 413, "PAYMENT_SHEET_UPLOAD_TOO_LARGE");
    for (const item of preparedPages) {
      item.artifactInfo = await this.writeStreamArtifact(uploadId, "png:" + item.signerId + ":" + item.pageNumber, item.file.stream(), item.byteLength);
      item.file = null;
    }
    form = null;
    source = null;

    const expectedKeys = new Set(config.signers.flatMap(signer =>
      Array.from({ length: pageCount }, (_, index) => String(signer.signerId) + ":" + (index + 1))
    ));
    const byPage = new Map();
    for (const item of preparedPages) {
      const key = String(item.signerId) + ":" + Number(item.pageNumber);
      if (byPage.has(key) || !expectedKeys.has(key)) throw failure("Duplicate or unexpected signer page identity.", 422, "PAYMENT_SHEET_SIGNER_PAGE_DUPLICATE");
      byPage.set(key, item);
    }
    if (byPage.size !== expectedKeys.size) throw failure("Every signer must supply one PNG image for every source page.", 422, "PAYMENT_SHEET_SIGNER_PAGE_MISSING");

    let totalPixels = 0;
    const originalHash = await sha256Hex(sourceBytes);
    const signerArtifacts = [];
    for (const signer of config.signers) {
      const pdf = await PDFDocument.create({ updateMetadata: false });
      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
        const artifactKey = "png:" + signer.signerId + ":" + pageNumber;
        const item = byPage.get(String(signer.signerId) + ":" + pageNumber);
        const pngBytesForPage = this.readArtifact(uploadId, artifactKey, item.artifactInfo);
        const size = expectedPaymentPagePixels(sourcePages[pageNumber - 1]);
        const pagePixels = size.width * size.height;
        if (pagePixels > MAX_PIXELS_PER_PAGE) throw failure("A signer page exceeds the 2.1M-pixel page limit.", 413, "PAYMENT_SHEET_PAGE_PIXELS_TOO_LARGE");
        totalPixels += pagePixels;
        if (totalPixels > MAX_TOTAL_PIXELS) throw failure("All signer PNG pages exceed the aggregate decoded-pixel limit.", 413, "PAYMENT_SHEET_TOTAL_PIXELS_TOO_LARGE");
        const allowedRegions = [...config.sharedRegions, signer.rowRegion, signer.signatureField];
        const checked = await decodeAndValidateMaskedPaymentPng(pngBytesForPage, {
          expectedWidth: size.width, expectedHeight: size.height, pageNumber, allowedRegions
        });
        checked.rgba = null;
        const image = await pdf.embedPng(pngBytesForPage);
        const page = pdf.addPage([size.pageWidth, size.pageHeight]);
        page.drawImage(image, { x: 0, y: 0, width: size.pageWidth, height: size.pageHeight });
      }
      const trailerInfo = pdf.context.trailerInfo || {};
      pdf.context.trailerInfo = Object.fromEntries(Object.entries(trailerInfo).filter(([key]) => key !== "Info"));
      const copyBytes = new Uint8Array(await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateMetadata: false }));
      if (copyBytes.byteLength > MAX_COPY_BYTES) throw failure("Gateway-generated signer PDF exceeds the 15 MB limit.", 413, "PAYMENT_SHEET_COPY_TOO_LARGE");
      const copyHash = await sha256Hex(copyBytes);
      if (copyHash === originalHash) throw failure("Signer copy is identical to the original source.", 422, "PAYMENT_SHEET_COPY_EQUALS_ORIGINAL");
      const artifactInfo = this.writeArtifact(uploadId, "copy:" + signer.signerId, copyBytes);
      signerArtifacts.push({
        signerId: String(signer.signerId), copyHash, pageCount,
        byteLength: artifactInfo.byteLength, chunkCount: artifactInfo.chunkCount
      });
    }

    for (const item of preparedPages) {
      this.state.storage.sql.exec(
        "DELETE FROM payment_artifact_chunks WHERE upload_id = ? AND artifact_key = ?",
        uploadId, "png:" + item.signerId + ":" + item.pageNumber
      );
    }
    await this.state.storage.setAlarm(Date.now() + 15 * 60 * 1000);
    return {
      ok: true, uploadId, input,
      source: { byteLength: sourceInfo.byteLength, chunkCount: sourceInfo.chunkCount },
      signers: signerArtifacts,
      totalPixels,
      limits: { chunkBytes: SQLITE_CHUNK_BYTES, pagePixels: MAX_PIXELS_PER_PAGE, totalPixels: MAX_TOTAL_PIXELS }
    };
  }

  async alarm() {
    await this.ensureSchema();
    this.state.storage.sql.exec("DELETE FROM payment_artifact_chunks");
  }

  async fetch(request) {
    await this.ensureSchema();
    const url = new URL(request.url);
    try {
      if (request.method === "POST" && url.pathname === "/lock") {
        return json({ok:true,token:await this.acquirePaymentSheetLock()});
      }
      if (request.method === "POST" && url.pathname === "/unlock") {
        let body={};try{body=await request.json();}catch{}
        const token=String(body.token||"");
        if(token)this.state.storage.sql.exec("DELETE FROM payment_sheet_lock WHERE lock_id='record' AND lock_token=?",token);
        return json({ok:true,released:Boolean(token)});
      }
      if (request.method === "POST" && url.pathname === "/prepare") {
        return json(await this.prepare(request), 201);
      }
      const artifactMatch = url.pathname.match(/^\/artifact\/([0-9a-f-]{36})\/(source|copy:[A-Za-z0-9_-]{1,100})\/([0-9]{1,4})$/i);
      if (request.method === "GET" && artifactMatch) {
        const [, uploadId, artifactKey, rawIndex] = artifactMatch;
        const item = this.readChunk(uploadId, artifactKey, Number(rawIndex));
        if (!item) return json({ ok: false, error: "Temporary payment artifact chunk not found." }, 404);
        return new Response(item.bytes, {
          status: 200,
          headers: {
            "content-type": "application/octet-stream",
            "content-length": String(item.bytes.byteLength),
            "cache-control": "no-store",
            "x-payment-chunk-count": String(item.chunkCount),
            "x-payment-artifact-length": String(item.byteLength)
          }
        });
      }
      const cleanupMatch = url.pathname.match(/^\/upload\/([0-9a-f-]{36})$/i);
      if (request.method === "DELETE" && cleanupMatch) {
        this.state.storage.sql.exec("DELETE FROM payment_artifact_chunks WHERE upload_id = ?", cleanupMatch[1]);
        await this.state.storage.deleteAlarm();
        return json({ ok: true, deleted: true });
      }
      return json({ ok: false, error: "Not found." }, 404);
    } catch (error) {
      if (request.method === "POST" && url.pathname === "/prepare") {
        const failedUploadId = String(request.headers.get("X-IRPA-Payment-Upload-Id") || "");
        if (uuidPattern.test(failedUploadId)) this.state.storage.sql.exec("DELETE FROM payment_artifact_chunks WHERE upload_id = ?", failedUploadId);
      }
      return json({
        ok: false,
        error: String(error?.message || "Payment processing failed."),
        code: String(error?.code || "PAYMENT_SHEET_PROCESSOR_FAILURE")
      }, Number(error?.status) || 500);
    }
  }
}
