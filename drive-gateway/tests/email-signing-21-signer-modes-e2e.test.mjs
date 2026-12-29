import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildEsignContext } from "../src/esignContext.mjs";
import { createEnvelope, openEmailSigning, sign } from "../src/signing.mjs";
import { sha256Hex } from "../src/util.mjs";

async function fixture(signingMode) {
  const invitations = [];
  const completionEmails = [];
  const ctx = buildEsignContext({
    env: {
      DRIVE_MOCK: "true",
      IRPA_ENVIRONMENT: "test",
      IRPA_APP_URL: "https://irpa.example.test"
    },
    now: () => new Date("2026-12-02T03:00:00.000Z"),
    verifyUser: async () => null,
    verifyEmailSignerAuthority: async () => ({ verified: true, authorityRole: "Signer" }),
    sendInvitation: async message => { invitations.push(message); },
    sendCompletionEmail: async message => {
      completionEmails.push({
        to: message.to,
        finalHash: message.finalHash,
        byteLength: message.bytes?.byteLength || 0
      });
      return { messageId: "mock-completion-" + completionEmails.length };
    },
    logger: { error() {} }
  });

  const sourcePdf = await PDFDocument.create();
  sourcePdf.addPage([595.28, 841.89]);
  const sourceBytes = new Uint8Array(await sourcePdf.save());
  const source = await ctx.storage.put({
    path: "isolated-tests/" + signingMode.toLowerCase() + "-21-signer-source.pdf",
    bytes: sourceBytes,
    contentType: "application/pdf",
    metadata: { testFixture: true }
  });
  const documentId = "DOC-" + signingMode.toUpperCase() + "-21-SIGNER-E2E";
  await ctx.meta.create("documents", documentId, {
    id: documentId,
    status: "Stored",
    ownerUid: "owner-uid",
    primaryStorageId: source.id,
    sha256: await sha256Hex(sourceBytes),
    fileName: "21-signer-source.pdf",
    title: "21 Signer " + signingMode + " E2E Fixture",
    classification: "Restricted"
  });

  const signers = Array.from({ length: 21 }, (_, index) => ({
    identityType: "email-link",
    email: index < 2 ? "shared@example.test" : "signer-" + (index + 1) + "@example.test",
    name: "Signer " + (index + 1),
    order: signingMode === "Parallel" ? 1 : index + 1,
    role: "Signer"
  }));
  const created = await createEnvelope(
    ctx,
    { uid: "owner-uid", email: "owner@example.test", name: "Document Owner", isAdmin: false },
    {
      documentId,
      externalReference: "IRPA-" + signingMode.toUpperCase() + "-21-SIGNER-E2E",
      archives: ["board-governance"],
      signingMode,
      signers
    }
  );
  return { ctx, created, invitations, completionEmails };
}

async function completeSigner(ctx, invitation, index) {
  assert.ok(invitation, "signer " + (index + 1) + " must have an invitation");
  const token = new URL(invitation.link).searchParams.get("emailSignToken");
  assert.ok(token, "invitation must contain its signer-scoped email-link token");
  const opened = await openEmailSigning(ctx, token, "198.51.100." + (index + 1));
  const result = await sign(ctx, {
    token: opened.sessionToken,
    signature: { type: "typed", value: "Signer " + (index + 1) },
    fieldApplications: [],
    fieldValues: {},
    signatureConfirmed: true,
    consent: true,
    declarations: { name: "Signer " + (index + 1) }
  });
  return { result, token };
}

for (const signingMode of ["Sequential", "Parallel"]) {
  test("21 email-link signers complete one document in " + signingMode + " mode", async () => {
    const { ctx, created, invitations, completionEmails } = await fixture(signingMode);
    assert.equal(created.status, "Sent");
    assert.equal(created.invitations.length, 21);

    if (signingMode === "Parallel") {
      assert.equal(invitations.length, 21, "all parallel signers are invited at envelope creation");
      assert.equal(new Set(invitations.map(item => item.signerId)).size, 21);
    } else {
      assert.equal(invitations.length, 1, "sequential mode initially invites only the first position");
      assert.equal(invitations[0].signerId, "S1");
    }

    const usedTokens = new Set();
    const signerOrder = signingMode === "Parallel"
      ? Array.from({ length: 21 }, (_, index) => 20 - index)
      : Array.from({ length: 21 }, (_, index) => index);
    for (let step = 0; step < signerOrder.length; step += 1) {
      const index = signerOrder[step];
      const signerId = "S" + (index + 1);
      const invitation = invitations.find(item => item.signerId === signerId);
      const { result, token } = await completeSigner(ctx, invitation, index);
      assert.ok(!usedTokens.has(token), "each signer position must use a distinct link");
      usedTokens.add(token);

      const envelope = await ctx.meta.get("envelopes", created.envelopeId);
      if (step < 20) {
        assert.equal(result.status, "InProgress");
        assert.equal(result.completed, false);
        assert.equal(envelope.status, "InProgress");
        assert.equal(envelope.signers.filter(signer => signer.status === "Signed").length, step + 1);
        assert.equal(envelope.completion, null);
        if (signingMode === "Sequential") {
          assert.ok(
            invitations.some(item => item.signerId === "S" + (index + 2)),
            "the next sequential signer is invited only after the current signer signs"
          );
        }
      } else {
        assert.equal(result.status, "Completed");
        assert.equal(result.completed, true);
      }
    }

    const completed = await ctx.meta.get("envelopes", created.envelopeId);
    assert.equal(completed.status, "Completed");
    assert.equal(completed.signers.length, 21);
    assert.ok(completed.signers.every(signer => signer.status === "Signed"));
    assert.equal(completed.events.filter(event => event.type === "signer.signed").length, 21);
    assert.ok(completed.events.some(event => event.type === "envelope.completed"));
    assert.match(completed.completion.finalHash, /^[a-f0-9]{64}$/);
    const finalPdf = await ctx.storage.get(completed.completion.primaryStorageId);
    assert.ok(finalPdf?.byteLength > 1000);
    assert.equal(await sha256Hex(finalPdf), completed.completion.finalHash);

    assert.equal(invitations.length, 21);
    assert.equal(new Set(invitations.map(item => item.signerId)).size, 21);
    const first = invitations.find(item => item.signerId === "S1");
    const second = invitations.find(item => item.signerId === "S2");
    assert.equal(first.to.toLowerCase(), second.to.toLowerCase());
    assert.notEqual(
      new URL(first.link).searchParams.get("emailSignToken"),
      new URL(second.link).searchParams.get("emailSignToken"),
      "two signer positions sharing a mailbox must retain distinct tokens"
    );

    const distributions = await ctx.meta.list("signatureDistributions");
    for (let index = 1; index <= 21; index += 1) {
      const record = distributions.find(item => item.recipientKey === "signer:S" + index);
      assert.ok(record, "completed-document distribution must retain signer position S" + index);
      assert.equal(record.status, "Sent");
      assert.equal(record.acceptedByMailServer, true);
    }
    assert.ok(distributions.some(item => item.recipientKey === "owner:owner-uid"));
    assert.equal(completionEmails.length, 22, "owner plus 21 signer positions receive independent completion emails");
    assert.ok(completionEmails.every(item =>
      item.finalHash === completed.completion.finalHash && item.byteLength > 1000
    ));
  });
}
