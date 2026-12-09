import test from "node:test";
import assert from "node:assert/strict";
import { buildAuditEntry, requireExecutiveDirector } from "../src/stampAudit.mjs";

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
