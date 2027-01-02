import test from "node:test";
import assert from "node:assert/strict";
import { createRequestAuthorisationRouter } from "../src/requestAuthorisationRouter.mjs";

function fixture({ authorityRole = "Programme Officer", supportingDocuments = {} } = {}) {
  const records = new Map();
  const audits = new Map();
  const documentRequests = new Map();
  const targetFor = collection => collection === "requestAuthorisationRequests" ? records
    : collection === "requestAuthorisationAudit" ? audits : documentRequests;
  const store = {
    async get(collection, id) { return targetFor(collection).get(id) || null; },
    async create(collection, id, value) {
      const target = targetFor(collection);
      if (target.has(id)) throw Object.assign(new Error("exists"), { status: 409 });
      target.set(id, { ...value, _v: 1 });
      return value;
    },
    async update(collection, id, patch, options = {}) {
      const target = targetFor(collection);
      const current = target.get(id);
      if (!current || (options.ifVersion && current._v !== options.ifVersion)) throw Object.assign(new Error("conflict"), { status: 409 });
      target.set(id, { ...current, ...patch, _v: current._v + 1 });
      return { ok: true };
    },
    async list(collection) { return [...targetFor(collection).values()]; }
  };
  const candidates = [
    { uid: "ed-1", appointmentTitle: "Executive Director", authorityRole: "Executive Director", seniorityRank: 1, email: "ed@example.invalid", active: true },
    { uid: "dio-1", appointmentTitle: "Director Internal Oversight", authorityRole: "Director Internal Oversight", seniorityRank: 2, email: "dio@example.invalid", active: true },
    { uid: "dir-2", appointmentTitle: "Director Operations", authorityRole: "Director Operations", seniorityRank: 3, email: "dir@example.invalid", active: true }
  ];
  const resolverCalls = [];
  const eligibilityCalls = [];
  const deps = {
    createStore: () => store,
    authenticateFirebaseRequest: async () => ({ user_id: authorityRole === "Executive Director" ? "ed-1" : "requester-1", email: "requester@example.invalid" }),
    readAccessAuthoritySession: async () => ({ authorityRole }),
    verifyAuthority: async () => ({ verified: true }),
    getFirestoreAdminAccessToken: async () => "mock-token",
    resolveRequestOwnerProfile: async () => ({
      ownerProfileId: "office-profile-1",
      ownerProfileFolderId: "office-drive-folder-1",
      ownerAuthorityRole: authorityRole,
      ownerAuthorityCapacity: "DIRECT_APPOINTMENT",
      ownerAuthorityDelegationId: null
    }),
    getFirestoreDocument: async (_env, path) => {
      const id = decodeURIComponent(String(path).split("/").pop());
      return supportingDocuments[id] || null;
    },
    firestoreDocumentToPlain: raw => raw,
    resolveApprovers: async ({ requesterId, portal, docType }) => {
      resolverCalls.push({ requesterId, portal, docType });
      return candidates.filter(item => item.uid !== requesterId);
    },
    assertApproverEligible: async ({ approverId, requesterId, portal, docType }) => {
      eligibilityCalls.push({ approverId, requesterId, portal, docType });
      const item = candidates.find(candidate => candidate.uid === approverId && candidate.uid !== requesterId);
      if (!item) throw Object.assign(new Error("ineligible"), { status: 403, code: "APPROVER_NOT_ELIGIBLE" });
      return item;
    },
    sendNotification: async () => true,
    clock: () => Date.parse("2026-12-23T08:00:00.000Z")
  };
  return { route: createRequestAuthorisationRouter(deps), store, records, audits, documentRequests, resolverCalls, eligibilityCalls };
}
const call = (route, path, method = "GET", body = {}) => route(new Request("https://gateway" + path, {
  method,
  headers: { "content-type": "application/json", "x-irpa-access-session": "test-session" },
  ...(method === "GET" ? {} : { body: JSON.stringify(body) })
}), {});

test("request creation persists a tracking record and append-only request audit", async () => {
  const f = fixture();
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Finance", requestType: "Funding request", title: "Request approval", tier: 2,
    authorisingOfficerUid: "ed-1", details: { purpose: "Field work" }
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.request.status, "PENDING_AUTHORISATION");
  assert.equal(body.request.assigneeUid, "ed-1");
  assert.equal(body.request.resolverPortal, "FINANCE");
  assert.equal(body.request.resolverDocType, "REQUEST");
  assert.deepEqual(f.resolverCalls[0], { requesterId: "requester-1", portal: "FINANCE", docType: "REQUEST" });
  assert.equal(f.records.size, 1);
  assert.equal(f.audits.size, 1);
  assert.equal(body.request.audit[0].action, "REQUESTED");
});

test("authoriser lookup uses category and registered document portal scopes", async () => {
  const f = fixture();
  await call(f.route, "/api/requests-authorisation/authorisers?tier=2&category=Finance");
  await call(f.route, "/api/requests-authorisation/authorisers?tier=2&category=Procurement");
  await call(f.route, "/api/requests-authorisation/authorisers?tier=2&category=Governance");
  await call(f.route, "/api/requests-authorisation/authorisers?tier=1&category=Finance&documentType=PAYMENT_VOUCHER");
  assert.deepEqual(f.resolverCalls.map(({ portal, docType }) => ({ portal, docType })), [
    { portal: "FINANCE", docType: "REQUEST" },
    { portal: "PROCUREMENT", docType: "REQUEST" },
    { portal: "DOCUMENTS", docType: "REQUEST" },
    { portal: "FINANCE", docType: "PAYMENT_VOUCHER" }
  ]);
});

test("requester and assigned-authoriser lists are independently scoped", async () => {
  const f = fixture();
  const create = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Board paper", title: "Review request", tier: 2,
    authorisingOfficerUid: "ed-1"
  });
  const id = (await create.json()).request.id;
  const mine = await call(f.route, "/api/requests-authorisation/requests/mine");
  assert.equal((await mine.json()).requests.length, 1);
  const assigned = await call(f.route, "/api/requests-authorisation/requests/assigned");
  assert.equal((await assigned.json()).tasks.length, 0);
  assert.ok(id);
});

test("assigned officer approval revalidates Employee Register eligibility and records decision", async () => {
  const f = fixture();
  const create = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Administration", requestType: "Resource request", title: "Vehicle request", tier: 2,
    authorisingOfficerUid: "ed-1"
  });
  const id = (await create.json()).request.id;
  const approvalScopes = [];
  const assignedRoute = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "ed-1" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Executive Director" }),
    verifyAuthority: async () => ({ verified: true }),
    assertApproverEligible: async scope => {
      approvalScopes.push({ portal: scope.portal, docType: scope.docType, requesterId: scope.requesterId, approverId: scope.approverId });
      return { appointmentTitle: "Executive Director", ruleVersion: "IRPA-EMPLOYEE-APPROVER-V1" };
    },
    clock: () => Date.parse("2026-12-23T08:00:00.000Z")
  });
  const approved = await call(assignedRoute, "/api/requests-authorisation/requests/" + id + "/approve", "POST", {});
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).request.status, "APPROVED");
  assert.deepEqual(approvalScopes[0], { approverId: "ed-1", requesterId: "requester-1", portal: "DOCUMENTS", docType: "REQUEST" });
  assert.equal(f.audits.size, 2);
});

test("rejection requires a reason and does not mutate the request", async () => {
  const f = fixture();
  const create = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Procurement", requestType: "Supplier request", title: "Supplier onboarding", tier: 2,
    authorisingOfficerUid: "ed-1"
  });
  const id = (await create.json()).request.id;
  const reject = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "ed-1" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Executive Director" }),
    verifyAuthority: async () => ({ verified: true }),
    assertApproverEligible: async () => ({ appointmentTitle: "Executive Director" })
  });
  const response = await call(reject, "/api/requests-authorisation/requests/" + id + "/reject", "POST", {});
  assert.equal(response.status, 422);
  assert.equal((await f.store.get("requestAuthorisationRequests", id)).status, "PENDING_AUTHORISATION");
});

test("ED-originated request requires the ED's explicit eligible-officer selection", async () => {
  const f = fixture({ authorityRole: "Executive Director" });
  const missing = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Institutional request", title: "ED request"
  });
  assert.equal(missing.status, 422);
  assert.equal((await missing.json()).code, "AUTHORISER_REQUIRED");
  assert.equal(f.records.size, 0);

  const optionsResponse = await call(f.route, "/api/requests-authorisation/authorisers?tier=2&category=Finance");
  const options = (await optionsResponse.json()).authorisers;
  assert.deepEqual(options.map(item => item.uid), ["dio-1", "dir-2"]);

  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Institutional request", title: "ED request",
    authorisingOfficerUid: "dir-2"
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.request.assigneeUid, "dir-2");
  assert.equal(body.request.resolverPortal, "FINANCE");
  assert.deepEqual(f.resolverCalls[0], { requesterId: "ed-1", portal: "FINANCE", docType: "REQUEST" });
  assert.notEqual(body.request.assigneeUid, "ed-1");
});

test("Board Secretary cannot initiate or decide operational requests", async () => {
  const f = fixture({ authorityRole: "Board Secretary" });
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Institutional request", title: "Restricted request", tier: 1,
    authorisingOfficerUid: "ed-1"
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "BOARD_SECRETARY_READ_ONLY");
});

test("approved document request is mirrored for the existing issue-and-archive lifecycle", async () => {
  const f = fixture();
  const fields = {
    date: "2026-12-23",
    donor: "TRIAL Donor",
    project: "TRIAL Rangeland restoration",
    periodStart: "2026-01-01",
    periodEnd: "2026-12-31",
    currency: "TZS",
    preparedBy: "TRIAL Programme Officer",
    approvedBy: "Executive Director"
  };
  const created = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Finance", requestType: "Donor Financial Report", title: "Issue donor financial report",
    tier: 2, authorisingOfficerUid: "ed-1", documentType: "DONOR_FINANCIAL_REPORT", documentFields: fields
  });
  assert.equal(created.status, 201);
  const id = (await created.json()).request.id;
  const approver = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "ed-1" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Executive Director" }),
    verifyAuthority: async () => ({ verified: true }),
    assertApproverEligible: async () => ({ appointmentTitle: "Executive Director", ruleVersion: "IRPA-EMPLOYEE-APPROVER-V1" }),
    clock: () => Date.parse("2026-12-23T08:00:00.000Z")
  });
  const approved = await call(approver, "/api/requests-authorisation/requests/" + id + "/approve", "POST", {});
  assert.equal(approved.status, 200);
  const mirror = await f.store.get("documentGovernanceRequests", id);
  assert.equal(mirror.status, "APPROVED");
  assert.equal(mirror.type, "DONOR_FINANCIAL_REPORT");
  assert.deepEqual(mirror.details, fields);
  assert.equal(mirror.requesterUid, "requester-1");
  assert.equal(mirror.assigneeUid, "ed-1");
  assert.equal(mirror.assigneeRole, "Executive Director");
});

test("request destination closes only after verifying the issued document belongs to the requester", async () => {
  const f = fixture();
  const fields = {
    date: "2026-12-23",
    donor: "TRIAL Donor",
    project: "TRIAL Rangeland restoration",
    periodStart: "2026-01-01",
    periodEnd: "2026-12-31",
    currency: "TZS",
    preparedBy: "TRIAL Programme Officer",
    approvedBy: "Executive Director"
  };
  const created = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Finance", requestType: "Donor Financial Report", title: "Issue donor financial report",
    tier: 2, authorisingOfficerUid: "ed-1", documentType: "DONOR_FINANCIAL_REPORT", documentFields: fields
  });
  const id = (await created.json()).request.id;
  const approver = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "ed-1" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Executive Director" }),
    verifyAuthority: async () => ({ verified: true }),
    assertApproverEligible: async () => ({ appointmentTitle: "Executive Director", ruleVersion: "IRPA-EMPLOYEE-APPROVER-V1" })
  });
  await call(approver, "/api/requests-authorisation/requests/" + id + "/approve", "POST", {});
  const requester = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "requester-1", email: "requester@example.invalid" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Programme Officer" }),
    verifyAuthority: async () => ({ verified: true }),
    getIssuedDocument: async () => ({
      ownerUid: "requester-1", ownerProfileId: "office-profile-1", ownerProfileFolderId: "office-drive-folder-1",
      documentType: "DONOR_FINANCIAL_REPORT", reference: "IRPA-DFRPT-2026-000001",
      issuanceStatus: "ISSUED", status: "WORKING", fileId: "drive-file-1",
      archiveFolderId: "archive-folder-1", pdfAttachedAt: "2026-12-23T09:00:00.000Z"
    }),
    sendNotification: async () => true,
    clock: () => Date.parse("2026-12-23T09:00:00.000Z")
  });
  const response = await call(requester, "/api/requests-authorisation/requests/" + id + "/destination", "POST", {
    documentId: "issued-document-1", reference: "IRPA-DFRPT-2026-000001"
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.request.status, "ISSUED");
  assert.equal(body.request.destinationDocumentId, "issued-document-1");
  assert.equal(body.notificationSent, true);
});


test("client cannot downgrade a Tier 1 document to Tier 3", async () => {
  const f = fixture();
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Finance", requestType: "Payment Voucher", title: "Attempted tier downgrade",
    tier: 3, documentType: "PAYMENT_VOUCHER"
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "REQUEST_TIER_MISMATCH");
  assert.equal(f.records.size, 0);
});

test("Tier 3 document request creates a no-authorisation destination mirror", async () => {
  const f = fixture();
  const fields = {
    date: "2026-12-23", deliveryNoteNumber: "DN-T3", purchaseOrderReference: "PO-T3",
    supplier: "Supplier C", items: "Fencing material", deliveredBy: "Supplier",
    receivedBy: "Store officer", condition: "Good", inspection: "Accepted"
  };
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Procurement", requestType: "Delivery Note", title: "Tier 3 direct issue",
    tier: 3, documentType: "DELIVERY_NOTE", documentFields: fields
  });
  assert.equal(response.status, 201);
  const request = (await response.json()).request;
  assert.equal(request.status, "READY_FOR_DESTINATION");
  const mirror = await f.store.get("documentGovernanceRequests", request.id);
  assert.equal(mirror.status, "APPROVED");
  assert.equal(mirror.approvalStatus, "NOT_REQUIRED");
  assert.equal(mirror.type, "DELIVERY_NOTE");
});

test("request submission attaches only an already registered supporting document owned by the requester", async () => {
  const controlledDocument = {
    id: "controlled-doc-123",
    uploadedByUid: "requester-1",
    title: "Budget justification",
    reference: "IRPA-ADM-2026-000041",
    documentType: "Administrative",
    fileName: "budget-justification.pdf",
    fileId: "drive-file-123",
    archiveFolderId: "archive-folder-123",
    archivePath: "Administrative Documents/Internal/2026",
    classification: "Internal",
    recordOrigin: "TRIAL",
    uploadedAt: "2026-12-23T08:30:00.000Z"
  };
  const f = fixture({ supportingDocuments: { "controlled-doc-123": controlledDocument } });
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Finance",
    requestType: "Budget justification",
    title: "Approve field activity budget",
    tier: 2,
    authorisingOfficerUid: "ed-1",
    supportingDocument: {
      documentId: "controlled-doc-123",
      reference: "IRPA-ADM-2026-000041",
      fileId: "client-cannot-override-this"
    }
  });
  assert.equal(response.status, 201);
  const request = (await response.json()).request;
  assert.deepEqual(request.supportingDocument, {
    documentId: "controlled-doc-123",
    reference: "IRPA-ADM-2026-000041",
    title: "Budget justification",
    documentType: "Administrative",
    fileName: "budget-justification.pdf",
    fileId: "drive-file-123",
    archiveFolderId: "archive-folder-123",
    archivePath: "Administrative Documents/Internal/2026",
    classification: "Internal",
    recordOrigin: "TRIAL",
    uploadedByUid: "requester-1",
    uploadedAt: "2026-12-23T08:30:00.000Z"
  });
  assert.equal(request.audit[0].supportingDocumentId, "controlled-doc-123");
  assert.equal(request.audit[0].supportingDocumentReference, "IRPA-ADM-2026-000041");
});

test("request submission refuses a supporting document registered to a different profile", async () => {
  const f = fixture({ supportingDocuments: {
    "foreign-doc-123": {
      id: "foreign-doc-123",
      uploadedByUid: "another-employee",
      reference: "IRPA-ADM-2026-000099",
      fileId: "foreign-drive-file",
      archiveFolderId: "foreign-archive"
    }
  } });
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Administration",
    requestType: "Policy request",
    title: "Policy review",
    tier: 2,
    authorisingOfficerUid: "ed-1",
    supportingDocument: {
      documentId: "foreign-doc-123",
      reference: "IRPA-ADM-2026-000099"
    }
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "SUPPORTING_DOCUMENT_OWNER_REQUIRED");
  assert.equal(f.records.size, 0);
  assert.equal(f.audits.size, 0);
});


test("request captures selected office-profile owner and its My Documents folder", async () => {
  const f = fixture();
  const response = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Office-owned request", title: "Office owner fixture",
    tier: 2, authorisingOfficerUid: "ed-1"
  });
  assert.equal(response.status, 201);
  const request = (await response.json()).request;
  assert.equal(request.requesterUid, "requester-1");
  assert.equal(request.ownerProfileId, "office-profile-1");
  assert.equal(request.ownerProfileFolderId, "office-drive-folder-1");
  assert.equal(request.ownerAuthorityRole, "Programme Officer");
});

test("request destination rejects UID ownership without matching selected office-profile ownership", async () => {
  const f = fixture();
  const created = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Finance", requestType: "Funding request", title: "Wrong office owner fixture",
    tier: 2, authorisingOfficerUid: "ed-1", documentType: "DONOR_FINANCIAL_REPORT",
    documentFields: {
      date: "2026-12-23", donor: "TRIAL Donor", project: "TRIAL Project",
      periodStart: "2026-01-01", periodEnd: "2026-12-31", currency: "TZS",
      preparedBy: "TRIAL Officer", approvedBy: "Executive Director"
    }
  });
  const id = (await created.json()).request.id;
  const approver = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "ed-1" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Executive Director" }),
    verifyAuthority: async () => ({ verified: true }),
    assertApproverEligible: async () => ({ appointmentTitle: "Executive Director" })
  });
  await call(approver, "/api/requests-authorisation/requests/" + id + "/approve", "POST", {});
  const requester = createRequestAuthorisationRouter({
    createStore: () => f.store,
    authenticateFirebaseRequest: async () => ({ user_id: "requester-1" }),
    readAccessAuthoritySession: async () => ({ authorityRole: "Programme Officer" }),
    verifyAuthority: async () => ({ verified: true }),
    getIssuedDocument: async () => ({
      ownerUid: "requester-1", documentType: "DONOR_FINANCIAL_REPORT",
      reference: "IRPA-DFRPT-2026-000002", issuanceStatus: "ISSUED",
      status: "WORKING", fileId: "drive-file-2", archiveFolderId: "archive-folder-2",
      pdfAttachedAt: "2026-12-23T09:00:00.000Z"
    })
  });
  const response = await call(requester, "/api/requests-authorisation/requests/" + id + "/destination", "POST", {
    documentId: "issued-document-2", reference: "IRPA-DFRPT-2026-000002"
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "REQUEST_DESTINATION_DOCUMENT_NOT_VERIFIED");
});

test("request reminders stay OFF unless the separate reminder flag is explicitly enabled", async () => {
  const f = fixture();
  const created = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Reminder fixture", title: "No scheduled reminder",
    tier: 2, authorisingOfficerUid: "ed-1"
  });
  const id = (await created.json()).request.id;
  const response = await call(f.route, "/api/requests-authorisation/requests/" + id + "/remind", "POST", {});
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "REQUEST_REMINDERS_DISABLED");
});

test("request withdrawal is unavailable before two weeks and requires eligible reassignment", async () => {
  const f = fixture();
  const created = await call(f.route, "/api/requests-authorisation/requests", "POST", {
    category: "Governance", requestType: "Withdrawal fixture", title: "Wait fourteen days",
    tier: 2, authorisingOfficerUid: "ed-1"
  });
  const id = (await created.json()).request.id;
  const response = await call(f.route, "/api/requests-authorisation/requests/" + id + "/withdraw", "POST", {
    nextAssigneeUid: "dio-1"
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "REQUEST_WITHDRAWAL_TOO_EARLY");
});
