import test from "node:test";
import assert from "node:assert/strict";
import { createAuthorityChainGatewayRouter } from "../drive-gateway/src/authorityChainGateway.mjs";

function setup({ uid = "firebase-user-1", admin = false, profileRows = [], personnelRows = [], appointmentRows = [] } = {}) {
  const audit = [];
  const fetchFn = async (url, options = {}) => {
    if (String(url).includes("authorityChainInquiryAudit")) {
      audit.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ name: "authorityChainInquiryAudit/audit-1" }), { status: 200 });
    }
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };
  const firestoreDocumentToPlain = raw => raw?.plain || null;
  const router = createAuthorityChainGatewayRouter({
    authenticateFirebaseRequest: async () => ({ user_id: uid, email: uid + "@example.test", token: "verified-token", firebaseClaims: {} }),
    getFirebaseProjectId: () => "irpa-test",
    getFirestoreAdminAccessToken: async () => "admin-token",
    getFirestoreDocument: async (_env, path) => path === "adminProfiles/" + uid && admin ? { plain: { active: true } } : null,
    getFirestoreDocumentsByField: async (_env, collection, field, value) => {
      if (collection === "administrativeProfiles") return profileRows;
      if (collection === "employees" || collection === "members") return personnelRows.filter(row => row.plain?.uid === value);
      if (collection === "administrativeProfileAppointments") return appointmentRows.filter(row => row.plain?.personUid === value);
      return [];
    },
    firestoreDocumentToPlain,
    readAccessAuthoritySession: async () => ({ authorityRole: "Executive Director" }),
    verifyGatewaySigningAuthority: async () => true,
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers }),
    corsHeaders: () => ({ "content-type": "application/json" }),
    fetchFn
  });
  return { router, audit };
}

function request(body, headers = {}) {
  return new Request("https://gateway.example.test/api/integration/authority-chain/inquiry", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

const base = {
  requesterPortal: "ADMINISTRATIVE_PROFILES",
  sourcePortal: "PCU",
  tenantId: "irpa",
  subjectUid: "firebase-user-1",
  purpose: "Read the subject officer's PCU position and duty context",
  requestedFields: ["authorityContext"],
  correlationId: "corr-001"
};

test("PCU context is returned through the authenticated Gateway without activating permissions", async () => {
  const { router, audit } = setup();
  const response = await router(request(base), {AUTHORITY_CHAIN_MASTER_ENABLED:"true",AUTHORITY_CHAIN_OWNER_RELEASE_AUTHORIZED:"true",AUTHORITY_CHAIN_PCU_TO_AP_ENABLED:"true"}, "/api/integration/authority-chain/inquiry");
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.result.responseType, "CONTEXT");
  assert.equal(body.result.sourcePortal, "PCU");
  assert.equal(body.result.permissionsActivated, false);
  assert.deepEqual(body.result.grantedClaims, []);
  assert.equal(audit.length, 1);
});

test("Authorization & Approvals inquiry requires an exact Position UID", async () => {
  const { router } = setup();
  const body = {
    requesterPortal: "AUTHORIZATION_APPROVALS",
    sourcePortal: "ADMINISTRATIVE_PROFILES",
    tenantId: "irpa",
    subjectUid: "officer-uid",
    positionUid: "PCU-POSITION-1",
    actionKey: "APPROVE",
    actionScope: "AUTHORIZATION_APPROVALS:APPROVE",
    actionRef: "request-1",
    purpose: "Evaluate action authority",
    requestedFields: ["authorityContext", "subjectIdentityLinks", "appointmentIdentityLinks"],
    correlationId: "corr-002"
  };
  const response = await router(request(body, { "x-irpa-access-session": "session-1" }), {AUTHORITY_CHAIN_MASTER_ENABLED:"true",AUTHORITY_CHAIN_OWNER_RELEASE_AUTHORIZED:"true",AUTHORITY_CHAIN_AP_TO_AA_ENABLED:"true"}, "/api/integration/authority-chain/inquiry");
  const result = await response.json();
  assert.equal(response.status, 400);
  assert.equal(result.reasonCode, "POSITION_UID_REQUIRED");
});

test("Authorization & Approvals fails closed when the subject has no source-linked UID identity", async () => {
  const { router, audit } = setup();
  const body = {
    requesterPortal: "AUTHORIZATION_APPROVALS",
    sourcePortal: "ADMINISTRATIVE_PROFILES",
    tenantId: "irpa",
    subjectUid: "officer-uid",
    positionUid: "PCU-POSITION-1",
    purpose: "Evaluate action authority",
    requestedFields: ["authorityContext", "subjectIdentityLinks", "appointmentIdentityLinks"],
    correlationId: "corr-003"
  };
  const response = await router(request(body, { "x-irpa-access-session": "session-1" }), {}, "/api/integration/authority-chain/inquiry");
  const result = await response.json();
  assert.equal(response.status, 403);
  assert.equal(result.reasonCode, "SUBJECT_UID_UNRESOLVED");
  assert.equal(audit.length, 1);
});

test("unapproved requested fields are rejected before any source read", async () => {
  const { router, audit } = setup();
  const body = { ...base, requestedFields: ["authorityContext", "privateBankDetails"] };
  const response = await router(request(body), {}, "/api/integration/authority-chain/inquiry");
  const result = await response.json();
  assert.equal(response.status, 400);
  assert.equal(result.reasonCode, "FIELD_NOT_ALLOWED");
  assert.equal(audit.length, 0);
});
