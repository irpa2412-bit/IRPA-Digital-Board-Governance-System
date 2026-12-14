import test from "node:test";
import assert from "node:assert/strict";
import { handleElectronicStampRoute } from "../src/electronic-stamp/router.mjs";

const ed = { uid: "ed-account", roles: ["Executive Director", "Board Secretary"] };
const secretary = { uid: "secretary-account", roles: ["Board Secretary"] };
function setup(user, authorityRole) {
  const events = [];
  return {
    events,
    context: {
      authenticate: async () => user,
      verifyStampSessionAuthority: async () => authorityRole ? { uid: user.uid, authorityRole } : null,
      verifyExecutiveDirector: async () => {
        if (!user.roles.includes("Executive Director")) {
          throw Object.assign(new Error("not ED"), { status: 403, code: "STAMP_ED_ROLE_REQUIRED" });
        }
        return { authorityRole: "Executive Director" };
      },
      audit: { write: async (id, event) => events.push({ id, event }) },
      clock: () => new Date("2026-12-14T03:00:00.000Z"),
      id: () => "test-id"
    }
  };
}
const request = sessionId => new Request("https://gateway.test/api/electronic-stamp/apply", {
  method: "POST", headers: sessionId ? { "x-irpa-session-id": sessionId } : {}
});
const sessionId = "session-1234567890";

test("module requires both ED account role and ED session authority", async () => {
  const state = setup(ed, "Executive Director");
  const response = await handleElectronicStampRoute(request(sessionId), state.context);
  assert.equal(response.status, 501);
  assert.equal(state.events.length, 0);
});

test("dual-role ED account in Board Secretary session receives reason-coded 403 and audit", async () => {
  const state = setup(ed, "Board Secretary");
  const response = await handleElectronicStampRoute(request(sessionId), state.context);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].event.reasonCode, "STAMP_ED_AUTHORITY_REQUIRED");
});

test("Board Secretary alone cannot use the stamp even with an ED session label", async () => {
  const state = setup(secretary, "Executive Director");
  const response = await handleElectronicStampRoute(request(sessionId), state.context);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "STAMP_ED_ROLE_REQUIRED");
  assert.equal(state.events.length, 1);
});

test("missing session authority is blocked with the gate instruction and audit", async () => {
  const state = setup(ed, null);
  const response = await handleElectronicStampRoute(request(sessionId), state.context);
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(body.error, "Select your access authority first.");
  assert.equal(state.events.length, 1);
});
