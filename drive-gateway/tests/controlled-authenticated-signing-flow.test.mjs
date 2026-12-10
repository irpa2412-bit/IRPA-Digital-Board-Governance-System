import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, PDFName } from "pdf-lib";
import JSZip from "jszip";
import { chainEvents, createEnvelope, declineSigning, getSigningPdf, inspectDocxDocument, openSigning, sign, verifySigningPdf } from "../src/signing.mjs";
import { route } from "../src/router.mjs";
import { sha256Hex } from "../src/util.mjs";

const NOW = new Date("2026-10-07T17:00:00.000Z");
const ORIGINAL = await (async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]);
  pdf.addPage([300, 400]);
  pdf.addPage([300, 400]);
  return pdf.save();
})();
const SIGNATURE_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

async function makeFixture({ signerUid, signerEmail, secondSigner = true } = {}) {
  const secret = "a".repeat(64);
  const tokenHash = await sha256Hex(secret);
  const documentHash = await sha256Hex(ORIGINAL);
  const envelopeId = "ENV-TEST123";
  const signerId = "S1";
  const signers = [
    {
      id: signerId,
      email: signerEmail || "member@example.org",
      name: "Institutional Signer",
      order: 1,
      uid: signerUid,
      identityType: signerUid ? "account" : "email-link",
      ...(signerUid ? {} : { emailLinkStatus: "opened", emailLinkExpiresAt: "2099-01-01T00:00:00.000Z" }),
      status: "Pending",
      tokenHash,
      invitation: "Sent"
    }
  ];
  if (secondSigner) {
    signers.push({
      id: "S2",
      email: "second@example.org",
      name: "Second Signer",
      order: 2,
      uid: "second-user",
      status: "Pending",
      tokenHash: null,
      invitation: "Pending"
    });
  }
  const envelope = {
    id: envelopeId,
    dataEnvironment: "TEST",
    documentId: "DOC-TEST123",
    documentHash,
    title: "Controlled Signing Test",
    fileName: "controlled-test.pdf",
    classification: "Restricted",
    createdBy: "owner-user",
    status: "Sent",
    signers,
    archiveTargets: [],
    createdAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + 86400000).toISOString(),
    events: await chainEvents([], { type: "envelope.created", at: NOW.toISOString(), actor: "owner-user" }),
    completion: null,
    _v: 1
  };
  const state = new Map([["envelopes", envelope], ["documents", {
    id: envelope.documentId,
    status: "Stored",
    ownerUid: envelope.createdBy,
    hash: documentHash,
    primaryStorageId: "original-1"
  }]]);
  const storedFiles = new Map();
  return {
    token: envelopeId + "." + signerId + "." + secret,
    envelope,
    ctx: {
      env: { IRPA_ENVIRONMENT: "test", DRIVE_MOCK: "true" },
      now: () => new Date(NOW),
      config: { appUrl: "https://example.test", ttlDays: 14 },
      logger: { error() {} },
      verifyUser: async () => ({ uid: signerUid, email: signerEmail }),
      meta: {
        async get(collection, id) {
          if (collection === "envelopes" && id === envelopeId) return structuredClone(state.get("envelopes"));
          if (collection === "documents" && id === envelope.documentId) return structuredClone(state.get("documents"));
          return null;
        },
        async update(collection, id, patch, options = {}) {
          const current = state.get(collection);
          if (options.ifVersion != null && current._v !== options.ifVersion) throw new Error("unexpected version conflict");
          const next = { ...current, ...structuredClone(patch), _v: current._v + 1 };
          state.set(collection, next);
        }
      },
      storage: {
        async get(id) {
          if (id === "original-1") return ORIGINAL;
          return storedFiles.get(id) || null;
        },
        async put({bytes}) { const id="stored-test-"+storedFiles.size;storedFiles.set(id,bytes);return {id}; },
        async delete(id) { storedFiles.delete(id); }
      },
      sendInvitation: null,
      allowReturnTokens: true
    }
  };
}

test("Member: unauthenticated and wrong UID cannot open an institutional signing link", async () => {
  const fixture = await makeFixture({ signerUid: "member-uid", signerEmail: "member@example.org" });
  await assert.rejects(
    () => openSigning(fixture.ctx, fixture.token, null),
    error => error.status === 403 && error.message.includes("invited signer")
  );
  await assert.rejects(
    () => openSigning(fixture.ctx, fixture.token, { uid: "other-member", email: "member@example.org" }),
    error => error.status === 403
  );
});

test("Member: matching Firebase UID can open and retrieve the signing PDF", async () => {
  const fixture = await makeFixture({ signerUid: "member-uid", signerEmail: "member@example.org" });
  const opened = await openSigning(fixture.ctx, fixture.token, {
    uid: "member-uid",
    email: "member@example.org"
  });
  assert.equal(opened.canSign, true);
  assert.equal(opened.signer.authenticated, true);

  const pdf = await getSigningPdf(fixture.ctx, fixture.token, {
    uid: "member-uid",
    email: "member@example.org"
  });
  assert.equal(pdf.fileName, "controlled-test.pdf");
  assert.deepEqual(pdf.bytes, ORIGINAL);
});

test("Member: matching UID can complete its signing action and the envelope advances", async () => {
  const fixture = await makeFixture({ signerUid: "member-uid", signerEmail: "member@example.org" });
  const result = await sign(fixture.ctx, { declarations: { name: "Institutional Signer", occupation: "Test Occupation" },
    token: fixture.token,
    signature: { type: "typed", value: "Member Signer" },
    consent: true,
    ip: "127.0.0.1",
    userAgent: "controlled-test",
    user: { uid: "member-uid", email: "member@example.org" }
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, "InProgress");
  assert.equal(result.completed, false);
  assert.equal(fixture.ctx.meta ? (await fixture.ctx.meta.get("envelopes", fixture.envelope.id)).signers[0].status : null, "Signed");
});

test("Employee: matching Firebase UID is accepted; email alone is not an identity substitute", async () => {
  const fixture = await makeFixture({ signerUid: "employee-uid", signerEmail: "employee@example.org" });
  await assert.rejects(
    () => openSigning(fixture.ctx, fixture.token, { uid: "different-uid", email: "employee@example.org" }),
    error => error.status === 403
  );
  const opened = await openSigning(fixture.ctx, fixture.token, {
    uid: "employee-uid",
    email: "employee@example.org"
  });
  assert.equal(opened.signer.authenticated, true);
});

test("Employee: authenticated router path passes the verified UID to open and submit", async () => {
  const fixture = await makeFixture({ signerUid: "employee-uid", signerEmail: "employee@example.org" });
  fixture.ctx.verifyUser = async () => ({ uid: "employee-uid", email: "employee@example.org" });

  const openRequest = new Request("https://example.test/api/sign/open", {
    headers: { "x-signing-token": fixture.token }
  });
  const openResponse = await route(openRequest, fixture.ctx);
  assert.equal(openResponse.status, 200);
  const openBody = await openResponse.json();
  assert.equal(openBody.signer.authenticated, true);
  assert.equal(openBody.canSign, true);

  const submitRequest = new Request("https://example.test/api/sign/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      token: fixture.token,
      signature: { type: "typed", value: "Employee Signer" },
      declarations: { name: "Employee Signer", occupation: "Employee" },
      consent: true
    })
  });
  const submitResponse = await route(submitRequest, fixture.ctx);
  assert.equal(submitResponse.status, 200);
  const submitBody = await submitResponse.json();
  assert.equal(submitBody.ok, true);
  assert.equal(submitBody.status, "InProgress");
});

test("UID-bound signer can decline only with the matching authenticated UID", async () => {
  const fixture = await makeFixture({ signerUid: "member-uid", signerEmail: "member@example.org" });
  await assert.rejects(
    () => declineSigning(fixture.ctx, {
      token: fixture.token,
      reason: "controlled negative-path test",
      user: { uid: "wrong-user" }
    }),
    error => error.status === 403
  );
  const result = await declineSigning(fixture.ctx, {
    token: fixture.token,
    reason: "controlled positive-path test",
    user: { uid: "member-uid" }
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, "Declined");
});

test("Redeemed email-link signer remains usable without a Firebase authentication session", async () => {
  const fixture = await makeFixture({ signerUid: null, signerEmail: "external@example.org" });
  const opened = await openSigning(fixture.ctx, fixture.token, null);
  assert.equal(opened.signer.authenticated, true);
  assert.equal(opened.canSign, true);
  const pdf = await getSigningPdf(fixture.ctx, fixture.token, null);
  assert.deepEqual(pdf.bytes, ORIGINAL);
});


test("Gateway open returns only fields assigned to the authenticated signer", async () => {
  const fixture = await makeFixture({ signerUid:"member-uid", signerEmail:"member@example.org" });
  fixture.envelope.fields = [
    {fieldId:"member-name",type:"Name",page:1,x:10,y:20,width:30,height:8,signerUid:"member-uid",required:true},
    {fieldId:"second-signature",type:"Signature",page:1,x:50,y:20,width:30,height:8,signerUid:"second-user",required:true}
  ];
  const opened = await openSigning(fixture.ctx,fixture.token,{uid:"member-uid",email:"member@example.org"});
  assert.equal(opened.fields.length,1);
  assert.equal(opened.fields[0].fieldId,"member-name");
  assert.equal(opened.fields.some(field=>field.signerUid==="second-user"),false);
});

test("Gateway signing refuses missing required assigned fields before mutating the signer", async () => {
  const fixture = await makeFixture({ signerUid:"member-uid", signerEmail:"member@example.org" });
  fixture.envelope.fields = [
    {fieldId:"approval-reason",type:"Text",page:1,x:10,y:20,width:30,height:8,signerUid:"member-uid",required:true}
  ];
  await assert.rejects(
    () => sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
      token:fixture.token,
      signature:{type:"typed",value:"Member Signer"},
      fieldValues:{},
      consent:true,
      user:{uid:"member-uid",email:"member@example.org"}
    }),
    error=>error.status===400&&error.message.includes("assigned text field")
  );
  const current=await fixture.ctx.meta.get("envelopes",fixture.envelope.id);
  assert.equal(current.signers[0].status,"Pending");
});

test("Gateway signing stores only the authenticated signer's assigned field values", async () => {
  const fixture = await makeFixture({ signerUid:"member-uid", signerEmail:"member@example.org" });
  fixture.envelope.fields = [
    {fieldId:"member-name",type:"Name",page:1,x:10,y:20,width:30,height:8,signerUid:"member-uid",required:true},
    {fieldId:"second-name",type:"Name",page:1,x:50,y:20,width:30,height:8,signerUid:"second-user",required:true}
  ];
  const result=await sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
    token:fixture.token,
    signature:{type:"typed",value:"Member Signer"},
    fieldValues:{"member-name":"Member Name","second-name":"Injected Other Signer"},
    consent:true,
    user:{uid:"member-uid",email:"member@example.org"}
  });
  assert.equal(result.status,"InProgress");
  const current=await fixture.ctx.meta.get("envelopes",fixture.envelope.id);
  assert.deepEqual(current.signers[0].fieldValues,{"member-name":"Member Name"});
  assert.equal(current.signers[0].fieldValues["second-name"],undefined);
});


test("Gateway idempotent signing retry still requires the invited authenticated UID", async () => {
  const fixture = await makeFixture({ signerUid:"member-uid", signerEmail:"member@example.org" });
  await sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
    token:fixture.token,
    signature:{type:"typed",value:"Member Signer"},
    consent:true,
    user:{uid:"member-uid",email:"member@example.org"}
  });
  await assert.rejects(
    () => sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
      token:fixture.token,
      signature:{type:"typed",value:"Member Signer"},
      consent:true,
      user:{uid:"wrong-user",email:"member@example.org"}
    }),
    error=>error.status===403
  );
});


test("Gateway completed-PDF verification accepts the exact hash and rejects tampered bytes", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  const finalHash=await sha256Hex(ORIGINAL);
  fixture.envelope.status="Completed";
  fixture.envelope.completion={finalHash,cryptographicEvidenceIds:["CRYPTO-TEST"]};
  const user={uid:"member-uid",email:"member@example.org"};
  const accepted=await verifySigningPdf(fixture.ctx,fixture.token,user,new Uint8Array(ORIGINAL));
  assert.equal(accepted.verified,true);
  assert.equal(accepted.documentHash,finalHash);
  const tampered=new Uint8Array(ORIGINAL);
  tampered[tampered.length-1]^=1;
  await assert.rejects(
    ()=>verifySigningPdf(fixture.ctx,fixture.token,user,tampered),
    error=>error.status===409&&error.message.includes("does not match")
  );
});

test("Gateway completed-PDF verification requires the invited UID even for a valid hash", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  fixture.envelope.status="Completed";
  fixture.envelope.completion={finalHash:await sha256Hex(ORIGINAL),cryptographicEvidenceIds:[]};
  await assert.rejects(
    ()=>verifySigningPdf(fixture.ctx,fixture.token,{uid:"wrong-user",email:"member@example.org"},new Uint8Array(ORIGINAL)),
    error=>error.status===403
  );
});


test("Production-mode Gateway signing does not require Member/Employee authority verification", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  fixture.ctx.env={DRIVE_MOCK:"false",IRPA_ENVIRONMENT:"staging"};
  fixture.envelope.dataEnvironment="TRIAL";
  const result=await sign(fixture.ctx,{
    declarations:{name:"Institutional Signer",occupation:"Board Member"},
    token:fixture.token,
    signature:{type:"typed",value:"Member Signer"},
    consent:true,
    user:{uid:"member-uid",email:"member@example.org"}
  });
  assert.equal(result.status,"InProgress");
  const current=await fixture.ctx.meta.get("envelopes",fixture.envelope.id);
  assert.equal(current.signers[0].status,"Signed");
  assert.equal(current.signers[0].signerDeclarations.occupation,"Board Member");
  assert.equal(current.signers[0].authorityVerification,null);
  assert.equal(Object.hasOwn(current.events.at(-1),"authoritySourceCollection"),false);
});

test("Gateway signing records the signer's declared occupation without register verification", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  const result=await sign(fixture.ctx,{
    declarations:{name:"Institutional Signer",occupation:"Independent Consultant",capacity:"Technical Adviser"},
    token:fixture.token,
    signature:{type:"typed",value:"Member Signer"},
    consent:true,
    user:{uid:"member-uid",email:"member@example.org"}
  });
  assert.equal(result.status,"InProgress");
  const current=await fixture.ctx.meta.get("envelopes",fixture.envelope.id);
  assert.equal(current.signers[0].signerDeclarations.occupation,"Independent Consultant");
  assert.equal(current.signers[0].signerDeclarations.capacity,"Technical Adviser");
  assert.equal(current.signers[0].authorityVerification,null);
});
 
test("signature application without explicit confirmation is rejected", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org",secondSigner:false});
  fixture.envelope.fields=[{fieldId:"page-three-signature",type:"Signature",page:3,x:20,y:30,width:35,height:10,signerUid:"member-uid",required:true}];
  await assert.rejects(()=>sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
    token:fixture.token,signature:{type:"drawn",value:SIGNATURE_PNG},
    fieldValues:{"page-three-signature":SIGNATURE_PNG},consent:true,
    user:{uid:"member-uid",email:"member@example.org"}
  }),error=>error.status===400&&/confirm/i.test(error.message));
  const current=await fixture.ctx.meta.get("envelopes",fixture.envelope.id);
  assert.equal(current.signers[0].status,"Pending");
});

test("confirmed signature is rendered on the saved third-page field position", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org",secondSigner:false});
  const field={fieldId:"page-three-signature",type:"Signature",page:3,x:20,y:30,width:35,height:10,signerUid:"member-uid",required:true};
  fixture.envelope.fields=[field];
  fixture.envelope.archiveTargets=["completed-signed"];
  const result=await sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
    token:fixture.token,signature:{type:"drawn",value:SIGNATURE_PNG},
    fieldValues:{},fieldApplications:[{...field,x:0.2,y:0.3,width:0.35,height:0.1,coordinateSpace:"visible-page-fraction-v1",confirmed:true,value:SIGNATURE_PNG}],
    signatureConfirmed:true,consent:true,
    user:{uid:"member-uid",email:"member@example.org"}
  });
  assert.equal(result.status,"Completed");
  const current=await fixture.ctx.meta.get("envelopes",fixture.envelope.id);
  assert.equal(current.fields[0].page,3);
  assert.deepEqual(current.signers[0].fieldValues,{"page-three-signature":SIGNATURE_PNG});
  const signed=await getSigningPdf(fixture.ctx,fixture.token,{uid:"member-uid",email:"member@example.org"});
  const pdf=await PDFDocument.load(signed.bytes);
  assert.equal(pdf.getPageCount(),4,"three source pages plus the signature certificate");
  const pageThree=pdf.getPages()[2];
  const xObjects=pageThree.node.Resources()?.lookup(PDFName.of("XObject"));
  assert.ok(xObjects,"the confirmed signature image must be on page 3");
  const pageOne=pdf.getPages()[0];
  const firstPageObjects=pageOne.node.Resources()?.lookup(PDFName.of("XObject"));
  assert.equal(Boolean(firstPageObjects),false,"the page-3 signature must not be moved to page 1");
});

test("a non-assigned signer cannot apply another officer's signature field", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  fixture.envelope.fields=[{fieldId:"other-signature",type:"Signature",page:3,x:20,y:30,width:35,height:10,signerUid:"second-user",required:true}];
  await assert.rejects(()=>sign(fixture.ctx,{declarations:{name:"Institutional Signer",occupation:"Test Occupation"},
    token:fixture.token,signature:{type:"drawn",value:SIGNATURE_PNG},
    fieldApplications:[{fieldId:"other-signature",confirmed:true,page:3,x:20,y:30,width:35,height:10,value:SIGNATURE_PNG}],
    signatureConfirmed:true,consent:true,user:{uid:"member-uid",email:"member@example.org"}
  }),error=>error.status===403);
});

test("Gateway open keeps later signers' assignments hidden while retaining the assigned field page", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  fixture.envelope.fields=[
    {fieldId:"first-signature",type:"Signature",page:3,x:20,y:30,width:35,height:10,signerUid:"member-uid",required:true},
    {fieldId:"later-signature",type:"Signature",page:3,x:60,y:30,width:30,height:10,signerUid:"second-user",required:true}
  ];
  const opened=await openSigning(fixture.ctx,fixture.token,{uid:"member-uid",email:"member@example.org"});
  assert.deepEqual(opened.fields.map(field=>field.fieldId),["first-signature"]);
  assert.equal(opened.fields[0].page,3);
  assert.equal(opened.fields.some(field=>field.signerUid==="second-user"),false);
});


test("later signer cannot retrieve another signer's saved signature through the invitation payload", async () => {
  const fixture=await makeFixture({signerUid:"member-uid",signerEmail:"member@example.org"});
  fixture.envelope.signers[0].order=2;
  fixture.envelope.signers[1].order=1;
  fixture.envelope.signers[1].status="Signed";
  fixture.envelope.signers[1].fieldValues={"prior-signature":SIGNATURE_PNG};
  fixture.envelope.fields=[
    {fieldId:"prior-signature",type:"Signature",page:1,x:10,y:20,width:30,height:8,signerUid:"second-user",required:true},
    {fieldId:"current-signature",type:"Signature",page:3,x:50,y:30,width:30,height:8,signerUid:"member-uid",required:true},
    {fieldId:"future-signature",type:"Signature",page:3,x:70,y:30,width:20,height:8,signerUid:"future-user",required:true}
  ];
  const opened=await openSigning(fixture.ctx,fixture.token,{uid:"member-uid",email:"member@example.org"});
  assert.deepEqual(opened.fields.map(field=>field.fieldId),["current-signature"]);
  assert.deepEqual(opened.appliedFields,[]);
  assert.equal(JSON.stringify(opened).includes(SIGNATURE_PNG),false);
  assert.equal(opened.fields.some(field=>field.fieldId==="future-signature"),false);
});


test("Gateway inspects owned DOCX anchors and creates a signer-mapped DOCX envelope", async () => {
  const fixture = await makeFixture({ signerUid: "member-uid", signerEmail: "member@example.org", secondSigner: false });
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/_rels/document.xml.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>');
  zip.file("word/document.xml", '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>[[SIGN:Chairperson]] [[DATE:Chairperson]] [[INITIAL:Chairperson]]</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
  const docx = await zip.generateAsync({ type: "uint8array" });
  const docxHash = await sha256Hex(docx);
  const originalGet = fixture.ctx.meta.get.bind(fixture.ctx.meta);
  const originalUpdate = fixture.ctx.meta.update.bind(fixture.ctx.meta);
  const created = new Map();
  fixture.ctx.meta.get = async (collection, id) => {
    if (collection === "envelopes" && created.has(id)) return structuredClone(created.get(id));
    const value = await originalGet(collection, id);
    if (collection === "documents" && value) return { ...value, fileName: "controlled-test.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", hash: docxHash, sha256: docxHash };
    return value;
  };
  fixture.ctx.meta.create = async (collection, id, value) => { created.set(id, structuredClone({ ...value, _v: 1 })); };
  fixture.ctx.meta.update = async (collection, id, patch, options = {}) => {
    if (collection === "envelopes" && created.has(id)) {
      const current = created.get(id);
      if (options.ifVersion != null && current._v !== options.ifVersion) throw new Error("unexpected version conflict");
      created.set(id, { ...current, ...structuredClone(patch), _v: current._v + 1 });
      return;
    }
    return originalUpdate(collection, id, patch, options);
  };
  const originalStorageGet = fixture.ctx.storage.get.bind(fixture.ctx.storage);
  fixture.ctx.storage.get = async id => id === "original-1" ? docx : originalStorageGet(id);
  const owner = { uid: "owner-user", email: "owner@example.org", name: "Document Owner" };
  const inspected = await inspectDocxDocument(fixture.ctx, owner, { documentId: "DOC-TEST123" });
  assert.equal(inspected.sha256, docxHash);
  assert.deepEqual(inspected.anchors.map(anchor => anchor.tag), ["[[SIGN:Chairperson]]","[[DATE:Chairperson]]","[[INITIAL:Chairperson]]"]);
  const createdResult = await createEnvelope(fixture.ctx, owner, {
    documentId: "DOC-TEST123",
    signingMode: "Sequential",
    signers: [{ uid: "member-uid", email: "signer@example.org", name: "Test Signer", identityType: "account" }],
    docxAnchorMap: { "[[SIGN:Chairperson]]": "S1", "[[DATE:Chairperson]]": "S1", "[[INITIAL:Chairperson]]": "S1" },
    fields: [],
    archives: ["board-governance"]
  });
  const envelope = created.get(createdResult.envelopeId);
  assert.equal(envelope.documentType, "docx");
  assert.equal(envelope.docxHash, docxHash);
  assert.equal(envelope.docxVersion, 0);
  assert.equal(envelope.docxVersions[0].immutable, true);
  assert.equal(envelope.docxAnchorMap["[[SIGN:Chairperson]]"], "S1");
  assert.equal(envelope.docxAnchorMap["[[DATE:Chairperson]]"], "S1");
  assert.equal(envelope.docxAnchorMap["[[INITIAL:Chairperson]]"], "S1");
  assert.ok(envelope.events.some(event => event.type === "docx.version.original_stored" && event.sha256 === docxHash && event.docVersion === 0));
  assert.equal(createdResult.invitations[0].status, "Sent");
  const tamperedSource = new Uint8Array(docx);tamperedSource[tamperedSource.length-1]^=1;
  fixture.ctx.storage.get = async id => id === "original-1" ? tamperedSource : originalStorageGet(id);
  await assert.rejects(() => sign(fixture.ctx, {
    token: createdResult.tokens[0],
    signature: { type: "drawn", value: SIGNATURE_PNG },
    consent: true,
    declarations: { name: "Test Signer" },
    user: { uid: "member-uid", email: "signer@example.org" }
  }), error => error.status === 409 && /integrity/i.test(error.message));
  assert.equal(created.get(createdResult.envelopeId).signers[0].status, "Pending");
  fixture.ctx.storage.get = async id => id === "original-1" ? docx : originalStorageGet(id);
  const signed = await sign(fixture.ctx, {
    token: createdResult.tokens[0],
    signature: { type: "drawn", value: SIGNATURE_PNG },
    consent: true,
    declarations: { name: "Test Signer" },
    user: { uid: "member-uid", email: "signer@example.org" }
  });
  assert.equal(signed.status, "Completed");
  const completed = created.get(createdResult.envelopeId);
  assert.equal(completed.status, "Completed");
  assert.equal(completed.docxVersion, 1);
  assert.equal(completed.docxVersions.length, 2);
  assert.equal(completed.docxVersions[1].prevHash, docxHash);
  assert.match(completed.docxVersions[1].sha256, /^[a-f0-9]{64}$/);
  assert.ok(completed.events.some(event => event.type === "docx.version.signed" && event.prevHash === docxHash && event.newHash === completed.docxHash));
  assert.equal(await sha256Hex(await fixture.ctx.storage.get(completed.completion.primaryStorageId)), completed.completion.finalHash);
  assert.equal(completed.events.at(-1).type, "envelope.completed");
  const completedBytes=await fixture.ctx.storage.get(completed.docxCurrentStorageId);
  const {inspectDocxAnchors}=await import("../src/docxSigning.mjs");
  assert.deepEqual(await inspectDocxAnchors(completedBytes),[]);
  const completedZip=await JSZip.loadAsync(completedBytes);
  assert.match(await completedZip.file("word/document.xml").async("string"),/2026-10-07T17:00:00.000Z/);
});
