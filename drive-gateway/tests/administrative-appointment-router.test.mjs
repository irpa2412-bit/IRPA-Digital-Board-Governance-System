import test from "node:test";
import assert from "node:assert/strict";
import { createAdministrativeAppointmentRouter } from "../src/administrativeAppointmentRouter.mjs";

function setup({ role = "Executive Director", stampedLetter = true } = {}) {
  const writes = [], audits = [];
  const firestoreDocumentToPlain = raw => raw?.plain || null;
  const router = createAdministrativeAppointmentRouter({
    authenticateFirebaseRequest: async () => ({ user_id: "manager-uid", email: "manager@example.test", token: "verified-token", firebaseClaims: {} }),
    getFirebaseProjectId: () => "irpa-test",
    getFirestoreAdminAccessToken: async () => "admin-token",
    getFirestoreDocument: async (_env, path) => {
      if (path === "documents/IRPA-DOC-001" && stampedLetter) return { name: "documents/IRPA-DOC-001", plain: { documentUid: "IRPA-DOC-001", documentType: "Appointment Letter" } };
      return null;
    },
    getFirestoreDocumentsByField: async (_env, collection, field, value) => {
      if (collection === "employees" && field === "uid" && value === "person-uid") return [{ name: "employees/employee-1", plain: { uid: "person-uid", personRef: "people/person-1", tenantId: "irpa" } }];
      if (collection === "members" || collection === "administrativeProfileAppointments") return [];
      return [];
    },
    firestoreDocumentToPlain,
    readAccessAuthoritySession: async () => ({ authorityRole: role }),
    verifyGatewaySigningAuthority: async () => true,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({ "content-type": "application/json" }),
    fetchFn: async (url, options = {}) => {
      if (String(url).includes(":runQuery")) return new Response(JSON.stringify([{
        document: { name: "projects/irpa-test/databases/(default)/documents/pcuTenants/irpa/jobDescriptions/position-1", plain: { positionUid: "PCU-POS-001", status: "ACTIVE", title: "Existing PCU position" } }
      }]), { status: 200, headers: { "content-type": "application/json" } });
      if (String(url).includes("authorityChainInquiryAudit")) audits.push(JSON.parse(options.body));
      else writes.push({ url: String(url), body: JSON.parse(options.body || "{}") });
      return new Response(JSON.stringify({ name: "write-confirmed" }), { status: 200 });
    },
    now: () => new Date("2026-12-29T12:00:00.000Z")
  });
  return { router, writes, audits };
}
function request(body, method = "POST", path = "/api/admin-profile/appointments") {
  return new Request("https://gateway.example.test" + path, {
    method, headers: { "content-type": "application/json", "x-irpa-access-session": "session-1" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {})
  });
}
const body = {
  personUid: "person-uid", positionUid: "PCU-POS-001",
  effectiveFrom: "2026-12-01", effectiveTo: "2027-12-01",
  scope: ["AUTHORIZATION_APPROVALS:APPROVE"],
  appointmentLetterDocumentUid: "IRPA-DOC-001"
};

test("appointment register creates a source-linked record through Gateway and does not activate permissions", async () => {
  const { router, writes, audits } = setup();
  const response = await router(request(body), {});
  const result = await response.json();
  assert.equal(response.status, 201);
  assert.equal(result.ok, true);
  assert.equal(result.appointment.personUid, "person-uid");
  assert.equal(result.appointment.positionUid, "PCU-POS-001");
  assert.match(result.appointment.appointmentUid, /^APPT-20261229-/);
  assert.equal(result.appointment.appointmentLetterDocumentUid, "IRPA-DOC-001");
  assert.equal(result.appointment.permissionsActivated, false);
  assert.equal(result.appointment.authorityActivated, false);
  assert.deepEqual(result.appointment.grantedClaims, []);
  assert.equal(writes.length, 1);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].fields.eventType.stringValue, "APPOINTMENT_CREATED");
});

test("appointment register refuses a document without the system Document UID stamp", async () => {
  const { router, writes } = setup({ stampedLetter: false });
  const response = await router(request(body), {});
  const result = await response.json();
  assert.equal(response.status, 422);
  assert.equal(result.reasonCode, "APPOINTMENT_LETTER_UID_UNRESOLVED");
  assert.equal(writes.length, 0);
});

test("appointment register refuses a caller without a current appointment-administration authority session", async () => {
  const { router, writes } = setup({ role: "Unverified role" });
  const response = await router(request(body), {});
  const result = await response.json();
  assert.equal(response.status, 403);
  assert.equal(result.reasonCode, "APPOINTMENT_ADMIN_AUTHORITY_REQUIRED");
  assert.equal(writes.length, 0);
});

test("appointment register rejects invalid date ranges and missing Position UID", async () => {
  const { router, writes } = setup();
  const response = await router(request({ ...body, positionUid: "", effectiveTo: "2026-01-01" }), {});
  const result = await response.json();
  assert.equal(response.status, 422);
  assert.equal(result.reasonCode, "APPOINTMENT_FIELDS_REQUIRED");
  assert.equal(writes.length, 0);
});
