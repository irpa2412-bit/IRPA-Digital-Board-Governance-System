import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthenticatedLoginContext, createLoginContextRoute } from "../src/loginContext.mjs";

function document(id, fields) {
  return { name: `projects/staging/databases/(default)/documents/${id}`, fields };
}
const plain = value => value?.fields || null;

test("current ED appointment is the sole recognised role when linked Member and co-held Employee records exist", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "uid-1", email: "daniel@example.test",
    firebaseClaims: { admin: true, irpaRoles: ["Board Secretary", "Finance Manager"] },
    adminDocument: document("adminProfiles/uid-1", { active: true, email: "daniel@example.test" }),
    memberDocuments: [document("members/member-1", { uid: "uid-1", status: "Active", role: "Board Member", boardPosition: "Board Secretary" })],
    employeeDocuments: [
      document("employees/finance-1", { uid: "uid-1", authUid: "uid-1", status: "Active", role: "Finance Manager", recordOrigin: "TRIAL" }),
      document("employees/employee-1", { uid: "PCU-ED-0001", administratorUid: "uid-1", status: "Active", role: "Finance Manager",
        currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2025-01-01", effectiveTo: "2027-12-31" } })
    ],
    toPlain: plain,
    now: new Date("2027-01-02T00:00:00.000Z")
  });
  assert.equal(result.ok, true);
  assert.equal(result.uid, "uid-1");
  assert.equal(result.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(result.identityLinkType, "ADMINISTRATOR_LINK");
  assert.equal(result.member, null, "a linked Board Secretary Member record is not merged into the ED account's authority");
  assert.equal(result.employee.id, "employee-1");
  assert.deepEqual(result.roles, ["Executive Director"]);
  assert.deepEqual(result.authorities.map(item => item.role), ["Executive Director"]);
  assert.equal(result.recognisedRole, "Executive Director");
  assert.equal(result.linkedRecords.length, 3, "linked records remain separately inspectable without merging their roles");
  assert.ok(result.linkedRecords.some(item => item.collection === "members" && item.role === "Board Secretary"));
  assert.ok(result.linkedRecords.some(item => item.collection === "employees" && item.isTest === true));
  assert.match(result.testAuditNote, /TEST account\/register record/);
  assert.equal(result.testAccount, false, "mixed production and TEST records are not relabelled as one TEST account");
});

test("email-only Member and Employee matches are not accepted as the authenticated owner's profiles", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "owner-uid", email: "shared@example.test",
    memberDocuments: [document("members/legacy-member", { email: "shared@example.test", status: "Active", role: "Board Member" })],
    employeeDocuments: [document("employees/legacy-employee", { email: "shared@example.test", status: "Active", role: "Executive Director" })],
    toPlain: plain
  });
  assert.equal(result.member, null);
  assert.equal(result.employee, null);
  assert.equal(result.identityResolution, "NONE");
  assert.deepEqual(result.authorities, []);
});

test("explicit Administrator-to-Employee link is retained without treating the Employee UID as the administrator UID", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "admin-owner-uid", email: "admin@example.test",
    employeeDocuments: [document("employees/ed-record", {
      uid: "employee-account-uid", administratorUid: "admin-owner-uid",
      status: "Active", role: "Executive Director"
    })],
    toPlain: plain
  });
  assert.equal(result.employee.id, "ed-record");
  assert.equal(result.employee.uid, "employee-account-uid");
  assert.equal(result.identityResolution, "ADMINISTRATOR_LINK");
  assert.equal(result.roles.includes("Executive Director"), false, "a top-level legacy role cannot substitute for a current appointment");
});

test("active Finance appointment titles are exposed as explicit Employee Register authority roles", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "finance-director-uid", email: "finance-director@example.test",
    employeeDocuments: [document("employees/finance-director", {
      uid: "finance-director-uid", status: "Active", title: "Director Finance & Administration",
      department: "Finance & Administration", unit: "Finance Unit"
    })],
    toPlain: plain
  });
  assert.ok(result.roles.includes("Director Finance & Administration"));
  assert.ok(result.employee.roles.includes("Director Finance & Administration"));
  assert.ok(result.authorities.some(item => item.role === "Director Finance & Administration" && item.source === "Employee Register"));
});

test("inactive institutional records do not create authorities", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "uid-2", email: "inactive@example.test",
    memberDocuments: [document("members/member-2", { status: "Suspended", role: "Board Member" })],
    employeeDocuments: [document("employees/employee-2", { employmentStatus: "Inactive", role: "Finance Manager" })],
    toPlain: plain
  });
  assert.equal(result.member, null);
  assert.equal(result.employee, null);
  assert.deepEqual(result.roles, []);
  assert.deepEqual(result.authorities, []);
  assert.equal(result.identityResolution, "NONE");
});

test("configured claims and register roles are de-duplicated by authority ID", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "uid-3", email: "member@example.test",
    firebaseClaims: { irpaRoles: ["Finance Manager"] },
    memberDocuments: [document("members/member-3", { uid: "uid-3", status: "Active", role: "Finance Manager", department: "Finance" })],
    toPlain: plain
  });
  assert.equal(result.authorities.filter(item => item.role === "Finance Manager").length, 1);
  assert.equal(result.authorities[0].source, "Gateway Configuration");
});

test("login context route returns 401 when Firebase authentication fails", async () => {
  const route = createLoginContextRoute({
    authenticateFirebaseRequest: async () => { throw new Error("Firebase authentication is required."); },
    getFirestoreAdminAccessToken: async () => "unused",
    getFirestoreDocument: async () => null,
    getFirestoreDocumentsByField: async () => [],
    firestoreDocumentToPlain: plain,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    corsHeaders: () => ({})
  });
  const response = await route(new Request("https://gateway.test/api/auth/login-context", { method: "POST" }), {});
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /Authentication is required/);
});

test("login context route resolves linked administrator Employee record and uses server-side Firestore identity", async () => {
  const calls = [];
  const route = createLoginContextRoute({
    authenticateFirebaseRequest: async (_request, _env, options) => {
      assert.equal(options.skipActivation, true);
      return { user_id: "admin-uid", email: "admin@example.test", firebaseClaims: { admin: true, name: "Admin Name" } };
    },
    getFirestoreAdminAccessToken: async () => "server-token",
    getFirestoreDocument: async (_env, path, token) => {
      assert.equal(token, "server-token");
      if (path === "adminProfiles/admin-uid") return document("adminProfiles/admin-uid", { active: true, name: "Admin Name" });
      return null;
    },
    getFirestoreDocumentsByField: async (_env, collection, field, value, token, limit) => {
      calls.push({ collection, field, value, token, limit });
      if (collection === "employees" && field === "administratorUid") return [document("employees/linked-employee", { uid: "different-uid", administratorUid: "admin-uid", status: "Active", role: "Executive Director" })];
      return [];
    },
    firestoreDocumentToPlain: plain,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    corsHeaders: () => ({})
  });
  const response = await route(new Request("https://gateway.test/api/auth/login-context", { method: "POST" }), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.identityResolution, "ADMINISTRATOR_LINK");
  assert.equal(body.employee.id, "linked-employee");
  assert.ok(calls.some(item => item.field === "administratorUid" && item.limit === 10));
});

test("login context route rejects non-POST methods", async () => {
  const route = createLoginContextRoute({
    authenticateFirebaseRequest: async () => { throw new Error("Should not authenticate GET."); },
    getFirestoreAdminAccessToken: async () => "unused",
    getFirestoreDocument: async () => null,
    getFirestoreDocumentsByField: async () => [],
    firestoreDocumentToPlain: plain,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    corsHeaders: () => ({})
  });
  const response = await route(new Request("https://gateway.test/api/auth/login-context", { method: "GET" }), {});
  assert.equal(response.status, 405);
});


test("login context resolves Employee Register records through an explicit authUid when uid is an institutional identifier", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-ed-uid", email: "daniel@example.test",
    employeeDocuments: [document("employees/ed-pcu-record", {
      uid: "PCU-IRPA-ED-0001", authUid: "firebase-ed-uid", status: "Active",
      role: "Executive Director", currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2026-01-01" }
    })],
    toPlain: plain
  });
  assert.equal(result.employee.uid, "PCU-IRPA-ED-0001");
  assert.equal(result.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(result.identityLinkType, "UID");
  assert.ok(result.authorities.some(item => item.role === "Executive Director" && item.source === "Employee Register"));
});

test("login context recognises an explicit Administrator-to-Employee identity link", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-admin-uid", email: "daniel@example.test",
    adminDocument: document("adminProfiles/firebase-admin-uid", { active: true }),
    employeeDocuments: [document("employees/ed-pcu-record", {
      uid: "PCU-IRPA-ED-0001", administratorUid: "firebase-admin-uid", status: "Active",
      role: "Executive Director", currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2026-01-01" }
    })],
    toPlain: plain
  });
  assert.equal(result.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(result.identityLinkType, "ADMINISTRATOR_LINK");
  assert.equal(result.employee.uid, "PCU-IRPA-ED-0001");
  assert.ok(result.authorities.some(item => item.role === "Executive Director" && item.source === "Employee Register"));
});

test("login context route queries Employee Register authUid and userUid identity links", async () => {
  const calls = [];
  const route = createLoginContextRoute({
    authenticateFirebaseRequest: async () => ({ user_id: "firebase-ed-uid", email: "daniel@example.test" }),
    getFirestoreAdminAccessToken: async () => "server-token",
    getFirestoreDocument: async (_env, path) => path === "adminProfiles/firebase-ed-uid"
      ? document("adminProfiles/firebase-ed-uid", { active: false }) : null,
    getFirestoreDocumentsByField: async (_env, collection, field, value) => {
      calls.push({ collection, field, value });
      if (collection === "employees" && field === "authUid" && value === "firebase-ed-uid")
        return [document("employees/ed-pcu-record", { uid: "PCU-IRPA-ED-0001", authUid: "firebase-ed-uid", status: "Active", role: "Executive Director", currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2026-01-01" } })];
      return [];
    },
    firestoreDocumentToPlain: plain,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    corsHeaders: () => ({})
  });
  const response = await route(new Request("https://gateway.test/api/auth/login-context", { method: "POST" }), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(body.identityLinkType, "UID");
  assert.equal(body.employee.uid, "PCU-IRPA-ED-0001");
  assert.ok(body.authorities.some(item => item.role === "Executive Director" && item.source === "Employee Register"));
  assert.ok(calls.some(item => item.field === "authUid" && item.value === "firebase-ed-uid"));
});


test("login context keeps the current ED appointment separate from a co-held Finance Manager record", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-ed-uid", email: "daniel@example.test",
    adminDocument: document("adminProfiles/firebase-ed-uid", { active: true }),
    employeeDocuments: [
      document("employees/finance-record", {
        uid: "firebase-ed-uid", status: "Active", role: "Finance Manager"
      }),
      document("employees/ed-pcu-record", {
        uid: "PCU-IRPA-ED-0001", administratorUid: "firebase-ed-uid", status: "Active",
        currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2026-01-01" }
      })
    ],
    toPlain: plain
  });
  assert.equal(result.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(result.identityLinkType, "ADMINISTRATOR_LINK");
  assert.equal(result.employee.id, "ed-pcu-record");
  assert.deepEqual(result.roles, ["Executive Director"]);
  assert.deepEqual(result.authorities.map(item => item.role), ["Executive Director"]);
  assert.equal(result.recognisedRole, "Executive Director");
});

test("login context route queries an explicit ED administrator link even when a direct Finance record exists", async () => {
  const calls = [];
  const route = createLoginContextRoute({
    authenticateFirebaseRequest: async () => ({ user_id: "firebase-ed-uid", email: "daniel@example.test" }),
    getFirestoreAdminAccessToken: async () => "server-token",
    getFirestoreDocument: async (_env, path) => {
      if (path === "adminProfiles/firebase-ed-uid") return document("adminProfiles/firebase-ed-uid", { active: true });
      if (path === "employees/firebase-ed-uid") return document("employees/firebase-ed-uid", {
        uid: "firebase-ed-uid", status: "Active", role: "Finance Manager"
      });
      return null;
    },
    getFirestoreDocumentsByField: async (_env, collection, field, value) => {
      calls.push({ collection, field, value });
      if (collection === "employees" && field === "administratorUid") return [document("employees/ed-pcu-record", {
        uid: "PCU-IRPA-ED-0001", administratorUid: "firebase-ed-uid", status: "Active",
        currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2026-01-01" }
      })];
      return [];
    },
    firestoreDocumentToPlain: plain,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    corsHeaders: () => ({})
  });
  const response = await route(new Request("https://gateway.test/api/auth/login-context", { method: "POST" }), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(body.identityLinkType, "ADMINISTRATOR_LINK");
  assert.equal(body.employee.id, "ed-pcu-record");
  assert.ok(body.authorities.some(item => item.role === "Executive Director" && item.source === "Employee Register"));
  assert.ok(calls.some(item => item.field === "administratorUid"));
});


test("login context does not infer ED authority from a top-level designation without a current appointment", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-ed-uid", email: "daniel@example.test",
    employeeDocuments: [document("employees/ed-pcu-record", {
      uid: "PCU-IRPA-ED-0001", authUid: "firebase-ed-uid", status: "Active",
      fullName: "Mr. Daniel E. Mollel", institutionalDesignation: "Executive Director"
    })],
    toPlain: plain
  });
  assert.equal(result.employee.fullName, "Mr. Daniel E. Mollel");
  assert.equal(result.authorities.some(item => item.role === "Executive Director"), false);
  assert.notEqual(result.recognisedRole, "Executive Director");
});

test("login context exposes the institutionalDesignation on the current Employee Register appointment", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-ed-uid", email: "daniel@example.test",
    employeeDocuments: [document("employees/ed-pcu-record", {
      uid: "PCU-IRPA-ED-0001", authUid: "firebase-ed-uid", status: "Active",
      fullName: "Mr. Daniel E. Mollel",
      currentAppointment: {
        current: true,
        institutionalDesignation: "Executive Director",
        effectiveFrom: "2026-01-01",
        effectiveTo: "2027-12-31"
      }
    })],
    toPlain: plain
  });
  assert.equal(result.employee.id, "ed-pcu-record");
  assert.ok(result.authorities.some(item =>
    item.role === "Executive Director" && item.source === "Employee Register" && item.active === true
  ));
});

test("login context does not expose a historical institutional designation as a current Employee Register authority", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-ed-uid", email: "daniel@example.test",
    employeeDocuments: [document("employees/employee-history", {
      uid: "firebase-ed-uid", status: "Active",
      appointments: [{ current: false, institutionalDesignation: "Executive Director" }]
    })],
    toPlain: plain
  });
  assert.equal(result.employee.id, "employee-history");
  assert.equal(result.authorities.some(item =>
    item.role === "Executive Director" && item.source === "Employee Register"
  ), false);
});


test("a current ED appointment linked by Administrator UID resolves without an active admin profile", async () => {
  const calls = [];
  const route = createLoginContextRoute({
    authenticateFirebaseRequest: async () => ({ user_id: "ed-auth-uid", email: "ed@example.test" }),
    getFirestoreAdminAccessToken: async () => "server-token",
    getFirestoreDocument: async (_env, path) => path === "employees/ed-auth-uid"
      ? document("employees/ed-auth-uid", { uid: "ed-auth-uid", status: "Active", role: "Finance Manager" })
      : null,
    getFirestoreDocumentsByField: async (_env, collection, field, value) => {
      calls.push({ collection, field, value });
      if (collection === "employees" && field === "administratorUid" && value === "ed-auth-uid")
        return [document("employees/PCU-ED-0001", {
          uid: "PCU-ED-0001", administratorUid: "ed-auth-uid", status: "Active",
          currentAppointment: { title: "Executive Director", current: true, effectiveFrom: "2025-01-01", effectiveTo: "2027-12-31" }
        })];
      return [];
    },
    firestoreDocumentToPlain: plain,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    corsHeaders: () => ({})
  });
  const response = await route(new Request("https://gateway.test/api/auth/login-context", { method: "POST" }), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(body.employee.uid, "PCU-ED-0001");
  assert.deepEqual(body.roles, ["Executive Director"]);
  assert.ok(calls.some(item => item.field === "administratorUid"));
});

test("ambiguous linked Employee Register appointments fail closed instead of combining roles", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "multi-linked-uid", email: "multi@example.test",
    employeeDocuments: [
      document("employees/finance", { uid: "multi-linked-uid", status: "Active", role: "Finance Manager",
        currentAppointment: { title: "Finance Manager", current: true, effectiveFrom: "2025-01-01" } }),
      document("employees/procurement", { uid: "multi-linked-uid", status: "Active", role: "Procurement Officer",
        currentAppointment: { title: "Procurement Officer", current: true, effectiveFrom: "2025-01-01" } })
    ],
    toPlain: plain,
    now: new Date("2027-01-02T00:00:00.000Z")
  });
  assert.equal(result.identityResolution, "AMBIGUOUS");
  assert.deepEqual(result.roles, []);
  assert.deepEqual(result.authorities, []);
  assert.equal(result.employee, null);
});


test("current ED appointment remains valid through its inclusive effective end date", () => {
  const result = buildAuthenticatedLoginContext({
    uid: "firebase-ed-uid", email: "ed@example.test",
    employeeDocuments: [document("employees/ed-end-date", {
      uid: "PCU-IRPA-ED-END", authUid: "firebase-ed-uid", status: "Active",
      currentAppointment: {
        title: "Executive Director", current: true,
        effectiveFrom: "2025-01-01", effectiveTo: "2027-12-31"
      }
    })],
    toPlain: plain,
    now: new Date("2027-12-31T23:59:00.000Z")
  });
  assert.equal(result.identityResolution, "EXECUTIVE_DIRECTOR_APPOINTMENT");
  assert.equal(result.employee.uid, "PCU-IRPA-ED-END");
  assert.deepEqual(result.roles, ["Executive Director"]);
});
