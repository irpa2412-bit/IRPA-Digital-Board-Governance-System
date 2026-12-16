import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { makeContext, route } from "../src/router.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { sha256 } from "../src/stampCore.mjs";
import { createStorageReference } from "../src/storageReference.mjs";

const ed = { uid: "stamp-route-ed", role: "Executive Director", roles: ["Executive Director"], sessionAuthority:"Executive Director", accessAuthoritySessionId:"ed-session" };
const nonEd = { uid: "stamp-route-secretary", role: "Board Secretary", roles: ["Board Secretary"], sessionAuthority:"Board Secretary", accessAuthoritySessionId:"bs-session" };
const stateOriginalIds=new Map();

function pngFixture() {
  return new Uint8Array(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+WQAAAABJRU5ErkJggg==",
    "base64"
  ));
}
async function pdfFixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 300]);
  return pdf.save();
}
function setup(user) {
  const meta = memoryMeta();
  const storage = memoryStorage();
  const ctx = makeContext({
    env: { IRPA_ENVIRONMENT: "test", DRIVE_MOCK: "true" },
    meta, storage, verifyUser: async request => ({...user,accessAuthoritySessionId:request.headers.get("x-irpa-access-session")||user.accessAuthoritySessionId}),
    verifyExecutiveDirector: async current => {if(current.sessionAuthority!=="Executive Director"||current.accessAuthoritySessionId!=="ed-session")throw Object.assign(new Error("ED session required"),{status:403,code:"ACCESS_AUTHORITY_MISMATCH"});return {authorityRole:"Executive Director",emailVerified:true,disabled:false};},
    now: () => new Date("2026-12-09T05:00:00.000Z"),
    logger: { error() {} }
  });
  ctx.r2Storage=storage;
  ctx.storageReferences=createStorageReference({drive:storage,r2:storage});
  ctx.accessSessionId=user?.accessAuthoritySessionId||"";
  return { ctx, meta, storage };
}
async function request(ctx, path, body = {}) {
  return route(new Request("https://gateway.test" + path, {
    method: "POST", headers: { "content-type": "application/json", "x-irpa-access-session": ctx.accessSessionId || "ed-session" }, body: JSON.stringify(body)
  }), ctx);
}
async function seed({ meta, storage }, bytes) {
  const original = await storage.put({
    path: "documents/DOC-123.pdf", bytes, contentType: "application/pdf", metadata: {}
  });
  stateOriginalIds.set("DOC-123",original.id);
  const image = await storage.put({
    path: "stamp.png", bytes: pngFixture(), contentType: "image/png", metadata: {}
  });
  await meta.create("stampAssets", "executive-director", {
    storageId: image.id, contentType: "image/png", enabled: true
  });
  await meta.create("documents", "DOC-123", {
    id: "DOC-123", status: "Stored", ownerUid: ed.uid, fileName: "minutes.pdf",
    primaryStorageId: original.id, hash: await sha256(bytes), sha256: await sha256(bytes)
  });
}

test("Executive Director can stamp and remove; both actions write hash-attributed audits", async () => {
  const state = setup(ed);
  const original = await pdfFixture();
  await seed(state, original);

  const stamped = await request(state.ctx, "/api/documents/DOC-123/stamp", {
    placement: { page: 1, x: 20, y: 20, width: 50, height: 30 }
  });
  assert.equal(stamped.status, 200);
  const stampBody = await stamped.json();
  assert.equal(stampBody.ok, true);
  const stampedRecord = await state.meta.get("documents", "DOC-123");
  assert.notEqual(stampedRecord.hash, await sha256(original));
  assert.equal(stampedRecord.sha256, stampBody.sha256, "download integrity metadata must match the stamped bytes");
  assert.ok(stampedRecord.stampOriginalStorageId);

  const removed = await request(state.ctx, "/api/documents/DOC-123/remove-stamp");
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).verified, true);
  const restored = await state.meta.get("documents", "DOC-123");
  assert.equal(restored.hash, await sha256(original));
  assert.equal(restored.sha256, await sha256(original), "download integrity metadata must return to the original bytes");
  assert.deepEqual(await state.storage.get(restored.primaryStorageId), original);
  assert.ok(await state.storage.get(stateOriginalIds.get("DOC-123")),"the immutable original remains stored after stamp removal");

  const audits = await state.meta.list("stampAudit");
  assert.equal(audits.length, 2);
  assert.deepEqual(audits.map(row => row.action).sort(), ["REMOVE_STAMP", "STAMP"]);
  for (const audit of audits) {
    assert.equal(audit.user.uid, ed.uid);
    assert.equal(audit.documentId, "DOC-123");
    assert.match(audit.timestampEAT, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/);
    assert.match(audit.sha256Before, /^[a-f0-9]{64}$/);
    assert.match(audit.sha256After, /^[a-f0-9]{64}$/);
  }
});

test("non-Executive-Director is refused on stamp and remove routes", async () => {
  const state = setup(nonEd);
  for (const path of [
    "/api/documents/DOC-123/stamp",
    "/api/documents/DOC-123/remove-stamp"
  ]) {
    const response = await request(state.ctx, path);
    assert.equal(response.status, 403, path);
  }
});

test("an account holding ED cannot stamp while its selected session is Board Secretary", async () => {
  const dualRole = {uid:"stamp-route-dual",role:"Executive Director",roles:["Executive Director","Board Secretary"],sessionAuthority:"Board Secretary",accessAuthoritySessionId:"bs-session"};
  const state = setup(dualRole);
  const response = await request(state.ctx,"/api/documents/DOC-123/stamp");
  assert.equal(response.status,403);
  const body=await response.json();
  assert.equal(body.code,"ACCESS_AUTHORITY_MISMATCH");
  const audits=await state.meta.list("stampAudit");
  assert.equal(audits.length,1);
  assert.equal(audits[0].action,"STAMP_AUTHORIZATION_DENIED");
  assert.equal(audits[0].reasonCode,"ACCESS_AUTHORITY_MISMATCH");
});

test("legacy .doc is refused with the exact conversion message", async () => {
  const state = setup(ed);
  const original = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const stored = await state.storage.put({
    path: "documents/DOC-123.doc", bytes: original, contentType: "application/msword", metadata: {}
  });
  await state.meta.create("stampAssets", "executive-director", {
    storageId: "unused-stamp", enabled: true
  });
  await state.meta.create("documents", "DOC-123", {
    id: "DOC-123", status: "Stored", ownerUid: ed.uid, fileName: "minutes.doc",
    primaryStorageId: stored.id, hash: await sha256(original)
  });
  const response = await request(state.ctx, "/api/documents/DOC-123/stamp");
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error, "Save as .docx to stamp");
});

test("ED can clean only marked stamp-canary fixture documents and their audit/storage records",async()=>{
  const state=setup(ed);
  const original=await pdfFixture();
  const stored=await state.storage.put({path:"fixture/DOC-STAMP-CANARY-cleanup.pdf",bytes:original,contentType:"application/pdf",metadata:{}});
  await state.meta.create("documents","DOC-STAMP-CANARY-CLEANUP",{id:"DOC-STAMP-CANARY-CLEANUP",status:"Stored",ownerUid:ed.uid,fileName:"fixture.pdf",fixture:true,primaryStorageId:stored.id,archives:[{id:stored.id}]});
  await state.meta.create("stampAudit","AUDIT-CANARY-CLEANUP",{documentId:"DOC-STAMP-CANARY-CLEANUP",action:"STAMP"});
  const response=await request(state.ctx,"/api/documents/DOC-STAMP-CANARY-CLEANUP/cleanup-fixture");
  assert.equal(response.status,200);
  assert.equal((await response.json()).cleaned,true);
  assert.equal(await state.meta.get("documents","DOC-STAMP-CANARY-CLEANUP"),null);
  assert.equal(await state.meta.get("stampAudit","AUDIT-CANARY-CLEANUP"),null);
  assert.equal(await state.storage.get(stored.id),null);
});


test("a non-ED owner may clean only their own marked canary; stamp remains ED-only",async()=>{
  const owner={uid:"stamp-route-procurement",role:"Procurement Manager",roles:["Procurement Manager"],sessionAuthority:"Procurement Manager",accessAuthoritySessionId:"procurement-session"};
  const state=setup(owner);
  const bytes=await pdfFixture();
  const stored=await state.storage.put({path:"fixture/DOC-GOLIVE-CANARY-PO.pdf",bytes,contentType:"application/pdf",metadata:{}});
  await state.meta.create("documents","DOC-GOLIVE-CANARY-PO",{id:"DOC-GOLIVE-CANARY-PO",status:"Stored",ownerUid:owner.uid,fileName:"purchase-order.pdf",fixture:true,primaryStorageId:stored.id});
  const stamp=await request(state.ctx,"/api/documents/DOC-GOLIVE-CANARY-PO/stamp");
  assert.equal(stamp.status,403,"owner-scoped cleanup must not grant stamp authority");
  const cleaned=await request(state.ctx,"/api/documents/DOC-GOLIVE-CANARY-PO/cleanup-fixture");
  assert.equal(cleaned.status,200);
  assert.equal((await cleaned.json()).cleaned,true);
  assert.equal(await state.meta.get("documents","DOC-GOLIVE-CANARY-PO"),null);
  assert.equal(await state.storage.get(stored.id),null);
  const foreign=await state.storage.put({path:"fixture/DOC-GOLIVE-CANARY-FOREIGN.pdf",bytes,contentType:"application/pdf",metadata:{}});
  await state.meta.create("documents","DOC-GOLIVE-CANARY-FOREIGN",{id:"DOC-GOLIVE-CANARY-FOREIGN",status:"Stored",ownerUid:"another-owner",fileName:"foreign.pdf",fixture:true,primaryStorageId:foreign.id});
  const refused=await request(state.ctx,"/api/documents/DOC-GOLIVE-CANARY-FOREIGN/cleanup-fixture");
  assert.equal(refused.status,403);
  assert.ok(await state.meta.get("documents","DOC-GOLIVE-CANARY-FOREIGN"));
  assert.ok(await state.storage.get(foreign.id));
});

test("canary cleanup refuses non-canary IDs and documents not owned by the authenticated ED",async()=>{
  const state=setup(ed);
  const bytes=await pdfFixture();
  for(const [id,ownerUid] of [["DOC-NORMAL-123",ed.uid],["DOC-STAMP-CANARY-FOREIGN","another-user"]]){
    const stored=await state.storage.put({path:"fixture/"+id+".pdf",bytes,contentType:"application/pdf",metadata:{}});
    await state.meta.create("documents",id,{id,status:"Stored",ownerUid,fileName:"fixture.pdf",fixture:true,primaryStorageId:stored.id});
    const response=await request(state.ctx,"/api/documents/"+id+"/cleanup-fixture");
    assert.equal(response.status,403,id);
    assert.ok(await state.meta.get("documents",id));
    assert.ok(await state.storage.get(stored.id));
  }
});

test("ED can stamp and remove a Drive-issued PDF while preserving the immutable source file",async()=>{
  const state=setup(ed),original=await pdfFixture();
  const source=await state.storage.put({path:"issued/DOC-ISSUED-CANARY-1.pdf",bytes:original,contentType:"application/pdf",metadata:{irpaGovernance:true,documentId:"DOC-ISSUED-CANARY-1"}});
  const image=await state.storage.put({path:"stamp/ed.png",bytes:pngFixture(),contentType:"image/png",metadata:{}});
  await state.meta.create("stampAssets","executive-director",{storageId:image.id,contentType:"image/png",enabled:true});
  await state.meta.create("documents","DOC-ISSUED-CANARY-1",{
    id:"DOC-ISSUED-CANARY-1",status:"WORKING",issuanceStatus:"ISSUED",fixture:true,ownerUid:ed.uid,
    fileName:"IRPA-issued.pdf",fileId:source.id,fileUrl:"drive://"+source.id,hash:await sha256(original)
  });
  const stamped=await request(state.ctx,"/api/documents/DOC-ISSUED-CANARY-1/stamp",{
    placement:{page:1,x:20,y:20,width:50,height:30}
  });
  assert.equal(stamped.status,200);
  const stampBody=await stamped.json();
  assert.equal(stampBody.storageProvider,"drive");
  const stampedRecord=await state.meta.get("documents","DOC-ISSUED-CANARY-1");
  assert.notEqual(stampedRecord.fileId,source.id);
  assert.ok(stampedRecord.fileId);
  assert.ok(stampedRecord.webViewLink.includes(stampedRecord.fileId));
  assert.deepEqual(await state.storage.get(source.id),original,"the original Drive file must remain untouched");
  assert.equal(stampedRecord.stampOriginalStorageRef.fileId,source.id);
  const removed=await request(state.ctx,"/api/documents/DOC-ISSUED-CANARY-1/remove-stamp");
  assert.equal(removed.status,200);
  assert.equal((await removed.json()).restoredSha256,await sha256(original));
  const restored=await state.meta.get("documents","DOC-ISSUED-CANARY-1");
  assert.equal(restored.fileId,source.id);
  assert.deepEqual(await state.storage.get(restored.fileId),original);
  assert.deepEqual(await state.storage.get(source.id),original);
  assert.equal((await state.meta.list("stampAudit")).length,2);
  assert.equal(restored.stampHistoryStorageRefs.length,1);
  const stampedFileId=stampedRecord.fileId;
  assert.ok(await state.storage.get(stampedFileId),"the stamped derivative remains available for audit");
  const cleaned=await request(state.ctx,"/api/documents/DOC-ISSUED-CANARY-1/cleanup-fixture");
  assert.equal(cleaned.status,200);
  assert.equal(await state.storage.get(source.id),null,"canary cleanup may delete only its original fixture");
  assert.equal(await state.storage.get(stampedFileId),null,"canary cleanup removes the retained stamped derivative");
});
