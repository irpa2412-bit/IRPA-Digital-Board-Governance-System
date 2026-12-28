import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName } from "pdf-lib";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import { readdir, readFile } from "node:fs/promises";
import { handlePaymentSheetRoute } from "../src/paymentSheetRouter.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";

const PAGE_WIDTH = 1224;
const PAGE_HEIGHT = 1584;
const PAGE_PIXELS = PAGE_WIDTH * PAGE_HEIGHT;
const TOTAL_PIXELS = PAGE_PIXELS * 3 * 2;
const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let k = 0; k < 8; k += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    table[n] = value >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) crc = PNG_CRC_TABLE[(crc ^ value) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(name, data) {
  const type = Buffer.from(name), length = Buffer.alloc(4), checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([length, type, data, checksum]);
}
function makePng(width, height, pixelAt = () => [0, 0, 0, 255]) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const color = pixelAt(x, y);
      for (let channel = 0; channel < 4; channel += 1) raw[row + 1 + x * 4 + channel] = color[channel];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))
  ]);
}
const rect = (category, x, y, width = 10, height = 8, page = 1) => ({ category, page, x, y, width, height });
const signers = [
  { signerId: "signer-one", signerName: "Synthetic One", email: "one@example.org", rowRegion: rect("row", 10, 30), signatureField: rect("signature", 10, 45), amount: 125000, currency: "TZS", paymentMethod: "mobile_money", signerFillsOwnParticulars: true },
  { signerId: "signer-two", signerName: "Synthetic Two", email: "two@example.org", rowRegion: rect("row", 45, 30), signatureField: rect("signature", 45, 45), amount: 85000, currency: "TZS", paymentMethod: "mobile_money", signerFillsOwnParticulars: true },
  { signerId: "signer-three", signerName: "Synthetic Three", email: "three@example.org", rowRegion: rect("row", 75, 30), signatureField: rect("signature", 75, 45), amount: 64000, currency: "TZS", paymentMethod: "bank_account", signerFillsOwnParticulars: false }
];
const sharedRegions = [1, 2].flatMap(page => ["title", "period", "currency", "headings", "declaration"].map((category, index) => rect(category, index * 10, 0, 10, 8, page)));
const manifest = {
  documentType: "PAYMENT_SHEET", title: "Synthetic payment sheet", period: "December 2026",
  ownerCollectionEmail: "owner@example.org", requesterUid: "owner-workerd", documentOwnerUid: "owner-workerd",
  sharedRegions, signers, expectedPageCount: 2
};
function pngForSigner(signer, marker, pageNumber, tamper = false) {
  const allowed = [...sharedRegions.filter(region => region.page === pageNumber), ...(pageNumber === 1 ? [signer.rowRegion, signer.signatureField] : [])];
  return makePng(PAGE_WIDTH, PAGE_HEIGHT, (x, y) => {
    for (const r of allowed) {
      const left = Math.floor(r.x * PAGE_WIDTH / 100), top = Math.floor(r.y * PAGE_HEIGHT / 100);
      const right = Math.ceil((r.x + r.width) * PAGE_WIDTH / 100), bottom = Math.ceil((r.y + r.height) * PAGE_HEIGHT / 100);
      if (x >= left && x < right && y >= top && y < bottom) {
        const value = (x * 73 + y * 151 + marker) & 255;
        return [value, (value + marker) & 255, 255 - value, 255];
      }
    }
    if (tamper && x === PAGE_WIDTH - 1 && y === PAGE_HEIGHT - 1) return [255, 0, 0, 255];
    return [0, 0, 0, 255];
  });
}
async function sourcePdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]).drawText("Synthetic confidential source page 1", { x: 40, y: 720, size: 14 });
  pdf.addPage([612, 792]).drawText("Synthetic confidential source page 2", { x: 40, y: 720, size: 14 });
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}
async function uploadForm({ tamper = false } = {}) {
  const form = new FormData();
  form.append("manifest", JSON.stringify(manifest));
  form.append("source", new Blob([await sourcePdf()], { type: "application/pdf" }), "source.pdf");
  for (let index = 0; index < signers.length; index += 1) {
    const signer = signers[index], marker = 70 + index * 60;
    for (let pageNumber = 1; pageNumber <= 2; pageNumber += 1) {
      const bytes = pngForSigner(signer, marker, pageNumber, tamper && index === 1 && pageNumber === 1);
      form.append("page:" + signer.signerId + ":" + pageNumber, new Blob([bytes], { type: "image/png" }), signer.signerId + "-" + pageNumber + ".png");
    }
  }
  return form;
}

let bundledWorkerPromise;
async function bundledWorkerModule() {
  if (!bundledWorkerPromise) bundledWorkerPromise = build({
    entryPoints: [new URL("../src/index.js", import.meta.url).pathname],
    bundle: true, packages: "bundle", platform: "browser", format: "esm", external: ["cloudflare:*"],
    target: "es2022", conditions: ["workerd", "browser"],
    mainFields: ["browser", "module", "main"], write: false, metafile: true, logLevel: "silent"
  });
  const result = await bundledWorkerPromise;
  const externalImports = Object.values(result.metafile.outputs).flatMap(output => output.imports).filter(item => item.external).map(item => item.path);
  assert.ok(externalImports.every(specifier => specifier.startsWith("cloudflare:")), "only Workerd-provided cloudflare: runtime modules may remain external; npm and source imports must be bundled");
  const contents = result.outputFiles[0].text;
  return { contents, bytes: Buffer.byteLength(contents) };
}
async function createPaymentWorkerRuntime(t) {
  const bundle = await bundledWorkerModule();
  const mf = new Miniflare(convertV4MiniflareOptions({
    name: "payment-sheet-workerd-test",
    modules: [{ type: "ESModule", path: "payment-sheet-worker.mjs", contents: bundle.contents }],
    compatibilityDate: "2026-09-24",
    durableObjects: { PAYMENT_SHEET_PROCESSOR: { className: "PaymentSheetProcessingDurableObject", useSQLite: true } },
    cpuLimit: 30_000, cf: false
  }));
  t.after(() => mf.dispose());
  return { namespace: await mf.getDurableObjectNamespace("PAYMENT_SHEET_PROCESSOR"), bundleBytes: bundle.bytes, worker: mf };
}
test("Workerd Durable Object serializes concurrent mutations for the same payment sheet",async t=>{
  const {namespace}=await createPaymentWorkerRuntime(t);
  const id=namespace.idFromName("payment-sheet-lock:PAY-lock-test-12345678"),stub=namespace.get(id);
  const firstResponse=await stub.fetch(new Request("https://processor.test/lock",{method:"POST"}));
  assert.equal(firstResponse.status,200);
  const first=await firstResponse.json();assert.equal(first.ok,true);assert.ok(first.token);
  let secondResolved=false;
  const secondPromise=stub.fetch(new Request("https://processor.test/lock",{method:"POST"})).then(async response=>{secondResolved=true;return {response,data:await response.json()};});
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(secondResolved,false,"a second operation must wait while the first sheet mutation holds the lock");
  const released=await stub.fetch(new Request("https://processor.test/unlock",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:first.token})}));
  assert.equal(released.status,200);
  const second=await secondPromise;
  assert.equal(second.response.status,200);assert.equal(second.data.ok,true);assert.notEqual(second.data.token,first.token);
  await stub.fetch(new Request("https://processor.test/unlock",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:second.data.token})}));
});
test("Gateway entry point imports and dispatches successfully in Workerd",async t=>{
  const {namespace,bundleBytes,worker}=await createPaymentWorkerRuntime(t);
  assert.ok(bundleBytes>0,"the Gateway entry point must bundle without unresolved source or npm imports");
  assert.equal(typeof namespace.idFromName,"function","the declared payment-sheet Durable Object binding must load");
  const response=await worker.dispatchFetch("https://gateway.test/__gateway_entrypoint_import_check__");
  assert.ok(response&&typeof response.status==="number"&&typeof response.headers?.get==="function"&&typeof response.text==="function","the Workerd Gateway entry point must dispatch a Fetch Response");
  assert.notEqual(response.status,500,"the Gateway entry point must not fail during module import or request dispatch");
});

async function createMultipartRequest(uploadId, ownerUid, options = {}) {
  const serialized = new Response(await uploadForm(options));
  const body = new Uint8Array(await serialized.arrayBuffer());
  return { request: new Request("https://processor.test/prepare", {
    method: "POST",
    headers: { "content-type": serialized.headers.get("content-type"), "content-length": String(body.byteLength), "X-IRPA-Payment-Upload-Id": uploadId, "X-IRPA-Payment-Owner-Uid": ownerUid },
    body
  }), requestBytes: body.byteLength };
}
async function readWorkerdSnapshot(candidatePids = null) {
  if (process.platform !== "linux") return null;
  const names = candidatePids || (await readdir("/proc").catch(() => [])).filter(name => /^\d+$/.test(name));
  const processes = new Map();
  await Promise.all(names.map(async pid => {
    try {
      let comm = "workerd";
      if (!candidatePids) {
        comm = await readFile("/proc/" + pid + "/comm", "utf8");
        if (comm.trim() !== "workerd") return;
      }
      const [stat, status] = await Promise.all([
        readFile("/proc/" + pid + "/stat", "utf8"),
        readFile("/proc/" + pid + "/status", "utf8")
      ]);
      const fields = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/);
      const rss = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
      processes.set(Number(pid), {
        cpuTicks: Number(fields[11]) + Number(fields[12]),
        comm: comm.trim(),
        rssBytes: Number(rss?.[1] || 0) * 1024
      });
    } catch {}
  }));
  const pids = [...processes.keys()];
  return {
    pids,
    cpuTicks: pids.reduce((total, pid) => total + (processes.get(pid)?.cpuTicks || 0), 0),
    rssBytes: pids.reduce((total, pid) => total + (processes.get(pid)?.rssBytes || 0), 0),
    names: pids.map(pid => processes.get(pid)?.comm || "unknown")
  };
}
async function startWorkerdResourceSampler() {
  const initial = await readWorkerdSnapshot();
  let workerBaseline = initial?.pids.length ? initial : null;
  let workerLatest = workerBaseline;
  let workerPeak = workerBaseline?.rssBytes || 0;
  let harnessPeak = process.memoryUsage().rss;
  const harnessCpuBaseline = process.cpuUsage();
  let sampling;
  const sample = async () => {
    const snapshot = await readWorkerdSnapshot(workerBaseline?.pids || null);
    harnessPeak = Math.max(harnessPeak, process.memoryUsage().rss);
    if (snapshot?.pids.length) {
      workerBaseline ??= snapshot;
      workerLatest = snapshot;
      workerPeak = Math.max(workerPeak, snapshot.rssBytes);
    }
  };
  sampling = sample();
  const timer = setInterval(() => { sampling = sampling.then(sample).catch(() => {}); }, 25);
  timer.unref?.();
  return {
    async stop() {
      clearInterval(timer);
      await sampling;
      await sample();
      if (workerBaseline && workerLatest) {
        const ticks = Math.max(0, workerLatest.cpuTicks - workerBaseline.cpuTicks);
        return {
          cpuMs: ticks * 10,
          peakRssBytes: workerPeak,
          cpuSource: "Workerd process (/proc)",
          memorySource: "Workerd process RSS",
          names: workerLatest.names
        };
      }
      const cpu = process.cpuUsage(harnessCpuBaseline);
      return {
        cpuMs: (cpu.user + cpu.system) / 1000,
        peakRssBytes: harnessPeak,
        cpuSource: "Node test harness fallback (Workerd process not visible)",
        memorySource: "Node test harness RSS fallback (not Worker-only)",
        names: []
      };
    }
  };
}
async function getArtifact(stub, uploadId, key, metadata) {
  const result = new Uint8Array(metadata.byteLength);
  let offset = 0;
  for (let index = 0; index < metadata.chunkCount; index += 1) {
    const response = await stub.fetch("https://processor.test/artifact/" + uploadId + "/" + key + "/" + index);
    assert.equal(response.status, 200);
    const chunk = new Uint8Array(await response.arrayBuffer());
    assert.ok(chunk.byteLength < 2 * 1024 * 1024, "each SQLite value is kept below 2 MB");
    result.set(chunk, offset); offset += chunk.byteLength;
  }
  assert.equal(offset, result.byteLength);
  return result;
}

test("Workerd SQLite Durable Object validates three signers × two realistic Letter pages and builds isolated PDFs", async t => {
  const { namespace, bundleBytes } = await createPaymentWorkerRuntime(t);
  const uploadId = "123e4567-e89b-42d3-a456-426614174000";
  const stub = namespace.get(namespace.idFromName(uploadId));
  const multipart = await createMultipartRequest(uploadId, "owner-workerd");
  const started = performance.now();
  const sampler = await startWorkerdResourceSampler();
  const response = await stub.fetch(multipart.request);
  const elapsedMs = performance.now() - started;
  const result = await response.json();
  const resourceMetrics = await sampler.stop();
  assert.equal(resourceMetrics.cpuSource, "Workerd process (/proc)", "resource metrics must come from the Workerd process, not the Node test harness");
  assert.equal(resourceMetrics.memorySource, "Workerd process RSS", "memory metrics must come from the Workerd process, not the Node test harness");
  assert.ok(resourceMetrics.peakRssBytes > 0, "Workerd process RSS must be measurable");
  assert.equal(response.status, 201, JSON.stringify(result));
  assert.equal(result.totalPixels, TOTAL_PIXELS);
  assert.ok(result.totalPixels < 12_000_000);
  assert.ok(PAGE_PIXELS < 2_000_000);
  assert.equal(result.signers.length, 3);
  assert.ok(elapsedMs < 30_000, "the Workerd Durable Object completes within its 30-second default CPU allowance");
  console.log("[PAYMENT_SHEET_WORKERD_METRICS] signers=3 pagesPerSigner=2 pagePixels=" + PAGE_PIXELS + " totalPixels=" + result.totalPixels + " requestBytes=" + multipart.requestBytes + " bundleBytes=" + bundleBytes + " wallMs=" + elapsedMs.toFixed(1) + " cpuMs=" + (resourceMetrics.cpuMs ?? "unavailable") + " cpuSource=" + resourceMetrics.cpuSource + " peakRssBytes=" + (resourceMetrics.peakRssBytes ?? "unavailable") + " memorySource=" + resourceMetrics.memorySource + " processes=" + resourceMetrics.names.join(","));

  const source = await getArtifact(stub, uploadId, "source", result.source);
  assert.ok(source.byteLength > 0);
  const hashes = new Set();
  for (const signer of result.signers) {
    const pdfBytes = await getArtifact(stub, uploadId, "copy:" + signer.signerId, signer);
    const pdf = await PDFDocument.load(pdfBytes, { updateMetadata: false });
    assert.equal(pdf.getPageCount(), 2);
    assert.equal(pdf.getTitle() || "", "");
    assert.equal(pdf.getAuthor() || "", "");
    assert.equal(pdf.getSubject() || "", "");
    assert.equal(pdf.getCreator() || "", "");
    assert.equal(pdf.getProducer() || "", "");
    assert.equal(pdf.catalog.get(PDFName.of("Names")), undefined);
    assert.equal(pdf.catalog.get(PDFName.of("Metadata")), undefined);
    for (const page of pdf.getPages()) {
      const resources = page.node.Resources();
      const xObjects = pdf.context.lookup(resources.get(PDFName.of("XObject")));
      assert.equal(xObjects.entries().length, 1, "each page contains only its flattened PNG image");
      const fonts = resources.get(PDFName.of("Font"));
      assert.equal(fonts ? pdf.context.lookup(fonts).entries().length : 0, 0);
    }
    hashes.add(signer.copyHash);
  }
  assert.equal(hashes.size, 3, "each signer receives a distinct isolated image-only PDF");
  const cleanup = await stub.fetch("https://processor.test/upload/" + uploadId, { method: "DELETE" });
  assert.equal(cleanup.status, 200);
  const afterCleanup = await stub.fetch("https://processor.test/artifact/" + uploadId + "/source/0");
  assert.equal(afterCleanup.status, 404);
});

test("Workerd Durable Object rejects a non-black pixel outside the assigned signer's allowed regions", async t => {
  const { namespace, bundleBytes } = await createPaymentWorkerRuntime(t);
  const uploadId = "123e4567-e89b-42d3-a456-426614174001";
  const stub = namespace.get(namespace.idFromName(uploadId));
  const multipart = await createMultipartRequest(uploadId, "owner-workerd", { tamper: true });
  const response = await stub.fetch(multipart.request);
  const result = await response.json();
  assert.equal(response.status, 422);
  assert.equal(result.code, "PAYMENT_SHEET_COPY_UNMASKED_PIXELS");
});


test("Gateway retires legacy PDF/raster preparation before invoking Workerd", async t => {
  const { namespace } = await createPaymentWorkerRuntime(t);
  const meta = memoryMeta(), storage = memoryStorage(), collectionCalls = [];
  const ctx = {
    authenticate: async () => ({ uid: "owner-workerd", email: "owner@example.org", emailVerified: true }),
    verifyFreshEmail: async user => user,
    resolvePaymentSheetRequester: async user => user?.uid==="owner-workerd"?{active:true,role:"IT Specialist",sourceCollection:"employees"}:{active:false,role:null,sourceCollection:null},
    paymentSheetProcessor: namespace,
    firestore: {
      get: (collection, id) => { collectionCalls.push(collection); return meta.get(collection, id); },
      create: (collection, id, value) => { collectionCalls.push(collection); return meta.create(collection, id, value); },
      update: (collection, id, value) => { collectionCalls.push(collection); return meta.update(collection, id, value); }
    },
    storage: {
      put: item => storage.put(item),
      get: (path, id) => storage.get(id),
      delete: (path, id) => storage.delete(id)
    },
    clock: () => new Date("2026-12-25T09:00:00Z"),
    corsHeaders: () => ({})
  };
  const multipart = await createMultipartRequest("123e4567-e89b-42d3-a456-426614174002", "owner-workerd");
  const gatewayRequest = new Request("https://gateway.test/api/payment-sheets/prepare", {
    method: "POST",
    headers: { "content-type": multipart.request.headers.get("content-type"), "content-length": String(multipart.requestBytes) },
    body: multipart.request.clone().body,
    duplex: "half"
  });
  const response = await handlePaymentSheetRoute(gatewayRequest, ctx);
  const result = await response.json();
  assert.equal(response.status, 410, JSON.stringify(result));
  assert.equal(result.code, "PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
  assert.deepEqual(collectionCalls, [], "the retired route does not access the payment-sheet register");
  assert.equal(storage.objs.size, 0, "the retired route does not store a source or signer PDF");
});
