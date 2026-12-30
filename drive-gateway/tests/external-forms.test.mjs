import test from "node:test";
import assert from "node:assert/strict";
import {
  createExternalFormsRouter,
  externalFormTier,
  externalFormSha256,
  externalFormRandomToken,
  externalFormRateLimit
} from "../src/externalForms/index.mjs";
import { renderExternalSignerPage } from "../src/externalForms/signerPage.mjs";
import { PDFDocument } from "pdf-lib";
import { IRPA_DOCUMENT_TYPES } from "../../src/documents/irpaDocumentTypes.mjs";

test("external form delivery maps the existing document governance tiers without changing registry keys", () => {
  assert.equal(externalFormTier("PURCHASE_ORDER"), 1);
  assert.equal(externalFormTier("REQUEST_FOR_QUOTATION"), 2);
  assert.equal(externalFormTier("GOODS_SERVICES_RECEIVED_NOTE"), 3);
  assert.equal(externalFormTier("DELIVERY_NOTE"), 3);
  assert.equal(externalFormTier("MOU"), 2);
  assert.equal(externalFormTier("AGREEMENT"), 2);
  assert.equal(externalFormTier("DECLARATION"), 2);
  assert.equal(externalFormTier("SUPPLIER_ACKNOWLEDGEMENT"), 2);
  assert.equal(externalFormTier("DONOR_ACKNOWLEDGEMENT"), 2);
  assert.equal(externalFormTier("CONSULTANT_DECLARATION"), 2);
  assert.equal(externalFormTier("PARTNER_DECLARATION"), 2);
  assert.equal(externalFormTier("DOCUMENT_REGISTER"), null);
  assert.equal(externalFormTier("INVOICE"), 2);
  assert.equal(externalFormTier("DONOR_INVOICE_FUND_REQUEST"), 2);
});

test("delivery-only MOU, agreement and acknowledgement categories do not create issuance registry keys", async () => {
  for (const key of ["MOU", "AGREEMENT", "DECLARATION", "SUPPLIER_ACKNOWLEDGEMENT", "DONOR_ACKNOWLEDGEMENT", "CONSULTANT_DECLARATION", "PARTNER_DECLARATION"]) {
    assert.equal(IRPA_DOCUMENT_TYPES[key], undefined, key + " must remain outside the issuance registry");
  }
});

test("external form token primitives produce high-entropy URL-safe secrets and SHA-256 digests", async () => {
  const token = externalFormRandomToken(32);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(await externalFormSha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("external form rate limiter enforces the configured request ceiling", () => {
  const key = "external-form-test-" + externalFormRandomToken(8);
  assert.equal(externalFormRateLimit(key, 2, 60000), true);
  assert.equal(externalFormRateLimit(key, 2, 60000), true);
  assert.equal(externalFormRateLimit(key, 2, 60000), false);
});

test("signer page embeds the delivery token and provides mobile signature controls", () => {
  const html = renderExternalSignerPage("a".repeat(32), "b".repeat(64));
  assert.match(html, /const id="a{32}"/);
  assert.match(html, /secret="b{64}"/);
  assert.match(html, /pointerdown/);
  assert.match(html, /Undo/);
  assert.match(html, /Clear/);
  assert.match(html, /Submit signature/);
  assert.match(html, /src="https:\/\/irpa-digital-board-governance-frontend\.irpa-governance\.workers\.dev\/irpa-logo\.svg"/);
  assert.match(html, /alt="IRPA official emblem"/);
});

test("external form router is independently disabled by default", async () => {
  const router = createExternalFormsRouter({});
  const response = await router(new Request("https://gateway.example/external-forms/deliveries"), {});
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { ok: false, error: "External form delivery is disabled." });
});

function externalFormFixture(documentType = "REQUEST_FOR_QUOTATION", options = {}) {
  const records = new Map();
  const messages = [];
  const archived = [];
  const notified = [];
  const sourcePdfPromise = PDFDocument.create().then(async pdf => { pdf.addPage([300, 400]); return new Uint8Array(await pdf.save()); });
  const store = {
    idFromName: () => "external-form-test",
    get: () => ({ fetch: async (_url, options) => {
      const input = JSON.parse(options.body || "{}");
      let result = {};
      if (input.op === "create") {
        if (records.has(input.id)) return Response.json({ ok: false, error: "duplicate" }, { status: 409 });
        records.set(input.id, input.record); result = { record: input.record };
      } else if (input.op === "get") result = { record: records.get(input.id) || null };
      else if (input.op === "list" || input.op === "active") {
        const values = [...records.values()];
        result = { records: input.op === "active" ? values.filter(x => ["Sent", "Opened"].includes(x.status)) : values.filter(x => !input.ownerUid || x.initiatorUid === input.ownerUid) };
      } else if (input.op === "update") {
        const current = records.get(input.id);
        if (!current || current.version !== input.expectedVersion || input.record.version !== current.version + 1) return Response.json({ ok: false, error: "conflict" }, { status: 409 });
        records.set(input.id, input.record); result = { record: input.record };
      } else return Response.json({ ok: false, error: "unsupported" }, { status: 400 });
      return Response.json({ ok: true, ...result });
    } })
  };
  const env = { EXTERNAL_FORM_DELIVERY_ENABLED: "true", EXTERNAL_FORM_DO: store, EXTERNAL_FORM_PUBLIC_URL: "https://gateway.example" };
  const router = createExternalFormsRouter({
    authenticateFirebaseRequest: async () => ({ uid: "owner-uid", email: "initiator@irpa.or.tz" }),
    verifyExecutiveDirector: async () => {},
    verifyExternalFormInitiator: options.verifyExternalFormInitiator,
    getDocument: options.getDocument || (async (_env, id) => ({ id, documentId: id, documentType, initiatorUid: "owner-uid", fileId: "source-drive-file", sha256: "a".repeat(64) })),
    loadDocumentPdf: options.loadDocumentPdf || (async () => new Uint8Array(await sourcePdfPromise)),
    smtpSend: async (_env, message) => { messages.push(message); },
    archiveSignedPdf: async (_env, record) => { archived.push(record); return { fileId: "signed-drive-file", webViewLink: "https://drive.example/signed" }; },
    getArchivedSignedPdf: async (_env, record) => Uint8Array.from(atob(archived.find(item => item.id === record.id).signedPdfBase64), char => char.charCodeAt(0)),
    notifyInitiator: async (_env, record) => { notified.push(record); }
  });
  return { env, router, records, messages, archived, notified };
}

const png1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
const routeRequest = (path, method = "GET", body) => new Request("https://gateway.example" + path, {
  method, headers: { "content-type": "application/json", "CF-Connecting-IP": "192.0.2.10" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) })
});

test("Board Secretary authority cannot initiate external delivery or read the target document", async () => {
  let documentReads = 0;
  const f = externalFormFixture("REQUEST_FOR_QUOTATION", {
    verifyExternalFormInitiator: async () => { throw Object.assign(new Error("Board Secretary authority cannot initiate external signature deliveries."), { status: 403 }); },
    getDocument: async () => { documentReads++; return { id: "blocked", documentType: "REQUEST_FOR_QUOTATION", initiatorUid: "owner-uid", fileId: "source-drive-file", sha256: "a".repeat(64) }; }
  });
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "blocked", documentType: "REQUEST_FOR_QUOTATION", assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Board Secretary authority cannot initiate/);
  assert.equal(documentReads, 0);
  assert.equal(f.records.size, 0);
  assert.equal(f.messages.length, 0);
});

test("delivery-only external categories bind to compatible existing archive document types", async () => {
  const cases = [
    ["MOU", "Governance"], ["AGREEMENT", "Administrative"], ["DECLARATION", "Governance"],
    ["SUPPLIER_ACKNOWLEDGEMENT", "Procurement"], ["DONOR_ACKNOWLEDGEMENT", "Finance"],
    ["CONSULTANT_DECLARATION", "Administrative"], ["PARTNER_DECLARATION", "Governance"]
  ];
  for (const [externalType, sourceType] of cases) {
    const f = externalFormFixture(externalType, {
      getDocument: async (_env, id) => ({ id, documentType: sourceType, uploadedByUid: "owner-uid", fileId: "source-drive-file", archiveFolderId: "archive-folder", reference: "DOC-" + externalType })
    });
    const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
      documentId: "archive-" + externalType, documentType: externalType,
      assigneeName: "External Signer", assigneeEmail: "signer@example.org"
    }), f.env);
    assert.equal(response.status, 201, externalType);
    const result = await response.json();
    assert.equal(result.delivery.documentType, externalType);
    assert.equal(result.delivery.sourceDocumentType, sourceType.toUpperCase());
    assert.equal(result.delivery.status, "Pending authorisation");
    assert.equal(f.messages.length, 0);
  }
});

test("Board Secretary authority cannot resend or revoke an existing delivery", async () => {
  const f = externalFormFixture();
  const created = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "rfq-bs-action", documentType: "REQUEST_FOR_QUOTATION", assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const delivery = await created.json();
  const blockedRouter = createExternalFormsRouter({
    authenticateFirebaseRequest: async () => ({ uid: "owner-uid", email: "initiator@irpa.or.tz" }),
    verifyExternalFormInitiator: async () => { throw Object.assign(new Error("Board Secretary authority cannot initiate external signature deliveries."), { status: 403 }); }
  });
  const response = await blockedRouter(routeRequest("/external-forms/deliveries/" + delivery.delivery.id + "/revoke", "POST", {}), f.env);
  assert.equal(response.status, 403);
  assert.equal(f.records.get(delivery.delivery.id).status, "Pending authorisation");
});

test("external PDF loader receives the Gateway environment and source file identifier", async () => {
  let receivedEnv = null, receivedRecord = null;
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE", {
    loadDocumentPdf: async (env, record) => {
      receivedEnv = env;
      receivedRecord = record;
      const pdf = await PDFDocument.create(); pdf.addPage([300, 400]);
      return new Uint8Array(await pdf.save());
    }
  });
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-loader-contract", documentType: "GOODS_SERVICES_RECEIVED_NOTE", assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(response.status, 201);
  assert.equal(receivedEnv, f.env);
  assert.equal(receivedRecord.sourceFileId, "source-drive-file");
});

test("external invitation links use the configured HTTPS origin, not the request host", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const response = await f.router(new Request("https://attacker.example/external-forms/deliveries", {
    method: "POST", headers: { "content-type": "application/json", "CF-Connecting-IP": "192.0.2.11" },
    body: JSON.stringify({ documentId: "grn-1", documentType: "GOODS_SERVICES_RECEIVED_NOTE", assigneeName: "External Signer", assigneeEmail: "signer@example.org" })
  }), f.env);
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.match(result.shareUrl, /^https:\/\/gateway\.example\/external-forms\/sign\//);
  assert.match(f.messages[0].text, /https:\/\/gateway\.example\/external-forms\/sign\//);
  assert.doesNotMatch(f.messages[0].text, /attacker\.example/);
});

test("external delivery fails closed when the canonical public URL is absent", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  f.env.EXTERNAL_FORM_PUBLIC_URL = "";
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-2", documentType: "GOODS_SERVICES_RECEIVED_NOTE", assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(response.status, 503);
  assert.equal(f.records.size, 0);
  assert.equal(f.messages.length, 0);
});

test("Tier 2 delivery requires ED authorisation, sends a one-time link, signs, archives and downloads with the separate signed-copy token", async () => {
  const f = externalFormFixture();
  const createdResponse = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "rfq-123", documentType: "REQUEST_FOR_QUOTATION",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(created.delivery.status, "Pending authorisation");
  assert.equal(created.requiresAuthorisation, true);
  assert.equal(Object.hasOwn(created.delivery, "tokenHash"), false);
  assert.equal(created.shareUrl, undefined, "unapproved recipient tokens must not be disclosed");

  const authorised = await f.router(routeRequest("/external-forms/deliveries/" + created.delivery.id + "/authorise", "POST", {}), f.env);
  assert.equal(authorised.status, 200);
  assert.ok((await authorised.clone().json()).shareUrl);
  assert.equal(f.messages.length, 1);
  assert.match(f.messages[0].text, /Pastoral Prosperity\n\nDear External Signer/);
  assert.match(f.messages[0].html, /href="https:\/\/gateway\.example\/external-forms\/sign\//);
  const link = new URL(f.messages[0].text.match(/https:\/\/[^\s]+/)[0]);
  const [, , , deliveryId, secret] = link.pathname.split("/");
  const opened = await f.router(routeRequest("/external-forms/open/" + deliveryId + "/" + secret), f.env);
  assert.equal(opened.status, 200);
  const submitted = await f.router(routeRequest("/external-forms/submit/" + deliveryId + "/" + secret, "POST", {
    fullName: "External Signer", declarationAccepted: true, signatureDataUrl: png1x1
  }), f.env);
  assert.equal(submitted.status, 200);
  const signedResult = await submitted.json();
  assert.equal(signedResult.status, "Signed");
  assert.match(signedResult.downloadUrl, /^\/external-forms\/download\//);
  assert.equal(f.archived.length, 1);
  assert.equal(f.notified.length, 1);
  const replayedInvitationDownload = await f.router(routeRequest("/external-forms/download/" + deliveryId + "/" + secret), f.env);
  assert.equal(replayedInvitationDownload.status, 410, "the completed invitation bearer cannot be reused as a signed-copy credential");
  const signedCopyPath = new URL(signedResult.downloadUrl, "https://gateway.example").pathname;
  const download = await f.router(routeRequest(signedCopyPath), f.env);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/pdf");
  const signedPdf = await PDFDocument.load(await download.arrayBuffer());
  assert.equal(signedPdf.getPageCount(), 3, "the source PDF page must be preserved before signature and audit pages");
  assert.equal(f.records.get(deliveryId).status, "Signed");
  const replay = await f.router(routeRequest("/external-forms/submit/" + deliveryId + "/" + secret, "POST", {
    fullName: "External Signer", declarationAccepted: true, signatureDataUrl: png1x1
  }), f.env);
  assert.equal(replay.status, 410, "a signed bearer link must not accept a second signature");
});

test("Tier 3 delivery sends directly and initiator can revoke its tracked recipient link", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-123", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.delivery.status, "Sent");
  assert.equal(f.messages.length, 1);
  const revoke = await f.router(routeRequest("/external-forms/deliveries/" + result.delivery.id + "/revoke", "POST", {}), f.env);
  assert.equal(revoke.status, 200);
  const secret = result.shareUrl.split("/").at(-1);
  const opened = await f.router(routeRequest("/external-forms/open/" + result.delivery.id + "/" + secret), f.env);
  assert.equal(opened.status, 401);
  assert.equal(f.records.get(result.delivery.id).status, "Revoked");
});

test("Durable Object storage rejects mutation of previously written audit events", async () => {
  const values = new Map();
  const state = { storage: { transaction: async callback => callback({
    get: async key => values.get(key),
    put: async (key, value) => values.set(key, value),
    list: async ({ prefix }) => new Map([...values].filter(([key]) => key.startsWith(prefix)))
  }) } };
  const { ExternalFormDeliveryDurableObject } = await import("../src/externalForms/durableObject.mjs");
  const object = new ExternalFormDeliveryDurableObject(state, {});
  const event = { sequence: 1, action: "CREATED", previousHash: "GENESIS", hash: "a".repeat(64) };
  const record = { id: "d".repeat(32), version: 1, auditEvents: [event] };
  const created = await object.fetch(new Request("https://store.internal/", { method: "POST", body: JSON.stringify({ op: "create", id: record.id, record }) }));
  assert.equal(created.status, 200);
  const tampered = { ...record, version: 2, auditEvents: [{ ...event, action: "ALTERED" }, { sequence: 2, action: "REVOKED", previousHash: event.hash, hash: "b".repeat(64) }] };
  const rejected = await object.fetch(new Request("https://store.internal/", { method: "POST", body: JSON.stringify({ op: "update", id: record.id, expectedVersion: 1, record: tampered }) }));
  assert.equal(rejected.status, 409);
});

test("resend rotates the bearer token and invalidates the previous recipient link", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-resend", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const first = await response.json();
  const oldSecret = first.shareUrl.split("/").at(-1);
  const resentResponse = await f.router(routeRequest("/external-forms/deliveries/" + first.delivery.id + "/resend", "POST", {}), f.env);
  assert.equal(resentResponse.status, 200);
  const resent = await resentResponse.json();
  const newSecret = resent.shareUrl.split("/").at(-1);
  assert.notEqual(newSecret, oldSecret);
  assert.equal(f.messages.length, 2);
  const oldLink = await f.router(routeRequest("/external-forms/open/" + first.delivery.id + "/" + oldSecret), f.env);
  const newLink = await f.router(routeRequest("/external-forms/open/" + first.delivery.id + "/" + newSecret), f.env);
  assert.equal(oldLink.status, 401);
  assert.equal(newLink.status, 200);
});

test("expired recipient links are marked Expired and reminder kill switch performs zero storage reads", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const secret = externalFormRandomToken(32);
  const id = externalFormRandomToken(16);
  f.records.set(id, {
    id, documentId: "grn-expired", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    initiatorUid: "owner-uid", assigneeName: "External Signer", assigneeEmail: "signer@example.org",
    closingDate: "2020-01-01", status: "Sent", version: 1,
    tokenHash: await externalFormSha256(secret), sentVersionHash: "a".repeat(64),
    auditEvents: [{ sequence: 1, action: "CREATED", previousHash: "GENESIS", hash: "b".repeat(64) }]
  });
  const expired = await f.router(routeRequest("/external-forms/open/" + id + "/" + secret), f.env);
  assert.equal(expired.status, 410);
  assert.equal(f.records.get(id).status, "Expired");
  let storageReads = 0;
  const disabledEnv = { EXTERNAL_FORM_DELIVERY_ENABLED: "false", EXTERNAL_FORM_REMINDERS_ENABLED: "true",
    EXTERNAL_FORM_DO: { idFromName: () => "unused", get: () => { storageReads++; throw new Error("should not read"); } } };
  const { runExternalFormReminders } = await import("../src/externalForms/index.mjs");
  assert.deepEqual(await runExternalFormReminders(disabledEnv, async () => {}), { checked: 0, sent: 0 });
  assert.equal(storageReads, 0);
});

test("three-day reminder sends a newly tracked link once and rotates the recipient token", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const createdResponse = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-reminder", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const created = await createdResponse.json();
  const originalHash = f.records.get(created.delivery.id).tokenHash;
  const closing = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  f.records.set(created.delivery.id, { ...f.records.get(created.delivery.id), closingDate: closing });
  const { runExternalFormReminders } = await import("../src/externalForms/index.mjs");
  f.env.EXTERNAL_FORM_REMINDERS_ENABLED = "true";
  const first = await runExternalFormReminders(f.env, async (_env, message) => { f.messages.push(message); });
  assert.deepEqual(first, { checked: 1, sent: 1 });
  assert.notEqual(f.records.get(created.delivery.id).tokenHash, originalHash);
  assert.ok(f.records.get(created.delivery.id).reminderSentAt);
  const second = await runExternalFormReminders(f.env, async (_env, message) => { f.messages.push(message); });
  assert.deepEqual(second, { checked: 1, sent: 0 });
  assert.equal(f.messages.length, 2);
});

test("authenticated email dry-run previews the branded message without sending or storing", async () => {
  const f = externalFormFixture();
  const response = await f.router(routeRequest("/external-forms/dry-run", "POST", {
    documentType: "DONOR_INVOICE_FUND_REQUEST", assigneeName: "External Signer",
    assigneeEmail: "signer@example.org", closingDate: "2027-01-15", note: "Please review."
  }), f.env);
  assert.equal(response.status, 200);
  const preview = await response.json();
  assert.equal(preview.dryRun, true);
  assert.equal(preview.sent, false);
  assert.equal(preview.stored, false);
  assert.equal(preview.wouldSendTo, "signer@example.org");
  assert.match(preview.subject, /IRPA external signature required: INVOICE/);
  assert.match(preview.text, /signature for INVOICE/);
  assert.match(preview.html, /signature for INVOICE/);
  assert.doesNotMatch(preview.text, /DONOR|FUND_REQUEST/);
  assert.match(preview.text, /No sensitive document is attached/);
  assert.equal(f.messages.length, 0);
  assert.equal(f.records.size, 0);
});

test("recipient endpoints enforce per-delivery request rate limits", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-rate-limit", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const created = await response.json();
  const wrongSecret = "0".repeat(64);
  let last;
  for (let attempt = 0; attempt < 31; attempt++) {
    last = await f.router(routeRequest("/external-forms/open/" + created.delivery.id + "/" + wrongSecret), f.env);
  }
  assert.equal(last.status, 429);
});

test("Tier 3 draft delivery can be retried after an SMTP send failure", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const response = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-retry-send", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const created = await response.json();
  f.records.set(created.delivery.id, { ...f.records.get(created.delivery.id), status: "Draft" });
  const retried = await f.router(routeRequest("/external-forms/deliveries/" + created.delivery.id + "/send", "POST", {}), f.env);
  assert.equal(retried.status, 200);
  const result = await retried.json();
  assert.equal(result.delivery.status, "Sent");
  assert.ok(result.shareUrl);
  assert.equal(f.messages.length, 2);
});

test("initiator delivery listing is isolated to the authenticated owner", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  f.records.set("e".repeat(32), {
    id: "e".repeat(32), documentId: "other-owner-document",
    documentType: "GOODS_SERVICES_RECEIVED_NOTE", initiatorUid: "different-owner",
    assigneeName: "Other Signer", assigneeEmail: "other@example.org",
    closingDate: "2027-01-15", status: "Sent", version: 1, tokenHash: "f".repeat(64), auditEvents: []
  });
  const response = await f.router(routeRequest("/external-forms/deliveries"), f.env);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).deliveries, []);
});

test("legacy donor invoice keys remain internal while all external delivery surfaces show INVOICE", async () => {
  const f = externalFormFixture("DONOR_INVOICE_FUND_REQUEST");
  const createdResponse = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "invoice-display", documentType: "DONOR_INVOICE_FUND_REQUEST",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const created = await createdResponse.json();
  assert.equal(created.delivery.documentType, "DONOR_INVOICE_FUND_REQUEST");
  assert.equal(created.delivery.documentTypeLabel, "INVOICE");
  const authorised = await f.router(routeRequest("/external-forms/deliveries/" + created.delivery.id + "/authorise", "POST", {}), f.env);
  assert.equal(authorised.status, 200);
  assert.match(f.messages[0].subject, /INVOICE/);
  assert.doesNotMatch(f.messages[0].subject, /DONOR|FUND_REQUEST/);
  assert.match(f.messages[0].text, /signature for INVOICE/);
  const opened = await f.router(routeRequest("/external-forms/open/" + created.delivery.id + "/" + f.messages[0].text.match(/https:\/\/[^\s]+/)[0].split("/").at(-1)), f.env);
  assert.equal((await opened.json()).delivery.documentType, "INVOICE");
});

test("external delivery cannot be created when the issued source PDF is missing", async () => {
  const f = externalFormFixture("GOODS_SERVICES_RECEIVED_NOTE");
  const router = createExternalFormsRouter({
    authenticateFirebaseRequest: async () => ({ uid: "owner-uid", email: "initiator@irpa.or.tz" }),
    getDocument: async (_env, id) => ({ id, documentType: "GOODS_SERVICES_RECEIVED_NOTE", initiatorUid: "owner-uid", sha256: "a".repeat(64) }),
    smtpSend: async () => { throw new Error("must not send"); }
  });
  const response = await router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "grn-without-pdf", documentType: "GOODS_SERVICES_RECEIVED_NOTE",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /archived source PDF/);
});

test("signature submission is rejected if the archived PDF bytes changed after invitation", async () => {
  const firstPdf = await PDFDocument.create(); firstPdf.addPage([300, 400]);
  const changedPdf = await PDFDocument.create(); changedPdf.addPage([301, 400]);
  const firstBytes = new Uint8Array(await firstPdf.save());
  const changedBytes = new Uint8Array(await changedPdf.save());
  let reads = 0;
  const f = externalFormFixture("REQUEST_FOR_QUOTATION", {
    getDocument: async (_env, id) => ({ id, documentType: "REQUEST_FOR_QUOTATION", initiatorUid: "owner-uid", fileId: "source-drive-file" }),
    loadDocumentPdf: async () => new Uint8Array(reads++ === 0 ? firstBytes : changedBytes)
  });
  const created = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "rfq-version-change", documentType: "REQUEST_FOR_QUOTATION",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  const delivery = await created.json();
  const authorised = await f.router(routeRequest("/external-forms/deliveries/" + delivery.delivery.id + "/authorise", "POST", {}), f.env);
  const secret = (await authorised.json()).shareUrl.split("/").at(-1);
  await f.router(routeRequest("/external-forms/open/" + delivery.delivery.id + "/" + secret), f.env);
  const submitted = await f.router(routeRequest("/external-forms/submit/" + delivery.delivery.id + "/" + secret, "POST", {
    fullName: "External Signer", declarationAccepted: true, signatureDataUrl: png1x1
  }), f.env);
  assert.equal(submitted.status, 409);
  assert.match((await submitted.json()).error, /changed after the invitation/);
  assert.equal(f.archived.length, 0);
});
