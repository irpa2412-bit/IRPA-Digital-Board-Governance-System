import test from "node:test";
import assert from "node:assert/strict";
import { authorizeStampUser, buildAuditEntry, requireExecutiveDirector } from "../src/stampAudit.mjs";
import { HttpError } from "../src/util.mjs";

const sessionRequest = role => new Request("https://gateway.test/api/stamp", { method: "POST", headers: role ? { "x-irpa-session-id": "test-session-1234567890" } : {} });

const executiveDirector = {
  uid: "stamp-audit-ed",
  role: "Executive Director",
  roles: ["Executive Director"]
};

test("Executive Director passes the existing Gateway role resolver", () => {
  assert.equal(requireExecutiveDirector(executiveDirector), executiveDirector);
});

test("every non-Executive-Director role is refused with HTTP 403", () => {
  const otherRoles = [
    "Board Chairperson",
    "Board Secretary",
    "Board Member",
    "Member",
    "Employee",
    "Treasurer",
    "Administrator",
    "Owner",
    "Programme Officer",
    "Director of Internal Oversight",
    "Finance and Administration",
    "Community Development Officer",
    "IT Specialist"
  ];
  for (const role of otherRoles) {
    assert.throws(
      () => requireExecutiveDirector({ uid: "non-ed", role, roles: [role] }),
      error => error.status === 403,
      role
    );
  }
  assert.throws(
    () => requireExecutiveDirector({ uid: "no-role" }),
    error => error.status === 403
  );
});

test("audit entry contains every required field and an EAT timestamp", () => {
  const entry = buildAuditEntry({
    user: executiveDirector,
    documentId: "DOC-123",
    action: "STAMP",
    sha256Before: "a".repeat(64),
    sha256After: "b".repeat(64)
  });
  assert.deepEqual(Object.keys(entry), [
    "user",
    "documentId",
    "action",
    "timestampEAT",
    "sha256Before",
    "sha256After"
  ]);
  assert.equal(entry.user, executiveDirector);
  assert.equal(entry.documentId, "DOC-123");
  assert.equal(entry.action, "STAMP");
  assert.match(entry.timestampEAT, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/);
  assert.equal(entry.sha256Before, "a".repeat(64));
  assert.equal(entry.sha256After, "b".repeat(64));
});

test("Gateway role normalizer accepts array and string forms, trimming and case variants", () => {
  const variants = [
    { uid: "role-array", roles: [" executive director "] },
    { uid: "role-string", roles: "Board Secretary, EXECUTIVE DIRECTOR" },
    { uid: "role-scalar", role: "  executive   director  " },
    { uid: "role-assignment", roleAssignments: [{ title: "Executive Director" }] },
    { uid: "role-selected", selectedRoles: ["Executive Director"] }
  ];
  for (const user of variants) assert.equal(requireExecutiveDirector(user), user);
});

test("disabled and explicitly unverified users cannot pass the stamp policy", () => {
  assert.throws(
    () => requireExecutiveDirector({ uid: "disabled-ed", role: "Executive Director", disabled: true }),
    error => error.status === 403 && error.code === "STAMP_AUTH_ACCOUNT_DISABLED"
  );
  assert.throws(
    () => requireExecutiveDirector({ uid: "unverified-ed", role: "Executive Director", emailVerified: false }),
    error => error.status === 403 && error.code === "STAMP_EMAIL_UNVERIFIED"
  );
});

test("dual-role user is allowed only after the shared Gateway ED resolver confirms the ED role", async () => {
  const user = {
    uid: "dual-role-ed",
    role: "Board Member",
    roles: ["Board Secretary"],
    assignedRoles: "Board Secretary",
    emailVerified: true
  };
  const auditEvents = [];
  const authorized = await authorizeStampUser(user, {
    verifyStampSessionAuthority: async () => ({ authorityRole: "Executive Director" }),
    verifyExecutiveDirector: async caller => {
      assert.equal(caller.uid, user.uid);
      return { authorityRole: " Executive Director ", emailVerified: true, disabled: false };
    },
    meta: { create: async (collection, id, event) => auditEvents.push({ collection, id, event }) }
  }, sessionRequest("Executive Director"));
  assert.equal(requireExecutiveDirector(authorized), authorized);
  assert.ok(authorized.roles.includes("Executive Director"));
  assert.equal(auditEvents.length, 0);
});

test("Board Secretary alone remains denied and creates a structured denial audit event", async () => {
  const user = { uid: "secretary-only", role: "Board Secretary", emailVerified: true };
  const auditEvents = [];
  await assert.rejects(
    authorizeStampUser(user, {
      verifyStampSessionAuthority: async () => ({ authorityRole: "Board Secretary" }),
      verifyExecutiveDirector: async () => {
        throw Object.assign(new HttpError(403, "role mismatch"), { code: "STAMP_ED_ROLE_REQUIRED" });
      },
      meta: { create: async (collection, id, event) => auditEvents.push({ collection, id, event }) }
    }, sessionRequest("Board Secretary")),
    error => error.status === 403 && error.code === "STAMP_ED_AUTHORITY_REQUIRED"
  );
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].event.action, "STAMP_AUTHORIZATION_DENIED");
  assert.equal(auditEvents[0].event.reasonCode, "STAMP_ED_AUTHORITY_REQUIRED");
  assert.equal(auditEvents[0].event.userUid, user.uid);
});
