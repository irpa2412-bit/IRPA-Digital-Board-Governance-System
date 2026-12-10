import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildEsignContext } from "../src/esignContext.mjs";
import { createEnvelope, getCompletedDocumentForOwner, getSigningPdf, openEmailSigning, previewEmailSigning, resendInvitation, revokeInvitation, sign } from "../src/signing.mjs";
import { sha256Hex } from "../src/util.mjs";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test("three sequential email-link signers complete one document independently, including duplicate-email positions", async () => {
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
      completionEmails.push({ to: message.to, finalHash: message.finalHash, byteLength: message.bytes?.byteLength || 0 });
      return { messageId: "mock-completion-" + completionEmails.length };
    },
    logger: { error() {} }
  });

  const sourcePdf = await PDFDocument.create();
  sourcePdf.addPage([595.28, 841.89]);
  const sourceBytes = new Uint8Array(await sourcePdf.save());
  const source = await ctx.storage.put({
    path: "isolated-tests/three-signer-source.pdf",
    bytes: sourceBytes,
    contentType: "application/pdf",
    metadata: { testFixture: true }
  });
  const documentId = "DOC-THREE-SIGNER-E2E";
  await ctx.meta.create("documents", documentId, {
    id: documentId,
    status: "Stored",
    ownerUid: "owner-uid",
    primaryStorageId: source.id,
    sha256: await sha256Hex(sourceBytes),
    fileName: "three-signer-source.pdf",
    title: "Three Signer E2E Fixture",
    classification: "Restricted"
  });

  const created = await createEnvelope(
    ctx,
    { uid: "owner-uid", email: "owner@example.test", name: "Document Owner", isAdmin: false },
    {
      documentId,
      externalReference: "IRPA-THREE-SIGNER-E2E",
      archives: ["board-governance"],
      signingMode: "Sequential",
      signers: [
        { identityType: "email-link", email: "shared@example.test", name: "Signer One", order: 1, role: "Chairperson" },
        { identityType: "email-link", email: "SHARED@example.test", name: "Signer Two", order: 2, role: "Secretary" },
        { identityType: "email-link", email: "third@example.test", name: "Signer Three", order: 3, role: "Treasurer" }
      ],
      fields: [
        { fieldId: "SIGNATURE-ONE", type: "Signature", signerId: "S1", page: 1, x: 10, y: 10, width: 20, height: 8, required: true },
        { fieldId: "SIGNATURE-TWO", type: "Signature", signerId: "S2", page: 1, x: 40, y: 10, width: 20, height: 8, required: true },
        { fieldId: "SIGNATURE-THREE", type: "Signature", signerId: "S3", page: 1, x: 70, y: 10, width: 20, height: 8, required: true }
      ]
    }
  );

  assert.equal(created.status, "Sent");
  assert.equal(invitations.length, 1);
  assert.equal(invitations[0].signerId, "S1");
  const signingResults = [];

  for (let index = 0; index < 3; index += 1) {
    const signerId = "S" + (index + 1);
    const invitation = invitations.find(item => item.signerId === signerId);
    assert.ok(invitation, "the sequential workflow must issue the current signer's own invitation");
    const token = new URL(invitation.link).searchParams.get("emailSignToken");
    assert.ok(token, "the invitation must contain its signer-scoped token");
    const opened = await openEmailSigning(ctx, token, "198.51.100." + (40 + index));
    const fieldId = ["SIGNATURE-ONE", "SIGNATURE-TWO", "SIGNATURE-THREE"][index];
    const savedField = (await ctx.meta.get("envelopes", created.envelopeId)).fields.find(field => field.fieldId === fieldId);
    const result = await sign(ctx, {
      token: opened.sessionToken,
      signature: { type: "drawn", value: PNG },
      fieldApplications: [{
        fieldId,
        confirmed: true,
        page: savedField.page,
        x: savedField.x,
        y: savedField.y,
        width: savedField.width,
        height: savedField.height,
        coordinateSpace: savedField.coordinateSpace,
        value: PNG
      }],
      fieldValues: {},
      signatureConfirmed: true,
      consent: true,
      declarations: { name: ["Signer One", "Signer Two", "Signer Three"][index] }
    });
    signingResults.push(result);
    if (index === 0) {
      await assert.rejects(
        () => revokeInvitation(ctx, { uid: "owner-uid", email: "owner@example.test", name: "Document Owner", isAdmin: false }, created.envelopeId, "S1"),
        /used signing link cannot be revoked/i,
        "the owner must receive the Gateway's explicit refusal after a signer has submitted while later signers remain"
      );
    }
    if (index < 2) {
      assert.equal(result.status, "InProgress");
      assert.equal(result.completed, false);
      const partial = await ctx.meta.get("envelopes", created.envelopeId);
      assert.equal(partial.status, "InProgress");
      assert.equal(partial.signers.filter(signer => signer.status === "Signed").length, index + 1);
      assert.equal(partial.completion, null, "a partial signing set must not create a completed PDF");
      assert.ok(invitations.some(item => item.signerId === "S" + (index + 2)), "the next signer is invited only after the previous signer completes");
    }
  }

  const finalResult = signingResults[2];
  assert.equal(finalResult.status, "Completed");
  assert.equal(finalResult.completed, true);
  const completed = await ctx.meta.get("envelopes", created.envelopeId);
  assert.equal(completed.status, "Completed");
  assert.equal(completed.signers.length, 3);
  assert.deepEqual(completed.signers.map(signer => signer.status), ["Signed", "Signed", "Signed"]);
  assert.equal(completed.events.filter(event => event.type === "signer.signed").length, 3);
  assert.ok(completed.events.some(event => event.type === "envelope.completed"));
  assert.match(completed.completion.finalHash, /^[a-f0-9]{64}$/);
  const finalPdf = await ctx.storage.get(completed.completion.primaryStorageId);
  assert.ok(finalPdf?.byteLength > 1000);
  assert.equal(await sha256Hex(finalPdf), completed.completion.finalHash);

  assert.equal(invitations.length, 3);
  assert.deepEqual(invitations.map(item => item.signerId), ["S1", "S2", "S3"]);
  assert.equal(invitations[0].to.toLowerCase(), invitations[1].to.toLowerCase());
  assert.notEqual(
    new URL(invitations[0].link).searchParams.get("emailSignToken"),
    new URL(invitations[1].link).searchParams.get("emailSignToken"),
    "duplicate-email signer positions must retain distinct signer-scoped links"
  );

  const distributions = await ctx.meta.list("signatureDistributions");
  for (const signerId of ["S1", "S2", "S3"]) {
    const record = distributions.find(item => item.recipientKey === "signer:" + signerId);
    assert.ok(record, "each signer position must have its own completed-document delivery record");
    assert.equal(record.status, "Sent");
    assert.equal(record.acceptedByMailServer, true);
  }
  assert.ok(distributions.some(item => item.recipientKey === "owner:owner-uid"));
  assert.equal(completionEmails.length, 4, "owner plus each signer position receives an independent completed PDF email");
  assert.ok(completionEmails.every(item => item.finalHash === completed.completion.finalHash && item.byteLength > 1000));
});


test("consolidated email-link lifecycle: create, deliver, review, resend, revoke, resubmit, timestamp, complete and archive", async () => {
  const invitations = [];
  const completionEmails = [];
  const now = new Date("2026-12-10T18:00:00.000Z");
  const ctx = buildEsignContext({
    env: { DRIVE_MOCK: "true", IRPA_ENVIRONMENT: "test", IRPA_APP_URL: "https://irpa.example.test" },
    now: () => new Date(now),
    verifyUser: async () => null,
    verifyEmailSignerAuthority: async () => { throw new Error("email-link signing must not invoke an authority-register gate"); },
    sendInvitation: async message => { invitations.push(message); },
    sendCompletionEmail: async message => { completionEmails.push({to:message.to,hash:message.finalHash}); return {messageId:"consolidated-"+completionEmails.length}; },
    logger: { error() {} }
  });
  const sourcePdf = await PDFDocument.create();
  sourcePdf.addPage([595.28, 841.89]);
  const sourceBytes = new Uint8Array(await sourcePdf.save());
  const source = await ctx.storage.put({path:"isolated-tests/consolidated-email-link-source.pdf",bytes:sourceBytes,contentType:"application/pdf",metadata:{testFixture:true}});
  const documentId = "DOC-EMAIL-LINK-CONSOLIDATED";
  await ctx.meta.create("documents",documentId,{id:documentId,status:"Stored",ownerUid:"owner-uid",primaryStorageId:source.id,sha256:await sha256Hex(sourceBytes),fileName:"consolidated-source.pdf",title:"Consolidated Email-link Lifecycle",classification:"Restricted"});
  const owner = {uid:"owner-uid",email:"owner@example.test",name:"Document Owner",isAdmin:false};
  const created = await createEnvelope(ctx,owner,{
    documentId,externalReference:"IRPA-EMAIL-LINK-CONSOLIDATED",archives:["board-governance"],
    signingMode:"Sequential",
    signers:[{identityType:"email-link",email:"external.signer@example.test",name:"External Signer",order:1,role:"Board Secretary"}],
    fields:[
      {fieldId:"SIGNATURE-EXTERNAL",type:"Signature",signerId:"S1",page:1,x:10,y:10,width:25,height:8,required:true},
      {fieldId:"DATE-EXTERNAL",type:"Date",signerId:"S1",page:1,x:45,y:10,width:25,height:6,required:true}
    ]
  });
  assert.equal(created.status,"Sent");
  assert.equal(invitations.length,1);
  const initialToken = new URL(invitations[0].link).searchParams.get("emailSignToken");
  assert.ok(initialToken);
  const preview = await previewEmailSigning(ctx,initialToken);
  assert.equal(preview.signer.identityType,"email-link");
  assert.equal(preview.linkExpiresAt,null);
  assert.equal(preview.canSign,true);
  const reviewPdf = await getSigningPdf(ctx,initialToken,null);
  assert.ok(reviewPdf.bytes.byteLength>100);
  assert.equal(await sha256Hex(reviewPdf.bytes),await sha256Hex(sourceBytes));

  const resent = await resendInvitation(ctx,owner,created.envelopeId,"S1");
  const resentToken = new URL(resent.signingLink).searchParams.get("emailSignToken");
  assert.ok(resentToken);
  assert.notEqual(resentToken,initialToken);
  await assert.rejects(()=>previewEmailSigning(ctx,initialToken),/replaced|newest email/i);
  await revokeInvitation(ctx,owner,created.envelopeId,"S1");
  await assert.rejects(()=>previewEmailSigning(ctx,resentToken));
  const finalResend = await resendInvitation(ctx,owner,created.envelopeId,"S1");
  const activeToken = new URL(finalResend.signingLink).searchParams.get("emailSignToken");
  assert.ok(activeToken);
  assert.notEqual(activeToken,resentToken);

  const opened = await openEmailSigning(ctx,activeToken,"198.51.100.77");
  assert.equal(opened.sessionExpiresAt,null);
  assert.equal(opened.signer.uid,undefined);
  const envelope = await ctx.meta.get("envelopes",created.envelopeId);
  const signatureField = envelope.fields.find(field=>field.fieldId==="SIGNATURE-EXTERNAL");
  const signed = await sign(ctx,{
    token:opened.sessionToken,
    signature:{type:"drawn",value:PNG},
    fieldApplications:[{fieldId:signatureField.fieldId,confirmed:true,page:signatureField.page,x:signatureField.x,y:signatureField.y,width:signatureField.width,height:signatureField.height,coordinateSpace:signatureField.coordinateSpace,value:PNG}],
    fieldValues:{"DATE-EXTERNAL":"untrusted-client-date"},signatureConfirmed:true,consent:true,declarations:{name:"External Signer"}
  });
  assert.equal(signed.status,"Completed");
  assert.equal(signed.completed,true);
  const completed = await ctx.meta.get("envelopes",created.envelopeId);
  assert.equal(completed.status,"Completed");
  assert.equal(completed.signers[0].signedAt,now.toISOString());
  assert.equal(completed.signers[0].fieldValues["DATE-EXTERNAL"],now.toISOString());
  assert.ok(completed.completion.files.some(file=>file.kind==="archive"&&file.archiveKey==="board-governance"));
  const completedCopy = await getCompletedDocumentForOwner(ctx,owner,created.envelopeId);
  assert.equal(completedCopy.hash,completed.completion.finalHash);
  assert.ok(completedCopy.bytes.byteLength>100);
  assert.equal(await sha256Hex(completedCopy.bytes),completed.completion.finalHash);
  assert.equal(completionEmails.length,2,"owner and external signer receive the completed document");
  assert.ok(completionEmails.every(item=>item.hash===completed.completion.finalHash));
  const distribution = await ctx.meta.list("signatureDistributions");
  assert.ok(distribution.some(item=>item.recipientKey==="signer:S1"&&item.status==="Sent"));
  assert.ok(distribution.some(item=>item.recipientKey==="owner:owner-uid"&&item.status==="Sent"));
  await assert.rejects(()=>resendInvitation(ctx,owner,created.envelopeId,"S1"),/completed|cancelled|signed/i);
});
