import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildEsignContext } from "../src/esignContext.mjs";
import { createEnvelope, openEmailSigning, sign, revokeInvitation, voidEnvelope } from "../src/signing.mjs";
import { sha256Hex } from "../src/util.mjs";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const OWNER = { uid: "owner-uid", email: "owner@example.test", name: "Document Owner", isAdmin: false };

async function setup({ pages = 1, identity = "account", archive = "board-governance" } = {}) {
  const invitations = [];
  const completionEmails = [];
  const ctx = buildEsignContext({
    env: { DRIVE_MOCK: "true", IRPA_ENVIRONMENT: "test", IRPA_APP_URL: "https://irpa.example.test" },
    now: () => new Date("2026-12-10T20:00:00.000Z"),
    verifyUser: async () => null,
    verifyEmailSignerAuthority: async () => { throw new Error("email-link signing must not consult an authority register"); },
    sendInvitation: async message => { invitations.push(message); },
    sendCompletionEmail: async message => { completionEmails.push(message); return { messageId: "mock-completion-" + completionEmails.length }; },
    logger: { error() {} }
  });
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage([595.28, 841.89]);
  const bytes = new Uint8Array(await pdf.save());
  const source = await ctx.storage.put({ path: "isolated-tests/signing-view-optional-" + pages + "-" + identity + ".pdf", bytes, contentType: "application/pdf", metadata: { testFixture: true } });
  const documentId = "DOC-OPTIONAL-" + pages + "-" + identity.toUpperCase();
  await ctx.meta.create("documents", documentId, {
    id: documentId, status: "Stored", ownerUid: OWNER.uid, primaryStorageId: source.id,
    sha256: await sha256Hex(bytes), fileName: "optional-view-source.pdf",
    title: "Optional View Signing E2E", classification: "Restricted"
  });
  const signer = identity === "account"
    ? { identityType: "account", uid: OWNER.uid, email: OWNER.email, name: OWNER.name, order: 1, role: "Document Owner" }
    : { identityType: "email-link", email: "external.signer@example.test", name: "External Signer", order: 1, role: "Signer" };
  const signerId = "S1";
  const page = pages;
  const created = await createEnvelope(ctx, OWNER, {
    documentId, externalReference: "IRPA-OPTIONAL-" + pages + "-" + identity,
    archives: [archive], signingMode: "Sequential",
    ...(identity === "account" ? { ownerPreSignEmail: OWNER.email, ownerPreSignSignerId: signerId } : {}),
    signers: [signer],
    fields: [
      { fieldId: "SIGNATURE-1", type: "Signature", signerId, page, x: 10, y: 10, width: 25, height: 8, required: true },
      { fieldId: "DATE-1", type: "Date", signerId, page, x: 45, y: 10, width: 20, height: 6, required: true }
    ]
  });
  return { ctx, created, invitations, completionEmails, page, signerId };
}

async function complete(ctx, created, identity) {
  let token;
  let user;
  if (identity === "account") {
    token = created.ownerSigningToken;
    user = { uid: OWNER.uid };
  } else {
    const invitation = (await ctx.meta.get("envelopes", created.envelopeId));
    const sent = invitation.signers[0];
    const emailLink = (await ctx.meta.list("emailSigningLinks")).find(x => x.envelopeId === created.envelopeId && x.signerId === sent.id);
    // The fixture's invitation URL is the authoritative token source.
    token = emailLink?.urlToken;
  }
  if (identity === "email-link") {
    const invitationUrl = arguments[3];
    token = invitationUrl;
  }
  const opened = identity === "email-link" ? await openEmailSigning(ctx, token, "198.51.100.91") : null;
  const sessionToken = identity === "email-link" ? opened.sessionToken : token;
  const result = await sign(ctx, {
    token: sessionToken, ...(user ? { user } : {}),
    signature: { type: "drawn", value: PNG },
    fieldApplications: [{ fieldId: "SIGNATURE-1", confirmed: true, page: Number((await ctx.meta.get("envelopes", created.envelopeId)).fields.find(x => x.fieldId === "SIGNATURE-1").page), x: 0.1, y: 0.1, width: 0.25, height: 0.08, coordinateSpace: "visible-page-fraction-v1", value: PNG }],
    fieldValues: { "DATE-1": "2026-12-10" }, signatureConfirmed: true, consent: true, declarations: { name: identity === "account" ? OWNER.name : "External Signer" }
  });
  return { result, sessionToken };
}

async function assertCompletedAndArchived(f, identity) {
  const envelope = await f.ctx.meta.get("envelopes", f.created.envelopeId);
  assert.equal(envelope.status, "Completed");
  assert.equal(envelope.signers.length, 1, "there is no next signer");
  assert.equal(envelope.signers[0].status, "Signed");
  assert.ok(envelope.events.some(event => event.type === "envelope.completed"));
  assert.equal(envelope.events.some(event => /view|review/i.test(event.type)), false, "no document-view or review event is recorded");
  assert.ok(envelope.completion.files.some(file => file.kind === "archive" && file.archiveKey === "board-governance"));
  const stored = await f.ctx.storage.get(envelope.completion.primaryStorageId);
  assert.ok(stored?.byteLength > 1000);
  assert.equal(await sha256Hex(stored), envelope.completion.finalHash);
  if (identity === "account") {
    assert.equal(f.invitations.length, 0, "owner-only completion sends no signing invitation");
    assert.equal(f.completionEmails.length, 0, "owner-only completion sends no email");
  }
}

test("Gateway DRIVE_MOCK: owner-only one-page PDF completes without a next signer, email, or view/review event", async () => {
  const f = await setup({ pages: 1, identity: "account" });
  assert.equal(f.created.status, "Awaiting Owner Signature");
  assert.ok(f.created.ownerSigningToken);
  const { result } = await complete(f.ctx, f.created, "account");
  assert.equal(result.status, "Completed");
  assert.equal(result.completed, true);
  await assertCompletedAndArchived(f, "account");
  const again = await sign(f.ctx, { token: f.created.ownerSigningToken, user: { uid: OWNER.uid }, signature: { type: "drawn", value: PNG }, fieldApplications: [], fieldValues: {}, signatureConfirmed: true, consent: true, declarations: { name: OWNER.name } });
  assert.equal(again.idempotent, true, "repeat Submit after signing is safe and idempotent");
  await assert.rejects(() => voidEnvelope(f.ctx, OWNER, f.created.envelopeId, "post-sign test"), /completed envelope cannot be voided/i);
});

test("Gateway DRIVE_MOCK: owner-only two-page PDF completes without a next signer, email, or view/review event", async () => {
  const f = await setup({ pages: 2, identity: "account" });
  const { result } = await complete(f.ctx, f.created, "account");
  assert.equal(result.status, "Completed");
  await assertCompletedAndArchived(f, "account");
});

test("Gateway DRIVE_MOCK: email-link signer alone on one page completes without a next signer or view/review event", async () => {
  const f = await setup({ pages: 1, identity: "email-link" });
  assert.equal(f.invitations.length, 1);
  const token = new URL(f.invitations[0].link).searchParams.get("emailSignToken");
  assert.ok(token);
  const opened = await openEmailSigning(f.ctx, token, "198.51.100.92");
  const envelope = await f.ctx.meta.get("envelopes", f.created.envelopeId);
  const signatureField = envelope.fields.find(field => field.fieldId === "SIGNATURE-1");
  const result = await sign(f.ctx, {
    token: opened.sessionToken, signature: { type: "drawn", value: PNG },
    fieldApplications: [{ fieldId: signatureField.fieldId, confirmed: true, page: signatureField.page, x: signatureField.x, y: signatureField.y, width: signatureField.width, height: signatureField.height, coordinateSpace: signatureField.coordinateSpace, value: PNG }],
    fieldValues: { "DATE-1": "2026-12-10" }, signatureConfirmed: true, consent: true, declarations: { name: "External Signer" }
  });
  assert.equal(result.status, "Completed");
  assert.equal(result.completed, true);
  await assertCompletedAndArchived(f, "email-link");
  await assert.rejects(() => revokeInvitation(f.ctx, OWNER, f.created.envelopeId, "S1"), /completed|signed|cancelled/i);
});
