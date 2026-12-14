import test from "node:test";
import assert from "node:assert/strict";
import { makeContext, route } from "../src/router.mjs";
import { isEsignPath } from "../src/esignPathPolicy.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { sha256 } from "../src/stampCore.mjs";
import { PDFDocument } from "pdf-lib";

const ed = { uid: "profile-ed", role: "Executive Director", roles: ["Executive Director"], sessionAuthority:"Executive Director", accessAuthoritySessionId:"ed-session" };
const nonEd = { uid: "profile-secretary", role: "Board Secretary", roles: ["Board Secretary"], sessionAuthority:"Board Secretary", accessAuthoritySessionId:"bs-session" };
const png = () => new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+WQAAAABJRU5ErkJggg==", "base64"));
const jpeg = () => new Uint8Array([0xff,0xd8,0xff,0xd9]);
function setup(user, verifyStampCapability) {
  const meta = memoryMeta(), storage = memoryStorage();
  const ctx = makeContext({
    env: { IRPA_ENVIRONMENT: "test", DRIVE_MOCK: "true" }, meta, storage,
    verifyUser: async request => ({...user,accessAuthoritySessionId:request.headers.get("x-irpa-access-session")||user.accessAuthoritySessionId}),
    verifyStampCapability: verifyStampCapability || (async current => {if(current.sessionAuthority!=="Executive Director"||current.accessAuthoritySessionId!=="ed-session")throw Object.assign(new Error("Stamp capability required"),{status:403,code:"ACCESS_AUTHORITY_CAPABILITY_REQUIRED"});return {authorityRole:"Executive Director",capabilities:["institutional-stamp"],emailVerified:true,disabled:false};}),
    now: () => new Date("2026-12-09T05:00:00.000Z"),
    logger: { error() {} }
  });
  ctx.sessionId=user?.accessAuthoritySessionId||"";
  return { ctx, meta, storage };
}
function request(ctx, path, method = "POST", bytes) {
  return route(new Request("https://gateway.test" + path, {
    method, headers: { "x-irpa-access-session": ctx.sessionId || "ed-session", ...(bytes ? { "content-type": "application/octet-stream" } : {}) },
    body: method === "POST" ? bytes || null : undefined
  }), ctx);
}
const paths = [
  ["/api/admin-profile/upload-stamp-image", "POST"],
  ["/api/admin-profile/set-stamp-ink", "POST"],
  ["/api/admin-profile/disable-stamp-image", "POST"],
  ["/api/admin-profile/stamp-image", "GET"],
  ["/api/admin-profile/remove-stamp-image", "POST"]
];

test("every production canary stamp route passes the Worker e-sign dispatch gate", () => {
  const canaryRoutes = [
    ["/api/admin-profile/upload-stamp-image", "POST"],
    ["/api/admin-profile/set-stamp-ink", "POST"],
    ["/api/admin-profile/stamp-image", "GET"],
    ["/api/admin-profile/disable-stamp-image", "POST"],
    ["/api/admin-profile/remove-stamp-image", "POST"],
    ["/api/documents/CANARY-DOC/stamp", "POST"],
    ["/api/documents/CANARY-DOC/remove-stamp", "POST"],
    ["/api/documents/CANARY-DOC/cleanup-fixture", "POST"]
  ];
  for (const [path, method] of canaryRoutes) {
    assert.equal(isEsignPath(path), true, `Worker dispatch gate excludes ${method} ${path}`);
  }
  assert.deepEqual(paths.map(([path, method]) => [path, method]), [
    ["/api/admin-profile/upload-stamp-image", "POST"],
    ["/api/admin-profile/set-stamp-ink", "POST"],
    ["/api/admin-profile/disable-stamp-image", "POST"],
    ["/api/admin-profile/stamp-image", "GET"],
    ["/api/admin-profile/remove-stamp-image", "POST"]
  ]);
});

async function seed(state) {
  const bytes = png();
  const stored = await state.storage.put({ path: "seed.png", bytes, contentType: "image/png", metadata: {} });
  await state.meta.create("stampAssets", "executive-director", {
    storageId: stored.id, contentType: "image/png", sha256: await sha256(bytes), enabled: true
  });
  return { bytes, stored };
}
test("Executive Director can upload, read status, disable and remove; upload/disable/remove are audited", async () => {
  const state = setup(ed);
  const uploadedBytes = jpeg();
  const uploaded = await request(state.ctx, paths[0][0], "POST", uploadedBytes);
  assert.equal(uploaded.status, 200);
  const uploadBody = await uploaded.json();
  assert.equal(uploadBody.enabled, true);
  const record = await state.meta.get("stampAssets", "executive-director");
  assert.equal(record.contentType, "image/jpeg");
  assert.deepEqual(await state.storage.get(record.storageId), uploadedBytes);

  const fetched = await request(state.ctx, paths[3][0], "GET");
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get("content-type"), "image/jpeg");
  assert.equal(fetched.headers.get("x-irpa-stamp-enabled"), "true");
  assert.deepEqual(new Uint8Array(await fetched.arrayBuffer()), uploadedBytes);

  const disabled = await request(state.ctx, paths[2][0]);
  assert.equal(disabled.status, 200);
  assert.equal((await disabled.json()).enabled, false);
  const disabledRecord = await state.meta.get("stampAssets", "executive-director");
  assert.equal(disabledRecord.enabled, false);

  const removed = await request(state.ctx, paths[4][0]);
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).removed, true);
  assert.equal(await state.meta.get("stampAssets", "executive-director"), null);
  const audits = await state.meta.list("stampAudit");
  assert.deepEqual(audits.map(item => item.action).sort(), [
    "DISABLE_STAMP_IMAGE", "REMOVE_STAMP_IMAGE", "UPLOAD_STAMP_IMAGE"
  ]);
  for (const audit of audits) {
    assert.equal(audit.userUid, ed.uid);
    assert.equal(audit.documentId, "ADMIN_PROFILE");
    assert.match(audit.timestampEAT, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/);
    assert.match(audit.sha256Before, /^[a-f0-9]{64}$/);
    assert.match(audit.sha256After, /^[a-f0-9]{64}$/);
  }
});
test("non-Executive-Director receives 403 on all five profile stamp routes", async () => {
  const state = setup(nonEd);
  for (const [path, method] of paths) {
    const response = await request(state.ctx, path, method, method === "POST" && path.includes("upload") ? png() : undefined);
    assert.equal(response.status, 403, path);
  }
});
test("upload detects content rather than extension and refuses non-PNG/JPEG content", async () => {
  const state = setup(ed);
  const response = await request(state.ctx, paths[0][0], "POST", new Uint8Array([1,2,3,4]));
  assert.equal(response.status, 415);
});
test("a disabled stored stamp is refused by the document stamping route", async () => {
  const state = setup(ed);
  await seed(state);
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 300]);
  const bytes = await pdf.save();
  const stored = await state.storage.put({
    path: "minutes.pdf", bytes, contentType: "application/pdf", metadata: {}
  });
  await state.meta.create("documents", "DOC-123", {
    id: "DOC-123", status: "Stored", ownerUid: ed.uid, fileName: "minutes.pdf",
    primaryStorageId: stored.id, hash: await sha256(bytes)
  });
  await state.meta.update("stampAssets", "executive-director", { enabled: false });
  const response = await request(state.ctx, "/api/documents/DOC-123/stamp", "POST", new TextEncoder().encode("{}"));
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /disabled/);
});

test("dual-role ED upload succeeds through the Gateway resolver even when the local profile projection lacks the ED role", async () => {
  const dualRole = {
    uid: "profile-dual-role-ed",
    role: "Board Member",
    roles: ["Board Secretary"],
    emailVerified: true,
    sessionAuthority:"Executive Director",
    accessAuthoritySessionId:"ed-session"
  };
  const state = setup(dualRole, async user => {
    assert.equal(user.uid, dualRole.uid);
    return { authorityRole: "Executive Director", capabilities: ["institutional-stamp"], emailVerified: true, disabled: false };
  });
  const response = await request(state.ctx, paths[0][0], "POST", png());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  const record = await state.meta.get("stampAssets", "executive-director");
  assert.equal(record.enabled, true);
  const audits = await state.meta.list("stampAudit");
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "UPLOAD_STAMP_IMAGE");
});

test("dual-role account cannot manage the stamp while its selected session is Board Secretary", async () => {
  const dualRole={uid:"profile-dual-role-bs",role:"Executive Director",roles:["Executive Director","Board Secretary"],sessionAuthority:"Board Secretary",accessAuthoritySessionId:"bs-session"};
  const state=setup(dualRole);
  const response=await request(state.ctx,paths[0][0],"POST",png());
  assert.equal(response.status,403);
  const body=await response.json();
  assert.equal(body.code,"ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
  const audits=await state.meta.list("stampAudit");
  assert.equal(audits.length,1);
  assert.equal(audits[0].reasonCode,"ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
});
test("stamp route denies a caller when the Gateway resolver does not find Executive Director authority", async () => {
  const state = setup(nonEd, async () => {
    throw Object.assign(new Error("role mismatch"), { status: 403, code: "ACCESS_AUTHORITY_CAPABILITY_REQUIRED" });
  });
  const response = await request(state.ctx, paths[0][0], "POST", png());
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, "ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
  assert.equal(body.error, "The selected access authority does not have permission to manage institutional stamps.");
  const audits = await state.meta.list("stampAudit");
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "STAMP_AUTHORIZATION_DENIED");
});

test("missing authentication is denied with 401 on stamp upload", async () => {
  const state = setup(null);
  const response = await request(state.ctx, paths[0][0], "POST", png());
  assert.equal(response.status, 401);
});
