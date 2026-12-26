import { createCloudflareGovernanceStore } from "./cloudflareGovernanceStore.mjs";
import { IRPA_DOCUMENT_TYPES, IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES, documentGovernanceTier } from "../../src/documents/irpaDocumentTypes.mjs";
import {
  buildRequestTrackingRecord,
  resolveSecondMostSeniorDirector,
  validateSelectedAuthoriser
} from "./requestAuthorisationPolicy.mjs";
import {
  resolveApprovers as employeeRegisterResolveApprovers,
  assertApproverEligible as employeeRegisterAssertApproverEligible
} from "./employeeRegisterApproverResolver.mjs";

const clean = value => String(value ?? "").trim();
const roleKey = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const isEd = value => roleKey(value) === "executivedirector";
const isBoardSecretary = value => roleKey(value) === "boardsecretary";

function requestResolverScope({ authorityRole, requesterAuthorityRole, category, documentType }) {
  const effectiveAuthorityRole = clean(authorityRole || requesterAuthorityRole);
  const type = clean(documentType).toUpperCase().replace(/[^A-Z0-9_]/g, "") || "REQUEST";
  const spec = type === "REQUEST" ? null : IRPA_DOCUMENT_TYPES[type];
  const categoryKey = roleKey(category);
  const departmentKey = roleKey(spec?.department);
  let portal = "DOCUMENTS";
  if (departmentKey.includes("finance") || categoryKey === "finance" || categoryKey.startsWith("finance")) portal = "FINANCE";
  else if (departmentKey.includes("procurement") || categoryKey === "procurement" || categoryKey.startsWith("procurement")) portal = "PROCUREMENT";
  // ED-originated requests use the shared FINANCE resolver because that is the
  // resolver's DIO-first route. It is intentionally independent of the
  // request's operational destination portal.
  if (isEd(effectiveAuthorityRole)) portal = "FINANCE";
  return { portal, docType: type };
}
const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});
const fail = (status, code, message) => {
  throw Object.assign(new Error(message), { status, code });
};
const requestIdOk = value => /^[A-Za-z0-9_-]{8,128}$/.test(clean(value));
const REQUEST_WITHDRAWAL_DELAY_MS = 14 * 24 * 60 * 60 * 1000;
const textField = (value, max = 160) => {
  const result = clean(value);
  if (!result || result.length > max) return null;
  return result;
};
const safeDetails = value => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value).slice(0, 40);
  const output = {};
  for (const [key, item] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key)) continue;
    if (typeof item === "string") output[key] = item.slice(0, 4000);
    else if (typeof item === "number" && Number.isFinite(item)) output[key] = item;
    else if (typeof item === "boolean" || item === null) output[key] = item;
    else if (Array.isArray(item)) output[key] = item.slice(0, 30).map(x => String(x).slice(0, 500));
  }
  return output;
};

async function actorFor(request, env, deps) {
  const claims = await deps.authenticateFirebaseRequest(request, env);
  const uid = clean(claims?.user_id || claims?.uid);
  if (!uid) fail(401, "AUTH_REQUIRED", "Authentication is required.");
  const sessionId = clean(request.headers.get("x-irpa-access-session"));
  if (!sessionId) fail(403, "ACCESS_AUTHORITY_REQUIRED", "Select a verified access authority first.");
  const session = await deps.readAccessAuthoritySession(env, uid, sessionId);
  const authorityRole = clean(session?.authorityRole);
  if (!authorityRole) fail(403, "ACCESS_AUTHORITY_REQUIRED", "Select a verified access authority first.");
  if (isBoardSecretary(authorityRole)) {
    fail(403, "BOARD_SECRETARY_READ_ONLY", "Board Secretary authority has no operational request-approval authority.");
  }
  const verified = await deps.verifyAuthority(env, { ...claims, uid }, authorityRole);
  if (verified?.verified !== true) fail(403, "AUTHORITY_NOT_VERIFIED", "The selected authority could not be verified.");
  return { uid, authorityRole, claims, session, authorityVerification: verified };
}

async function candidatesFor(actor, env, deps, scope = requestResolverScope(actor)) {
  const resolver = deps.resolveApprovers || employeeRegisterResolveApprovers;
  const resolverDeps = deps.resolverDeps || deps;
  const candidates = await resolver({
    portal: scope.portal,
    docType: scope.docType,
    requesterId: actor.uid,
    deps: resolverDeps,
    env,
    context: {}
  });
  return Array.isArray(candidates) ? candidates.filter(item => {
    if (!clean(item?.uid) || clean(item.uid) === actor.uid || isBoardSecretary(item.appointmentTitle || item.authorityRole)) return false;
    // Tier 1/2 requests are authorised by the ED office: the current ED or an
    // active, scoped ED delegate. ED-originated requests use the DIO/next
    // eligible director succession route instead.
    return isEd(actor.authorityRole) || isEd(item.authorityRole) || item.delegated === true;
  }) : [];
}

async function resolveSupportingDocument(value, actor, env, deps) {
  if (!value) return null;
  const documentId = textField(value.documentId || value.id, 128);
  const suppliedReference = textField(value.reference, 100);
  if (!documentId || !suppliedReference) {
    fail(422, "SUPPORTING_DOCUMENT_REFERENCE_REQUIRED", "A registered supporting document ID and reference are required.");
  }
  if (typeof deps.getFirestoreDocument !== "function" ||
      typeof deps.getFirestoreAdminAccessToken !== "function" ||
      typeof deps.firestoreDocumentToPlain !== "function") {
    fail(503, "SUPPORTING_DOCUMENT_LOOKUP_UNAVAILABLE", "The controlled-document register cannot verify the supporting document.");
  }
  const token = await deps.getFirestoreAdminAccessToken(env);
  const raw = await deps.getFirestoreDocument(env, "documents/" + encodeURIComponent(documentId), token);
  const registered = raw ? deps.firestoreDocumentToPlain(raw) : null;
  if (!registered) fail(404, "SUPPORTING_DOCUMENT_NOT_FOUND", "The supporting document is not present in the controlled-document register.");
  const ownerUid = clean(registered.uploadedByUid || registered.ownerUid || registered.initiatorUid);
  if (ownerUid !== actor.uid) {
    fail(403, "SUPPORTING_DOCUMENT_OWNER_REQUIRED", "Only a document uploaded and registered by the submitting profile may be attached to this request.");
  }
  const reference = clean(registered.reference || registered.documentReference);
  const fileId = clean(registered.fileId || registered.archiveFileId);
  const archiveFolderId = clean(registered.archiveFolderId);
  if (!reference || reference !== suppliedReference || !fileId || !archiveFolderId) {
    fail(409, "SUPPORTING_DOCUMENT_ARCHIVE_INCOMPLETE", "The supporting document reference, archive file or archive folder could not be verified.");
  }
  return {
    documentId,
    reference,
    title: clean(registered.title || registered.fileName || "Supporting document"),
    documentType: clean(registered.documentType || ""),
    fileName: clean(registered.fileName || ""),
    fileId,
    archiveFolderId,
    archivePath: clean(registered.archivePath || ""),
    classification: clean(registered.classification || ""),
    recordOrigin: clean(registered.recordOrigin || "PRODUCTION"),
    uploadedByUid: ownerUid,
    uploadedAt: clean(registered.uploadedAt || "")
  };
}

async function appendAudit(store, record, event) {
  const audit = [...(Array.isArray(record.audit) ? record.audit : []), event];
  const previous = await store.get("requestAuthorisationRequests", record.id);
  if (!previous) fail(404, "REQUEST_NOT_FOUND", "The request was not found.");
  const { id, _v, ...patch } = { ...record, audit, updatedAt: event.at };
  await store.update("requestAuthorisationRequests", id, patch, { ifVersion: previous._v });
  await store.create("requestAuthorisationAudit", event.id, event);
  return { ...record, audit, updatedAt: event.at, _v: previous._v + 1 };
}

async function notify(deps, env, to, subject, text) {
  if (!clean(to) || typeof deps.sendNotification !== "function") return false;
  try {
    await deps.sendNotification(env, { to: clean(to), subject, text });
    return true;
  } catch {
    return false;
  }
}

async function requesterEmail(record, env, deps) {
  if (record.requesterEmail) return record.requesterEmail;
  if (typeof deps.getFirestoreDocument !== "function" || typeof deps.getFirestoreAdminAccessToken !== "function") return "";
  const token = await deps.getFirestoreAdminAccessToken(env);
  const raw = await deps.getFirestoreDocument(env, "employees/" + encodeURIComponent(record.requesterUid), token);
  const profile = raw && deps.firestoreDocumentToPlain ? deps.firestoreDocumentToPlain(raw) : null;
  return clean(profile?.emailAddress || profile?.email);
}

async function resolveRequestOwnerProfile(request, env, actor, deps) {
  if (typeof deps.resolveRequestOwnerProfile !== "function") {
    fail(503, "REQUEST_OWNER_PROFILE_RESOLVER_UNAVAILABLE", "The selected office-profile owner resolver is not configured.");
  }
  const profile = await deps.resolveRequestOwnerProfile({ request, env, actor });
  const ownerProfileId = clean(profile?.ownerProfileId || profile?.profileId);
  const ownerProfileFolderId = clean(profile?.ownerProfileFolderId);
  if (!ownerProfileId || !ownerProfileFolderId) {
    fail(409, "REQUEST_OWNER_PROFILE_NOT_READY", "The selected office profile and its My Documents folder must be resolved before this request can be submitted.");
  }
  return { ...profile, ownerProfileId, ownerProfileFolderId };
}

function requestEvent(record, actor, action, at, extra = {}) {
  return {
    id: record.id + "-" + ((record.audit?.length || 0) + 1),
    requestId: record.id,
    action,
    actorUid: actor.uid,
    actorAuthorityRole: actor.authorityRole,
    at,
    status: record.status,
    ownerProfileId: record.ownerProfileId || null,
    ...extra
  };
}

function issuedDocumentMatchesOfficeProfile(issued, record) {
  return Boolean(
    issued &&
    clean(issued.documentId) &&
    clean(issued.reference) &&
    clean(issued.ownerProfileId || issued.profileId) === clean(record.ownerProfileId) &&
    clean(issued.ownerProfileFolderId) === clean(record.ownerProfileFolderId) &&
    clean(issued.documentType) === clean(record.documentType) &&
    clean(issued.fileId) &&
    clean(issued.archiveFolderId) &&
    clean(issued.pdfAttachedAt) &&
    String(issued.issuanceStatus || "").toUpperCase() === "ISSUED" &&
    !["VOID", "REVOKED", "CANCELLED"].includes(String(issued.status || "").toUpperCase())
  );
}


export function createRequestAuthorisationRouter(deps = {}) {
  return async function route(request, env, pathname = new URL(request.url).pathname) {
    if (!pathname.startsWith("/api/requests-authorisation/")) return null;
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204 });
      const actor = await actorFor(request, env, deps);
      const store = deps.createStore ? deps.createStore(env) : createCloudflareGovernanceStore(env);
      const url = new URL(request.url);
      const body = request.method === "GET" ? {} : await request.json().catch(() => ({}));
      const now = () => new Date(typeof deps.clock === "function" ? deps.clock() : Date.now()).toISOString();

      if (pathname === "/api/requests-authorisation/authorisers" && request.method === "GET") {
        const tier = Number(url.searchParams.get("tier") || 2);
        if (![1, 2, 3].includes(tier)) fail(400, "INVALID_REQUEST_TIER", "Request tier must be 1, 2 or 3.");
        const category = textField(url.searchParams.get("category"), 100) || "General Organizational Request";
        const documentType = clean(url.searchParams.get("documentType")).toUpperCase().replace(/[^A-Z0-9_]/g, "");
        if (documentType && (!IRPA_DOCUMENT_TYPES[documentType] || documentType === "DOCUMENT_REGISTER" || IRPA_DOCUMENT_TYPES[documentType].registration === false || IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(documentType))) {
          fail(422, "REQUEST_DOCUMENT_TYPE_INVALID", "Select an issuable IRPA document type.");
        }
        const resolverScope = requestResolverScope({ authorityRole: actor.authorityRole, category, documentType });
        if (tier === 3) return json(200, { ok: true, required: false, resolverPortal: resolverScope.portal, resolverDocType: resolverScope.docType, authorisers: [] });
        const eligible = await candidatesFor({ ...actor, category, documentType }, env, deps, resolverScope);
        const authorisers = isEd(actor.authorityRole)
          ? [resolveSecondMostSeniorDirector(eligible, actor.uid)].filter(Boolean)
          : eligible;
        return json(200, { ok: true, required: true, authorisers: authorisers.map(item => ({
          uid: item.uid,
          displayName: item.displayName || item.name || item.uid,
          appointmentTitle: item.appointmentTitle || item.authorityRole,
          seniorityRank: item.seniorityRank,
          email: item.email || "",
          ruleVersion: item.ruleVersion || "IRPA-EMPLOYEE-APPROVER-V1",
          delegationId: item.delegationId || null
        })) });
      }

      if (pathname === "/api/requests-authorisation/requests" && request.method === "POST") {
        const category = textField(body.category, 100);
        const requestType = textField(body.requestType, 100);
        const title = textField(body.title, 180);
        if (!category || !requestType || !title) {
          fail(422, "REQUEST_FIELDS_REQUIRED", "Category, request type and title are required.");
        }
        const documentType = clean(body.documentType).toUpperCase().replace(/[^A-Z0-9_]/g, "");
        const documentSpec = documentType ? IRPA_DOCUMENT_TYPES[documentType] : null;
        if (documentType && (!documentSpec || documentType === "DOCUMENT_REGISTER" || documentSpec.registration === false || IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(documentType))) {
          fail(422, "REQUEST_DOCUMENT_TYPE_INVALID", "Select an issuable IRPA document type.");
        }
        // The tier is server-owned. Document requests inherit the authoritative
        // document-governance tier; organisational requests default to Tier 2.
        // A client cannot downgrade a Tier 1/2 form to the Tier 3 no-ED path.
        const configuredTier = documentType ? documentGovernanceTier(documentType) : "tier2";
        if (!configuredTier) fail(422, "REQUEST_TIER_UNREGISTERED", "This form has no registered authorisation tier.");
        const tier = Number(String(configuredTier).replace("tier", ""));
        if (body.tier !== undefined && Number(body.tier) !== tier) {
          fail(409, "REQUEST_TIER_MISMATCH", "The submitted tier does not match the server-registered form tier.");
        }
        const documentFields = documentType ? safeDetails(body.documentFields) : {};
        if (documentType) {
          for (const field of documentSpec.fields || []) {
            if (documentFields[field] === undefined || documentFields[field] === null || String(documentFields[field]).trim() === "") {
              fail(422, "REQUEST_DOCUMENT_FIELD_REQUIRED", "Required document field missing: " + field);
            }
          }
        }
        const supportingDocument = await resolveSupportingDocument(body.supportingDocument, actor, env, deps);
        const ownerProfile = await resolveRequestOwnerProfile(request, env, actor, deps);
        const resolverScope = requestResolverScope({ authorityRole: actor.authorityRole, category, documentType });
        const selectedCandidates = tier === 3 ? [] : await candidatesFor({ ...actor, category, documentType }, env, deps, resolverScope);
        let selected = null;
        if (tier !== 3) {
          if (isEd(actor.authorityRole)) {
            const resolved = resolveSecondMostSeniorDirector(selectedCandidates, actor.uid);
            selected = resolved ? { ...resolved, resolverRuleVersion: resolved.ruleVersion || "IRPA-EMPLOYEE-APPROVER-V1" } : null;
            if (!selected) fail(409, "ED_REQUEST_NO_ELIGIBLE_DIRECTOR", "No active eligible director is available to authorise this Executive Director request.");
          } else {
            selected = validateSelectedAuthoriser({
              selectedUid: body.authorisingOfficerUid,
              requesterUid: actor.uid,
              eligibleCandidates: selectedCandidates
            });
          }
        }
        const id = crypto.randomUUID();
        const submittedAt = now();
        const tracking = buildRequestTrackingRecord({
          id,
          requesterUid: actor.uid,
          tier,
          submittedAt,
          selectedAuthoriser: selected,
          emergency: false
        });
        const record = {
          ...tracking,
          id,
          category,
          requestType,
          title,
          details: safeDetails(body.details),
          documentType: documentType || null,
          documentFields: documentType ? documentFields : null,
          supportingDocument,
          resolverPortal: resolverScope.portal,
          resolverDocType: resolverScope.docType,
          requesterAuthorityRole: actor.authorityRole,
          requesterEmail: clean(actor.claims.email),
          ownerProfileId: ownerProfile.ownerProfileId,
          ownerProfileFolderId: ownerProfile.ownerProfileFolderId,
          ownerAuthorityRole: clean(ownerProfile.ownerAuthorityRole || actor.authorityRole),
          ownerAuthorityCapacity: clean(ownerProfile.ownerAuthorityCapacity || ""),
          ownerAuthorityDelegationId: clean(ownerProfile.ownerAuthorityDelegationId || "") || null,
          ownerAttributionRuleVersion: clean(ownerProfile.ownerAttributionRuleVersion || "") || null,
          assigneeUid: selected?.uid || null,
          assigneeEmail: clean(selected?.email || selected?.emailAddress || ""),
          assigneeAssignedAt: selected ? submittedAt : null,
          assigneeAppointment: selected?.appointmentTitle || null,
          authorisingOffice: selected ? "Office of the Executive Director" : null,
          audit: [{
            id: id + "-1",
            requestId: id,
            action: "REQUESTED",
            actorUid: actor.uid,
            actorAuthorityRole: actor.authorityRole,
            at: submittedAt,
            status: tracking.status,
            scope: "REQUEST",
            supportingDocumentId: supportingDocument?.documentId || null,
            supportingDocumentReference: supportingDocument?.reference || null
          }],
          createdAt: submittedAt,
          updatedAt: submittedAt
        };
        await store.create("requestAuthorisationRequests", id, record);
        await store.create("requestAuthorisationAudit", id + "-1", record.audit[0]);
        if (tier === 3 && documentType) {
          await store.create("documentGovernanceRequests", id, {
            id,
            type: documentType,
            requesterUid: actor.uid,
            requesterRole: actor.authorityRole,
            requesterEmail: record.requesterEmail || null,
            ownerUid: actor.uid,
            ownerProfileId: record.ownerProfileId,
            profileId: record.ownerProfileId,
            ownerProfileFolderId: record.ownerProfileFolderId,
            tier: 3,
            details: documentFields,
            status: "APPROVED",
            approvalStatus: "NOT_REQUIRED",
            assigneeUid: null,
            assigneeName: null,
            assigneeRole: "Tier 3 direct issue",
            decidedAt: submittedAt,
            createdAt: submittedAt,
            updatedAt: submittedAt,
            audit: record.audit
          });
        }
        const selectedEmail = selected?.email || selected?.emailAddress || "";
        const notificationSent = selected
          ? await notify(deps, env, selectedEmail, "IRPA request authorisation required: " + title,
              "A request has been assigned to you. Request ID: " + id + "; category: " + category + "; type: " + requestType + ".")
          : false;
        return json(201, { ok: true, request: record, notificationSent });
      }

      if (pathname === "/api/requests-authorisation/requests/mine" && request.method === "GET") {
        const records = await store.list("requestAuthorisationRequests");
        const requests = records.filter(item => item.requesterUid === actor.uid);
        return json(200, { ok: true, requests });
      }

      if (pathname === "/api/requests-authorisation/requests/assigned" && request.method === "GET") {
        const records = await store.list("requestAuthorisationRequests");
        const tasks = records.filter(item => item.assigneeUid === actor.uid && item.status === "PENDING_AUTHORISATION");
        return json(200, { ok: true, tasks });
      }

      const match = pathname.match(/^\/api\/requests-authorisation\/requests\/([A-Za-z0-9_-]{8,128})(?:\/(assign|approve|reject|timeline|destination|complete|remind|appeal|withdraw|escalate))?$/);
      if (!match || !requestIdOk(match[1])) return json(404, { ok: false, error: "Not found." });
      const id = match[1];
      const action = match[2] || "timeline";
      const record = await store.get("requestAuthorisationRequests", id);
      if (!record) fail(404, "REQUEST_NOT_FOUND", "The request was not found.");

      if (action === "destination" && request.method === "POST") {
        if (record.requesterUid !== actor.uid) fail(403, "REQUEST_DESTINATION_OWNER_REQUIRED", "Only the original requester may complete the document destination.");
        if (record.status === "ISSUED" && record.destinationDocumentId) return json(200, { ok: true, request: record, idempotent: true });
        if ((record.status !== "APPROVED" && !(record.tier === 3 && record.status === "READY_FOR_DESTINATION")) || !record.documentType) fail(409, "REQUEST_NOT_READY_FOR_DESTINATION", "The request must be approved or Tier 3-ready and linked to an issuable document type.");
        const documentId = textField(body.documentId, 128);
        const reference = textField(body.reference, 100);
        if (!documentId || !reference || typeof deps.getIssuedDocument !== "function") {
          fail(422, "REQUEST_DESTINATION_EVIDENCE_REQUIRED", "An issued document ID and reference are required.");
        }
        const issued = await deps.getIssuedDocument(env, documentId);
        if (!issued ||
            clean(issued.ownerProfileId || issued.profileId) !== clean(record.ownerProfileId) ||
            clean(issued.ownerProfileFolderId) !== clean(record.ownerProfileFolderId) ||
            clean(issued.documentType) !== record.documentType ||
            clean(issued.reference) !== reference ||
            String(issued.issuanceStatus || "").toUpperCase() !== "ISSUED" ||
            !clean(issued.fileId) || !clean(issued.archiveFolderId) || !clean(issued.pdfAttachedAt) ||
            ["VOID", "REVOKED", "CANCELLED"].includes(String(issued.status || "").toUpperCase())) {
          fail(409, "REQUEST_DESTINATION_DOCUMENT_NOT_VERIFIED", "The issued document must be registered in the requester's selected office profile and its profile archive folder.");
        }
        const event = {
          id: id + "-" + ((record.audit?.length || 0) + 1),
          requestId: id,
          action: "DOCUMENT_ISSUED_AND_FILED",
          actorUid: actor.uid,
          actorAuthorityRole: actor.authorityRole,
          documentId,
          reference,
          at: now(),
          status: "ISSUED"
        };
        const next = await appendAudit(store, {
          ...record,
          status: "ISSUED",
          destinationDocumentId: documentId,
          destinationReference: reference,
          destinationCompletedAt: event.at
        }, event);
        const email = await requesterEmail(record, env, deps);
        const notificationSent = await notify(deps, env, email,
          "IRPA authorised document issued: " + reference,
          "Your approved request " + id + " has been issued and filed in My Documents and the controlled document register. Document reference: " + reference + ".");
        return json(200, { ok: true, request: next, notificationSent });
      }

      if (action === "complete" && request.method === "POST") {
        if (record.requesterUid !== actor.uid) fail(403, "REQUEST_COMPLETION_OWNER_REQUIRED", "Only the original requester may complete this document request.");
        if ((record.status !== "APPROVED" && !(record.tier === 3 && record.status === "READY_FOR_DESTINATION")) || !record.documentType) {
          fail(409, "REQUEST_NOT_READY_FOR_ISSUANCE", "The request must be authorised, or Tier 3-ready, before document issue.");
        }
        if (record.status === "ISSUED" && record.destinationDocumentId) return json(200, { ok: true, request: record, idempotent: true });
        if (typeof deps.issueAndFileRequestDocument !== "function") {
          fail(503, "REQUEST_COMPLETION_ISSUER_UNAVAILABLE", "The official document/PDF issuer and My Documents filing adapter is not connected.");
        }
        const issued = await deps.issueAndFileRequestDocument({
          env, request, actor, requestRecord: record,
          ownerProfile: {
            ownerProfileId: record.ownerProfileId,
            ownerProfileFolderId: record.ownerProfileFolderId,
            ownerAuthorityRole: record.ownerAuthorityRole,
            ownerAuthorityCapacity: record.ownerAuthorityCapacity,
            ownerAuthorityDelegationId: record.ownerAuthorityDelegationId
          }
        });
        if (!issuedDocumentMatchesOfficeProfile(issued, record)) {
          fail(409, "REQUEST_COMPLETION_OUTPUT_NOT_VERIFIED", "Issue, My Documents filing and document-register output did not verify against the selected office profile.");
        }
        if (!clean(issued.myDocumentsEntryId) || clean(issued.myDocumentsEntryId) !== clean(issued.documentId) ||
            !clean(issued.documentRegisterRecordId || issued.documentId)) {
          fail(409, "REQUEST_COMPLETION_DESTINATION_INCOMPLETE", "The document must be filed in My Documents and registered before request completion.");
        }
        const event = requestEvent(record, actor, "DOCUMENT_ISSUED_AND_FILED", now(), {
          documentId: clean(issued.documentId), reference: clean(issued.reference),
          fileId: clean(issued.fileId), archiveFolderId: clean(issued.archiveFolderId),
          myDocumentsEntryId: clean(issued.myDocumentsEntryId),
          documentRegisterRecordId: clean(issued.documentRegisterRecordId || issued.documentId)
        });
        const next = await appendAudit(store, {
          ...record, status: "ISSUED",
          approvalStatus: record.tier === 3 ? "NOT_REQUIRED" : "APPROVED",
          destinationDocumentId: clean(issued.documentId),
          destinationReference: clean(issued.reference),
          destinationFileId: clean(issued.fileId),
          destinationArchiveFolderId: clean(issued.archiveFolderId),
          destinationCompletedAt: event.at,
          myDocumentsEntryId: clean(issued.myDocumentsEntryId),
          documentRegisterRecordId: clean(issued.documentRegisterRecordId || issued.documentId)
        }, event);
        const email = await requesterEmail(record, env, deps);
        const notificationSent = await notify(deps, env, email,
          "IRPA authorised document issued: " + clean(issued.reference),
          "Your request " + id + " has been issued, registered and filed in My Documents under the selected office profile. Document reference: " + clean(issued.reference) + ".");
        return json(200, { ok: true, request: next, notificationSent });
      }

      if (action === "remind" && request.method === "POST") {
        if (record.requesterUid !== actor.uid) fail(403, "REQUEST_REMINDER_OWNER_REQUIRED", "Only the requester may send a reminder.");
        if (env?.REQUEST_AUTHORISATION_REMINDERS_ENABLED !== "true") {
          fail(409, "REQUEST_REMINDERS_DISABLED", "Request reminders remain disabled pending separate approval.");
        }
        if (record.status !== "PENDING_AUTHORISATION") fail(409, "REQUEST_NOT_PENDING", "Only a pending request can be reminded.");
        const recipient = clean(record.assigneeEmail);
        if (!recipient) fail(409, "REQUEST_ASSIGNEE_EMAIL_UNAVAILABLE", "The current assignee has no notification address.");
        const notificationSent = await notify(deps, env, recipient,
          "IRPA request reminder: " + record.title,
          "A reminder was sent for request " + id + ". Please review the pending authorisation in IRPA-DBGS.");
        const event = requestEvent(record, actor, "REMINDER_SENT", now(), { notificationSent });
        const next = await appendAudit(store, { ...record, reminderCount: Number(record.reminderCount || 0) + 1 }, event);
        return json(200, { ok: true, request: next, notificationSent });
      }

      if (action === "appeal" && request.method === "POST") {
        if (record.requesterUid !== actor.uid) fail(403, "REQUEST_APPEAL_OWNER_REQUIRED", "Only the requester may submit an emergency appeal.");
        const reason = textField(body.reason, 2000);
        if (!reason) fail(422, "EMERGENCY_APPEAL_REASON_REQUIRED", "Provide the reason for the emergency appeal.");
        const scope = { portal: record.resolverPortal || requestResolverScope(record).portal, docType: record.resolverDocType || requestResolverScope(record).docType };
        const eligible = await candidatesFor({ uid: actor.uid, authorityRole: record.requesterAuthorityRole, category: record.category, documentType: record.documentType }, env, deps, scope);
        const authority = eligible.find(item => clean(item.uid) === clean(body.authorisingOfficerUid));
        if (!authority) fail(403, "INVALID_APPEAL_AUTHORITY", "Select an active, eligible authority other than the requester.");
        const event = requestEvent(record, actor, "EMERGENCY_APPEAL", now(), {
          authorityUid: authority.uid,
          authorityAppointment: authority.appointmentTitle || authority.authorityRole,
          reason
        });
        const next = await appendAudit(store, {
          ...record, emergencyAppeal: { authorityUid: authority.uid, reason, createdAt: event.at },
          escalationUid: authority.uid
        }, event);
        const notificationSent = await notify(deps, env, authority.email || authority.emailAddress,
          "IRPA emergency appeal: " + record.title,
          "An emergency appeal was filed for request " + id + ". Reason: " + reason);
        return json(200, { ok: true, request: next, notificationSent });
      }

      if (action === "withdraw" && request.method === "POST") {
        if (record.requesterUid !== actor.uid) fail(403, "REQUEST_WITHDRAWAL_OWNER_REQUIRED", "Only the requester may withdraw an unanswered assignment.");
        if (record.status !== "PENDING_AUTHORISATION") fail(409, "REQUEST_NOT_PENDING", "Only a pending request may be withdrawn.");
        const assignedAt = Date.parse(record.assigneeAssignedAt || record.createdAt || "");
        const nowMs = Date.parse(now());
        if (!Number.isFinite(assignedAt) || !Number.isFinite(nowMs)) fail(409, "REQUEST_ASSIGNMENT_DATE_INVALID", "The request assignment date is unavailable.");
        if (nowMs - assignedAt < REQUEST_WITHDRAWAL_DELAY_MS) {
          fail(409, "REQUEST_WITHDRAWAL_TOO_EARLY", "An unanswered assignment may be withdrawn only after two full weeks.");
        }
        const scope = { portal: record.resolverPortal || requestResolverScope(record).portal, docType: record.resolverDocType || requestResolverScope(record).docType };
        const eligible = await candidatesFor({ uid: actor.uid, authorityRole: record.requesterAuthorityRole, category: record.category, documentType: record.documentType }, env, deps, scope);
        const nextAssignee = eligible.find(item => clean(item.uid) === clean(body.nextAssigneeUid));
        const currentAssignee = eligible.find(item => clean(item.uid) === clean(record.assigneeUid));
        if (!nextAssignee || !currentAssignee || !Number.isFinite(Number(nextAssignee.seniorityRank)) || !Number.isFinite(Number(currentAssignee.seniorityRank))) {
          fail(409, "REQUEST_REASSIGNMENT_SENIORITY_UNAVAILABLE", "Official seniority ranks are required before reassignment.");
        }
        if (Number(nextAssignee.seniorityRank) > Number(currentAssignee.seniorityRank)) {
          fail(403, "REQUEST_REASSIGNMENT_TOO_JUNIOR", "Reassignment must be to an officer of equal or higher seniority.");
        }
        const event = requestEvent(record, actor, "ASSIGNMENT_WITHDRAWN_NO_RESPONSE", now(), {
          previousAssigneeUid: record.assigneeUid, nextAssigneeUid: nextAssignee.uid, minimumWaitDays: 14
        });
        const next = await appendAudit(store, {
          ...record, assigneeUid: nextAssignee.uid,
          assigneeEmail: clean(nextAssignee.email || nextAssignee.emailAddress),
          assigneeAppointment: nextAssignee.appointmentTitle || nextAssignee.authorityRole,
          assigneeAssignedAt: event.at,
          previousAssignments: [...(record.previousAssignments || []), {
            assigneeUid: record.assigneeUid, withdrawnAt: event.at, reason: "NO_RESPONSE_AFTER_14_DAYS"
          }]
        }, event);
        const notificationSent = await notify(deps, env, nextAssignee.email || nextAssignee.emailAddress,
          "IRPA request reassigned after no response: " + record.title,
          "Request " + id + " has been reassigned to you after the previous assignment remained unanswered for fourteen days.");
        return json(200, { ok: true, request: next, notificationSent });
      }

      if (action === "escalate" && request.method === "POST") {
        if (record.requesterUid !== actor.uid) fail(403, "REQUEST_ESCALATION_OWNER_REQUIRED", "Only the requester may escalate this request.");
        if (record.status !== "PENDING_AUTHORISATION") fail(409, "REQUEST_NOT_PENDING", "Only a pending request may be escalated.");
        const scope = { portal: record.resolverPortal || requestResolverScope(record).portal, docType: record.resolverDocType || requestResolverScope(record).docType };
        const eligible = await candidatesFor({ uid: actor.uid, authorityRole: record.requesterAuthorityRole, category: record.category, documentType: record.documentType }, env, deps, scope);
        const selected = eligible.find(item => clean(item.uid) === clean(body.authorisingOfficerUid));
        const current = eligible.find(item => clean(item.uid) === clean(record.assigneeUid));
        if (!selected || !current || !Number.isFinite(Number(selected.seniorityRank)) || !Number.isFinite(Number(current.seniorityRank)) ||
            Number(selected.seniorityRank) > Number(current.seniorityRank)) {
          fail(403, "REQUEST_ESCALATION_AUTHORITY_INVALID", "Escalation must go to a currently eligible officer of equal or higher seniority.");
        }
        const reason = textField(body.reason, 2000) || "Escalated request — no response at current stage.";
        const event = requestEvent(record, actor, "ESCALATED", now(), {
          previousAssigneeUid: record.assigneeUid, nextAssigneeUid: selected.uid, reason
        });
        const next = await appendAudit(store, {
          ...record, assigneeUid: selected.uid,
          assigneeEmail: clean(selected.email || selected.emailAddress),
          assigneeAppointment: selected.appointmentTitle || selected.authorityRole,
          assigneeAssignedAt: event.at,
          escalationUid: selected.uid, escalationReason: reason
        }, event);
        const notificationSent = await notify(deps, env, selected.email || selected.emailAddress,
          "IRPA request escalated: " + record.title,
          "Request " + id + " has been escalated to you. Reason: " + reason);
        return json(200, { ok: true, request: next, notificationSent });
      }

      if (action === "timeline" && request.method === "GET") {
        if (record.requesterUid !== actor.uid && record.assigneeUid !== actor.uid && !isEd(actor.authorityRole)) {
          fail(403, "REQUEST_TIMELINE_FORBIDDEN", "The request history is not available to this authority.");
        }
        return json(200, { ok: true, request: record, audit: record.audit || [] });
      }

      if (action === "assign" && request.method === "POST") {
        if (record.requesterUid !== actor.uid && !isEd(actor.authorityRole)) {
          fail(403, "REQUEST_ASSIGNMENT_FORBIDDEN", "Only the requester or Executive Director may assign an authoriser.");
        }
        if (record.status !== "PENDING_AUTHORISATION") fail(409, "REQUEST_NOT_ASSIGNABLE", "This request is not awaiting authorisation.");
        const resolverScope = {
          portal: record.resolverPortal || requestResolverScope(record).portal,
          docType: record.resolverDocType || requestResolverScope(record).docType
        };
        const eligibleCandidates = await candidatesFor({
          uid: record.requesterUid,
          authorityRole: record.requesterAuthorityRole,
          category: record.category,
          documentType: record.documentType
        }, env, deps, resolverScope);
        const selected = validateSelectedAuthoriser({
          selectedUid: body.authorisingOfficerUid,
          requesterUid: record.requesterUid,
          eligibleCandidates
        });
        const event = {
          id: id + "-" + ((record.audit?.length || 0) + 1),
          requestId: id,
          action: "AUTHORISER_ASSIGNED",
          actorUid: actor.uid,
          actorAuthorityRole: actor.authorityRole,
          assigneeUid: selected.uid,
          assigneeAppointment: selected.appointmentTitle,
          resolverRuleVersion: selected.resolverRuleVersion,
          delegationId: selected.delegationId,
          at: now(),
          status: "PENDING_AUTHORISATION"
        };
        const next = await appendAudit(store, {
          ...record,
          assigneeUid: selected.uid,
          assigneeAppointment: selected.appointmentTitle,
          selectedAuthoriser: selected.uid,
          resolverRuleVersion: selected.resolverRuleVersion,
          delegationId: selected.delegationId
        }, event);
        const candidate = eligibleCandidates.find(item => item.uid === selected.uid);
        const notificationSent = await notify(deps, env, candidate?.email, "IRPA request authorisation assigned: " + record.title,
          "A request has been assigned to you. Request ID: " + id + "; category: " + record.category + "; type: " + record.requestType + ".");
        return json(200, { ok: true, request: next, notificationSent });
      }

      if ((action === "approve" || action === "reject") && request.method === "POST") {
        if (action === "reject" && !textField(body.reason, 2000)) fail(422, "REJECTION_REASON_REQUIRED", "A reason is required when rejecting a request.");
        if (record.status !== "PENDING_AUTHORISATION" || record.assigneeUid !== actor.uid) {
          fail(403, "REQUEST_ASSIGNEE_REQUIRED", "Only the currently assigned authorising officer may decide this request.");
        }
        const eligibility = deps.assertApproverEligible || employeeRegisterAssertApproverEligible;
        const resolverScope = {
          portal: record.resolverPortal || requestResolverScope(record).portal,
          docType: record.resolverDocType || requestResolverScope(record).docType
        };
        const approval = await eligibility({
          portal: resolverScope.portal,
          docType: resolverScope.docType,
          requesterId: record.requesterUid,
          approverId: actor.uid,
          deps: deps.resolverDeps || deps,
          env,
          context: {}
        });
        const status = action === "approve" ? "APPROVED" : "REJECTED";
        const event = {
          id: id + "-" + ((record.audit?.length || 0) + 1),
          requestId: id,
          action: status,
          actorUid: actor.uid,
          actorAuthorityRole: actor.authorityRole,
          approverAppointment: approval.appointmentTitle,
          approverRuleVersion: approval.ruleVersion || "IRPA-EMPLOYEE-APPROVER-V1",
          delegationId: approval.delegationId || null,
          reason: action === "reject" ? textField(body.reason, 2000) : null,
          at: now(),
          status
        };
        const next = await appendAudit(store, { ...record, status, approvalStatus: status, approvedByUid: action === "approve" ? actor.uid : null }, event);
        if (action === "approve" && record.documentType) {
          const existingDocumentRequest = await store.get("documentGovernanceRequests", id);
          if (!existingDocumentRequest) {
            await store.create("documentGovernanceRequests", id, {
              id,
              type: record.documentType,
              requesterUid: record.requesterUid,
              requesterRole: record.requesterAuthorityRole,
              requesterEmail: record.requesterEmail || null,
              tier: record.tier,
              details: record.documentFields || {},
              status: "APPROVED",
              approvalStatus: "APPROVED",
              authorisingOfficerUid: actor.uid,
              authorisingOfficerRole: approval.appointmentTitle,
              authorisingOfficerName: clean(actor.claims.name || actor.claims.displayName),
              assigneeUid: actor.uid,
              assigneeRole: approval.appointmentTitle,
              assigneeName: clean(actor.claims.name || actor.claims.displayName),
              decisionByUid: actor.uid,
              authorisedAt: event.at,
              decidedAt: event.at,
              createdAt: record.createdAt,
              updatedAt: event.at,
              audit: [...(record.audit || []), event]
            });
          } else if (existingDocumentRequest.requesterUid !== record.requesterUid ||
                     existingDocumentRequest.type !== record.documentType ||
                     existingDocumentRequest.status !== "APPROVED") {
            fail(409, "DOCUMENT_REQUEST_MIRROR_CONFLICT", "The approved document request could not be safely linked to its issuance record.");
          }
        }
        const email = await requesterEmail(record, env, deps);
        const notificationSent = await notify(deps, env, email, "IRPA request " + status.toLowerCase() + ": " + record.title,
          "Your request " + id + " has been " + status.toLowerCase() + (action === "reject" ? ". Reason: " + textField(body.reason, 2000) : ".") );
        return json(200, { ok: true, request: next, notificationSent });
      }
      return json(405, { ok: false, error: "Method not allowed." });
    } catch (error) {
      return json(Number(error?.status) || 500, {
        ok: false,
        error: String(error?.message || "Request authorisation failed."),
        code: error?.code || "REQUEST_AUTHORISATION_ERROR"
      });
    }
  };
}
