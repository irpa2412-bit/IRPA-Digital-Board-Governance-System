import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { authorizeStampUser } from "../src/stampAudit.mjs";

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
