import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildEsignContext } from "../src/esignContext.mjs";
import { finalizeEnvelope } from "../src/signing.mjs";
import { persistCompletedSignatureEnvelope } from "../src/signatureMirror.mjs";
import { sha256Hex } from "../src/util.mjs";

const OWNER_UID = "owner-delivery-uid";
const OWNER_EMAIL = "owner-delivery@example.test";
const SIGNED_AT = "2026-12-11T00:00:00.000Z";

async function fixture({ label, signers, recordOrigin = "PRODUCTION" }) {
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]).drawText("IRPA completed signed document: " + label, { x: 40, y: 740 });
  const bytes = new Uint8Array(await pdf.save());
  const hash = await sha256Hex(bytes);
  const portal = new Map();
  const writes = [];
  const externalReference = "IRPA-DELIVERY-" + label.toUpperCase().replace(/[^A-Z0-9-]/g, "-");
  const envelopeId = "ENV-DELIVERY-" + label;
  const documentId = "DOC-DELIVERY-" + label;
  portal.set("signatureEnvelopes/" + externalReference, {
    documentId, envelopeReference: externalReference, title: "Delivery test " + label,
    recordOrigin, trialData: recordOrigin === "TRIAL", status: "In Progress"
  });
  const ctx = buildEsignContext({
    env: { DRIVE_MOCK: "true", IRPA_ENVIRONMENT: "test", IRPA_APP_URL: "https://irpa.example.test" },
    now: () => new Date(SIGNED_AT),
    logger: { error() {}, warn() {} },
    sendCompletionEmail: async () => ({ messageId: "mock-delivery-email" }),
    persistCompletedSignatureEnvelope: async ({ envelope, completion }) => persistCompletedSignatureEnvelope({
      envelope, completion,
      getDocument: async path => portal.get(path) || null,
      updateDocument: async (path, fields) => {
        writes.push({ path, fields });
        portal.set(path, { ...(portal.get(path) || {}), ...fields });
      },
      now: () => SIGNED_AT
    })
  });
  const source = await ctx.storage.put({
    path: "delivery-test/source-" + label + ".pdf",
    bytes, contentType: "application/pdf", metadata: { documentId, ownerUid: OWNER_UID }
  });
  await ctx.meta.create("documents", documentId, {
    id: documentId, ownerUid: OWNER_UID, primaryStorageId: source.id,
    sha256: hash, hash, title: "Delivery test " + label, fileName: "delivery-" + label + ".pdf",
    classification: "Internal", status: "Stored", fileSize: bytes.byteLength
  });
  const envelope = {
    id: envelopeId, externalReference, documentId, documentHash: hash, sha256: hash,
    byteLength: bytes.byteLength, title: "Delivery test " + label, fileName: "delivery-" + label + ".pdf",
    classification: "Internal", dataEnvironment: "TEST", createdBy: OWNER_UID,
    ownerUid: OWNER_UID, ownerEmail: OWNER_EMAIL, ownerName: "Document Owner",
    status: "Completing", signingMode: "Sequential", archiveTargets: ["board-governance"],
    signers: signers.map((signer, index) => ({
      order: index + 1, status: "Signed", signedAt: SIGNED_AT, signatureType: "typed",
      signatureValue: "Confirmed signature " + signer.id, fieldValues: {},
      ...signer
    })),
    fields: [], events: [{
      type: "envelope.created", at: SIGNED_AT, prevHash: "GENESIS", hash: "a".repeat(64)
    }], completion: null
  };
  await ctx.meta.create("envelopes", envelopeId, envelope);
  return { ctx, envelope, portal, writes, bytes, hash, ownerUid: OWNER_UID, externalReference };
}

function myDocumentsRows(portal, uid, recordOrigin) {
  return [...portal.entries()]
    .filter(([path]) => path.startsWith("signatures/"))
    .map(([path, data]) => ({ id: path.slice("signatures/".length), ...data }))
    .filter(row => row.signerUid === uid
      && row.recordOrigin === recordOrigin
      && !row.personalCopyDeleted
      && (row.status === "Signed" || (row.copyRole === "Owner" && row.status === "Completed"))
      && Boolean(row.signerArchiveUrl));
}

async function assertPersonalCopy(f, uid, expectedStatus = "Signed", recordOrigin = "PRODUCTION") {
  const rows = myDocumentsRows(f.portal, uid, recordOrigin);
  assert.equal(rows.length, 1, "My Documents query must return exactly one completed copy for this account");
  const row = rows[0];
  assert.equal(row.status, expectedStatus);
  assert.equal(row.documentId, f.envelope.documentId);
  assert.equal(row.documentTitle, f.envelope.title);
  assert.equal(row.ownerUid, OWNER_UID);
  assert.equal(row.recordOrigin, recordOrigin);
  assert.equal(row.category, "Signed documents");
  assert.equal(row.completedDocumentStatus, "Completed signed");
  const completedEnvelope = await f.ctx.meta.get("envelopes", f.envelope.id);
  const finalHash = completedEnvelope.completion.finalHash;
  assert.equal(row.gatewayDocumentHash, finalHash);
  assert.equal(row.signedDocumentHash, finalHash);
  assert.equal(row.signedAt, SIGNED_AT);
  assert.equal(row.completedAt, SIGNED_AT);
  assert.ok(row.signerArchiveFileId, "a personal Drive copy file ID must be linked");
  assert.equal(row.driveFileId, row.signerArchiveFileId);
  assert.equal(row.completedCopyUrl, row.signerArchiveUrl);
  assert.equal(row.signerArchiveUrl, "https://drive.google.com/file/d/" + encodeURIComponent(row.signerArchiveFileId) + "/view");
  const stored = await f.ctx.storage.get(row.signerArchiveFileId);
  assert.ok(stored instanceof Uint8Array && stored.length > 1000, "the My Documents file must be readable");
  assert.equal(await sha256Hex(stored), finalHash, "the opened/downloaded personal copy must match the completed PDF hash");
  return row;
}

test("DRIVE_MOCK completion writes the owner-only signed copy before the My Documents mirror", async () => {
  const f = await fixture({
    label: "owner-only",
    signers: [{ id: "S1", uid: OWNER_UID, profileUid: OWNER_UID, identityType: "account", email: OWNER_EMAIL, name: "Document Owner", role: "Document Owner" }]
  });
  const result = await finalizeEnvelope(f.ctx, f.envelope.id);
  assert.equal(result.completed, true);
  const row = await assertPersonalCopy(f, OWNER_UID);
  assert.equal(row.copyRole, "Signer");
  assert.ok(f.writes.some(write => write.path === "signatures/gateway-" + f.externalReference + "-" + OWNER_UID));
});

test("DRIVE_MOCK completion writes owner and registered email-link signer copies to their own My Documents", async () => {
  const signerUid = "registered-email-link-signer-uid";
  const f = await fixture({
    label: "owner-plus-email-link",
    signers: [
      { id: "S1", uid: OWNER_UID, profileUid: OWNER_UID, identityType: "account", email: OWNER_EMAIL, name: "Document Owner", role: "Document Owner" },
      { id: "S2", uid: null, profileUid: signerUid, identityType: "email-link", email: "registered-signer@example.test", name: "Registered Signer", role: "Signer" }
    ]
  });
  const result = await finalizeEnvelope(f.ctx, f.envelope.id);
  assert.equal(result.completed, true);
  const ownerRow = await assertPersonalCopy(f, OWNER_UID);
  const signerRow = await assertPersonalCopy(f, signerUid);
  assert.equal(ownerRow.copyRole, "Signer");
  assert.equal(signerRow.signerIdentityType, "email-link");
  assert.equal(signerRow.signerUid, signerUid);
  assert.equal(myDocumentsRows(f.portal, "someone-else-uid", "PRODUCTION").length, 0, "no other account receives the personal copy");
});

test("DRIVE_MOCK completion delivers an email-link signer copy and owner copy without substituting identities", async () => {
  const signerUid = "email-link-profile-uid";
  const f = await fixture({
    label: "email-link-alone",
    signers: [{ id: "S1", uid: null, profileUid: signerUid, identityType: "email-link", email: "registered-signer@example.test", name: "Registered Signer", role: "Signer" }]
  });
  const result = await finalizeEnvelope(f.ctx, f.envelope.id);
  assert.equal(result.completed, true);
  const ownerRow = await assertPersonalCopy(f, OWNER_UID, "Completed");
  const signerRow = await assertPersonalCopy(f, signerUid);
  assert.equal(ownerRow.copyRole, "Owner");
  assert.equal(signerRow.signerIdentityType, "email-link");
  assert.equal(signerRow.signerUid, signerUid);
});

test("DRIVE_MOCK completed-envelope reconciliation is idempotent and repairs the My Documents mirror", async () => {
  const f = await fixture({
    label: "idempotent-reconcile",
    signers: [{ id: "S1", uid: OWNER_UID, profileUid: OWNER_UID, identityType: "account", email: OWNER_EMAIL, name: "Document Owner", role: "Document Owner" }]
  });
  const first = await finalizeEnvelope(f.ctx, f.envelope.id);
  assert.equal(first.completed, true);
  const second = await finalizeEnvelope(f.ctx, f.envelope.id);
  assert.equal(second.completed, true);
  await assertPersonalCopy(f, OWNER_UID);
  const rows = [...f.portal.keys()].filter(path => path.startsWith("signatures/"));
  assert.equal(rows.length, 1, "re-completion must not duplicate the Firestore My Documents record");
  const copies = await f.ctx.meta.list("signaturePersonalCopies");
  assert.equal(copies.filter(row => row.envelopeId === f.envelope.id).length, 1);
});

test("DRIVE_MOCK Trial completion keeps the correct data-environment marker in My Documents", async () => {
  const f = await fixture({
    label: "trial-owner-only",
    recordOrigin: "TRIAL",
    signers: [{ id: "S1", uid: OWNER_UID, profileUid: OWNER_UID, identityType: "account", email: OWNER_EMAIL, name: "Document Owner", role: "Document Owner" }]
  });
  const result = await finalizeEnvelope(f.ctx, f.envelope.id);
  assert.equal(result.completed, true);
  await assertPersonalCopy(f, OWNER_UID, "Signed", "TRIAL");
  assert.equal(myDocumentsRows(f.portal, OWNER_UID, "PRODUCTION").length, 0, "TRIAL records must not leak into ACTUAL/PRODUCTION My Documents");
});
