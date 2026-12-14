import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { authorizeStampUser } from "../src/stampAudit.mjs";
import { EsignRecordDurableObject, readAccessAuthoritySession, writeAccessAuthoritySession } from "../src/esignContext.mjs";

const ed = { uid: "dual-role-ed", role: "Executive Director", roles: ["Executive Director", "Board Secretary"], emailVerified: true };
const secretary = { uid: "secretary-only", role: "Board Secretary", roles: ["Board Secretary"], emailVerified: true };
function request(sessionId = "session-1234567890") {
  return new Request("https://gateway.test/api/electronic-stamp/apply", {
    method: "POST",
    headers: sessionId ? { "x-irpa-session-id": sessionId } : {}
  });
}
function context(selectedRole, user = ed) {
  const audit = [];
  return {
    audit,
    verifyStampSessionAuthority: async (caller, sessionId) => {
      assert.equal(caller.uid, user.uid);
      assert.equal(sessionId, "session-1234567890");
      return selectedRole ? { uid: caller.uid, authorityRole: selectedRole } : null;
    },
    verifyExecutiveDirector: async caller => {
      if (!caller.roles?.includes("Executive Director")) {
        throw Object.assign(new Error("not ED"), { status: 403, code: "STAMP_ED_ROLE_REQUIRED" });
      }
      return { authorityRole: "Executive Director", emailVerified: true, disabled: false };
    },
    meta: { create: async (collection, id, event) => audit.push({ collection, id, event }) }
  };
}

test("ED account with ED-selected current session is allowed", async () => {
  const ctx = context("Executive Director");
  const allowed = await authorizeStampUser(ed, ctx, request());
  assert.equal(allowed.uid, ed.uid);
  assert.equal(allowed.role, "Executive Director");
  assert.equal(ctx.audit.length, 0);
});

test("same dual-role ED account with Board Secretary-selected session is denied and audited", async () => {
  const ctx = context("Board Secretary");
  await assert.rejects(authorizeStampUser(ed, ctx, request()), error =>
    error.status === 403 && error.code === "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(ctx.audit.length, 1);
  assert.equal(ctx.audit[0].event.reasonCode, "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(ctx.audit[0].event.action, "STAMP_AUTHORIZATION_DENIED");
});

test("Board Secretary alone is denied even with a Board Secretary session", async () => {
  const ctx = context("Board Secretary", secretary);
  await assert.rejects(authorizeStampUser(secretary, ctx, request()), error =>
    error.status === 403 && error.code === "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(ctx.audit.length, 1);
});

test("missing session authority is blocked with the exact gate instruction and audit", async () => {
  const ctx = context(null);
  await assert.rejects(authorizeStampUser(ed, ctx, request(null)), error =>
    error.status === 403 && error.code === "STAMP_ED_AUTHORITY_REQUIRED" &&
    error.message === "Select your access authority first.");
  assert.equal(ctx.audit.length, 1);
});

test("authority switch is applied to the next action without stale session authorization", async () => {
  let selected = "Board Secretary";
  const ctx = context(null);
  ctx.verifyStampSessionAuthority = async () => ({ uid: ed.uid, authorityRole: selected });
  await assert.rejects(authorizeStampUser(ed, ctx, request()), error =>
    error.status === 403 && error.code === "STAMP_ED_AUTHORITY_REQUIRED");
  selected = "Executive Director";
  const allowed = await authorizeStampUser(ed, ctx, request());
  assert.equal(allowed.uid, ed.uid);
  assert.equal(allowed.role, "Executive Director");
});

test("access-authority gate updates the server session before changing the active authority", async () => {
  const app = await readFile(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const initialSelection = app.indexOf("await persistSelectedAuthoritySession(role);");
  const initialActivation = app.indexOf("setStoredAuthority(role);", initialSelection);
  const switchedSelection = app.indexOf("await persistSelectedAuthoritySession(authority);");
  const switchedActivation = app.indexOf("setStoredAuthority(authority);", switchedSelection);
  assert.ok(initialSelection >= 0 && initialActivation > initialSelection);
  assert.ok(switchedSelection >= 0 && switchedActivation > switchedSelection);
  assert.ok(app.includes('"/api/session/access-authority"'));
});

test("stamp UI derives visibility only from the current selected authority and offers no authority selector", async () => {
  const ui = await readFile(new URL("../../src/pages/AdministrativeProfiles.jsx", import.meta.url), "utf8");
  assert.match(ui, /const isExecutive=String\(selectedAuthority\|\|""\)\.trim\(\)\.toLowerCase\(\)==="executive director"/);
  assert.match(ui, /\{isExecutive&&<div className="panel"/);
  const start = ui.indexOf('{isExecutive&&<div className="panel"');
  const end = ui.indexOf('<div className="panel"><div className="panel-header"><div><h2>Administrative record directory', start);
  const stampPanel = ui.slice(start, end > start ? end : undefined);
  assert.doesNotMatch(stampPanel, /Board Secretary|Select (?:an )?authority|authority selector|<select[^>]*(?:authority|role)/i);
});

class MemoryDurableObjectNamespace {
  constructor() { this.instances = new Map(); }
  idFromName(name) { return name; }
  get(id) {
    if (!this.instances.has(id)) {
      const records = new Map();
      const state = {
        storage: {
          get: async key => records.get(key),
          put: async (key, value) => { records.set(key, structuredClone(value)); },
          delete: async key => records.delete(key)
        },
        blockConcurrencyWhile: callback => callback()
      };
      this.instances.set(id, new EsignRecordDurableObject(state, {}));
    }
    const instance = this.instances.get(id);
    return { fetch: (url, init) => instance.fetch(new Request(url, init)) };
  }
}

test("strongly consistent ESIGN_DO session store applies authority switches on the very next read", async () => {
  const env = { ESIGN_DO: new MemoryDurableObjectNamespace() };
  const uid = "dual-role-ed";
  const sessionId = "session-1234567890";
  const expiresAtMs = Date.now() + 60_000;
  const write = authorityRole => writeAccessAuthoritySession(env, uid, sessionId, {
    uid, sessionId, authorityRole, pending: false,
    selectedAt: new Date().toISOString(), expiresAtMs
  });

  await write("Executive Director");
  let current = await readAccessAuthoritySession(env, uid, sessionId);
  assert.equal(current.authorityRole, "Executive Director");
  assert.equal(current.version, 1);

  await write("Board Secretary");
  current = await readAccessAuthoritySession(env, uid, sessionId);
  assert.equal(current.authorityRole, "Board Secretary");
  assert.equal(current.version, 2);

  await write("Executive Director");
  current = await readAccessAuthoritySession(env, uid, sessionId);
  assert.equal(current.authorityRole, "Executive Director");
  assert.equal(current.version, 3);
});

test("the next stamp action is denied after ED-to-BS switch and allowed after BS-to-ED switch", async () => {
  const env = { ESIGN_DO: new MemoryDurableObjectNamespace() };
  const ctx = context(null);
  ctx.verifyStampSessionAuthority = (caller, sessionId) => readAccessAuthoritySession(env, caller.uid, sessionId);
  const sessionId = "session-1234567890";
  const setAuthority = authorityRole => writeAccessAuthoritySession(env, ed.uid, sessionId, {
    uid: ed.uid, sessionId, authorityRole, pending: false,
    selectedAt: new Date().toISOString(), expiresAtMs: Date.now() + 60_000
  });

  await setAuthority("Executive Director");
  assert.equal((await authorizeStampUser(ed, ctx, request(sessionId))).role, "Executive Director");

  await setAuthority("Board Secretary");
  await assert.rejects(authorizeStampUser(ed, ctx, request(sessionId)), error =>
    error.status === 403 && error.code === "STAMP_ED_AUTHORITY_REQUIRED");

  await setAuthority("Executive Director");
  assert.equal((await authorizeStampUser(ed, ctx, request(sessionId))).role, "Executive Director");
});

test("stamp session authority no longer reads or writes its selected role through eventually consistent KV", async () => {
  const gateway = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(gateway, /readAccessAuthoritySession\(env, user\.uid, sessionId\)/);
  assert.match(gateway, /writeAccessAuthoritySession\(env, user\.uid, sessionId,/);
  assert.doesNotMatch(gateway, /DRIVE_KV\.(?:get|put)\(["']irpa:access-authority-session:/);
});

