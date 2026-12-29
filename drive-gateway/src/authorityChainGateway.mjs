import { createAuthorityChainAdapter } from "../../src/integration/authorityChainAdapter.mjs";
import { translatePcuContextForAdministrativeProfiles } from "../../src/integration/pcuAdministrativeProfileTranslator.mjs";
import { distributePcuUidContextToAdministrativeProfiles } from "../../src/integration/administrativeProfileUidDistributor.mjs";
import { evaluatePositionActionAuthority } from "../../src/integration/positionActionAuthorityEvaluator.mjs";

const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code, status = 503) => { throw Object.assign(new Error(message), { code, status }); };
const PCU_COLLECTIONS = Object.freeze(["nodes","reportingEdges","duties","dutyAssignments","mandates","jobDescriptions","delegations","workflowDefinitions"]);
const PCU_FIELD_ALLOWLIST = new Set(["authorityContext"]);
const ADMIN_FIELD_ALLOWLIST = new Set(["authorityContext","subjectIdentityLinks","appointmentIdentityLinks","officerProfileDistribution"]);

function encodeFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number" && Number.isFinite(value)) return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeFirestoreValue) } };
  if (typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key,item]) => [key,encodeFirestoreValue(item)])) } };
  return { stringValue: String(value) };
}

function documentId(document) {
  return String(document?.name || "").split("/").pop() || "";
}

export function createAuthorityChainGatewayRouter(deps = {}) {
  const {
    authenticateFirebaseRequest,
    getFirebaseProjectId,
    getFirestoreAdminAccessToken,
    getFirestoreDocument,
    getFirestoreDocumentsByField,
    firestoreDocumentToPlain,
    readAccessAuthoritySession,
    verifyGatewaySigningAuthority,
    json,
    corsHeaders,
    fetchFn = fetch,
    now = () => new Date()
  } = deps;

  if ([authenticateFirebaseRequest,getFirebaseProjectId,getFirestoreAdminAccessToken,getFirestoreDocument,
       getFirestoreDocumentsByField,firestoreDocumentToPlain,json,corsHeaders].some(item => typeof item !== "function")) {
    throw new Error("Gateway authority-chain dependencies are incomplete.");
  }

  async function listPcuCollection(env, token, collectionName) {
    if (!PCU_COLLECTIONS.includes(collectionName)) fail("Unapproved PCU source collection.", "PCU_COLLECTION_NOT_ALLOWED", 400);
    const project = getFirebaseProjectId(env);
    const parent = `projects/${project}/databases/(default)/documents/pcuTenants/irpa`;
    const response = await fetchFn(`https://firestore.googleapis.com/v1/${parent}:runQuery`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collectionName }], limit: 1000 } })
    });
    if (!response.ok) fail("PCU source read failed.", "PCU_SOURCE_READ_FAILED", 503);
    const rows = await response.json();
    return (Array.isArray(rows) ? rows : []).filter(row => row.document).map(row => ({
      ...firestoreDocumentToPlain(row.document),
      id: documentId(row.document)
    }));
  }

  async function readPcuContext(env, token) {
    const [tenantRaw, ...collections] = await Promise.all([
      getFirestoreDocument(env, "pcuTenants/irpa", token),
      ...PCU_COLLECTIONS.map(name => listPcuCollection(env, token, name))
    ]);
    const grouped = Object.fromEntries(PCU_COLLECTIONS.map((name,index) => [name,collections[index]]));
    const positions = grouped.jobDescriptions;
    const translated = translatePcuContextForAdministrativeProfiles({
      tenantId: "irpa",
      tenantConfig: firestoreDocumentToPlain(tenantRaw) || {},
      nodes: grouped.nodes,
      reportingEdges: grouped.reportingEdges,
      duties: grouped.duties,
      dutyAssignments: grouped.dutyAssignments,
      mandates: grouped.mandates,
      positions,
      delegations: grouped.delegations,
      approvalWorkflows: grouped.workflowDefinitions
    });
    return { translated, sourceRecordRefs: translated.sourceRecordRefs };
  }

  async function readAdministrativeProfilesContext({ env, token, principal, tenantId, subjectUid, positionUid = "" }) {
    if (tenantId !== "irpa") fail("Unsupported institutional tenant.", "TENANT_NOT_SUPPORTED", 400);
    const profileDocs = await getFirestoreDocumentsByField(env,"administrativeProfiles","subjectUid",subjectUid,token,10);
    if (profileDocs.length > 1) fail("Multiple Administrative Profiles match the same verified subject UID.", "AMBIGUOUS_ADMINISTRATIVE_PROFILE", 409);
    const profileRaw = profileDocs[0] || null;
    const profile = profileRaw ? firestoreDocumentToPlain(profileRaw) : null;
    const profileId = profileRaw ? documentId(profileRaw) : "";
    const [employeeDocs,memberDocs,appointmentDocs,pcu] = await Promise.all([
      getFirestoreDocumentsByField(env,"employees","uid",subjectUid,token,20),
      getFirestoreDocumentsByField(env,"members","uid",subjectUid,token,20),
      getFirestoreDocumentsByField(env,"administrativeProfileAppointments","personUid",subjectUid,token,100),
      readPcuContext(env,token)
    ]);
    const personnelRecords = [
      ...employeeDocs.map(raw => ({...firestoreDocumentToPlain(raw),id:documentId(raw),tenantId:clean(firestoreDocumentToPlain(raw)?.tenantId || firestoreDocumentToPlain(raw)?.institutionalTenantId),recordType:"EMPLOYEE",recordRef:`EMPLOYEES:${documentId(raw)}`})),
      ...memberDocs.map(raw => ({...firestoreDocumentToPlain(raw),id:documentId(raw),tenantId:clean(firestoreDocumentToPlain(raw)?.tenantId || firestoreDocumentToPlain(raw)?.institutionalTenantId),recordType:"MEMBER",recordRef:`MEMBERS:${documentId(raw)}`}))
    ].filter(record => clean(record.uid || record.firebaseAuthUid || record.authUid) === subjectUid);
    const appointments = appointmentDocs.map(raw => ({
      ...firestoreDocumentToPlain(raw),
      id:documentId(raw),
      recordRef:`ADMINISTRATIVE_PROFILES:APPOINTMENT:${documentId(raw)}`,
      sourceRef:`ADMINISTRATIVE_PROFILES:APPOINTMENT:${documentId(raw)}`,
      sourcePortal:"ADMINISTRATIVE_PROFILES"
    }));
    const scopedAppointments = appointments.filter(record => !clean(positionUid) || clean(record.positionUid) === clean(positionUid));
    const distribution = distributePcuUidContextToAdministrativeProfiles({
      principal,
      translatedPcuContext:pcu.translated,
      personnelRecords,
      appointments:scopedAppointments,
      tenantId:"irpa",
      subjectUid
    });
    const officer = distribution.officerProfileDistribution;
    const positionUids = new Set((officer?.appointmentRecords || []).map(item => clean(item.positionUid)).filter(Boolean));
    const authorityPositions = pcu.translated.authorityContext.positions.filter(item => positionUids.has(clean(item.positionUid)));
    const authorityNodeRefs = new Set(pcu.translated.authorityContext.hierarchy.filter(item => positionUids.has(clean(item.positionUid))).map(item => clean(item.sourceRef)));
    const dutyAssignmentRefs = new Set((officer?.dutyAssignments || []).map(item => clean(item.assignmentSourceRef)));
    const dutyRefs = new Set((officer?.dutyAssignments || []).map(item => clean(item.dutySourceRef)));
    const authorityDuties = pcu.translated.authorityContext.dutyContext.filter(item => dutyRefs.has(clean(item.sourceRef)));
    const authorityAssignments = pcu.translated.authorityContext.dutyAssignments.filter(item => dutyAssignmentRefs.has(clean(item.sourceRef)));
    const authorityDelegations = pcu.translated.authorityContext.delegationContext.filter(item => clean(item.delegatorUid) === subjectUid || clean(item.delegateUid) === subjectUid);
    const mandateRefs = new Set([...authorityPositions.map(item => clean(item.mandateRef)), ...authorityDuties.map(item => clean(item.mandateRef))].filter(Boolean));
    const authorityMandates = pcu.translated.authorityContext.mandateContext.filter(item => mandateRefs.has(clean(item.sourceRef)));
    const authorityReporting = pcu.translated.authorityContext.reportingRelationships.filter(item => authorityNodeRefs.has(clean(item.fromNodeRef)) || authorityNodeRefs.has(clean(item.toNodeRef)));
    const authorityContext = Object.freeze({
      ...pcu.translated.authorityContext,
      sourceRecordRefs:Object.freeze([...authorityPositions.map(item=>item.sourceRef),...authorityPositions.map(item=>item.authorityContextRef),...authorityNodeRefs,...authorityReporting.map(item=>item.sourceRef),...authorityDuties.map(item=>item.sourceRef),...authorityAssignments.map(item=>item.sourceRef),...authorityDelegations.map(item=>item.sourceRef),...authorityMandates.map(item=>item.sourceRef)]),
      positions:Object.freeze(authorityPositions),
      hierarchy:Object.freeze(pcu.translated.authorityContext.hierarchy.filter(item=>authorityNodeRefs.has(clean(item.sourceRef)))),
      reportingRelationships:Object.freeze(authorityReporting),
      mandateContext:Object.freeze(authorityMandates),
      dutyContext:Object.freeze(authorityDuties),
      dutyAssignments:Object.freeze(authorityAssignments),
      delegationContext:Object.freeze(authorityDelegations),
      workflowStructure:Object.freeze([])
    });
    const refs = [
      ...(profileId ? ["ADMINISTRATIVE_PROFILES:" + profileId] : []),
      ...personnelRecords.map(record => record.recordRef),
      ...personnelRecords.map(record => clean(record.personRef)).filter(Boolean),
      ...scopedAppointments.map(record => record.recordRef),
      ...authorityContext.sourceRecordRefs
    ];
    return {
      profile: profile ? {
        profileId,
        subjectUid,
        recordType: profile.recordType || null,
        institutionalDesignation: profile.institutionalDesignation || null
      } : null,
      authorityContext,
      subjectIdentityLinks: distribution.subjectIdentityLinks,
      appointmentIdentityLinks: distribution.appointmentIdentityLinks,
      officerProfileDistribution: distribution.officerProfileDistribution,
      recordRefs: [...new Set(refs)]
    };
  }

  async function authorizeInquiry({ principal, requesterPortal, sourcePortal, subjectUid, purpose, request, env, claims }) {
    if (requesterPortal === "ADMINISTRATIVE_PROFILES" && sourcePortal === "PCU") {
      if (principal.uid === subjectUid) return { allowed: true };
      const token = await getFirestoreAdminAccessToken(env);
      const adminRaw = await getFirestoreDocument(env,`adminProfiles/${principal.uid}`,token);
      const admin = firestoreDocumentToPlain(adminRaw) || {};
      return { allowed: admin.active === true };
    }
    if (requesterPortal === "AUTHORIZATION_APPROVALS" && sourcePortal === "ADMINISTRATIVE_PROFILES") {
      const sessionId = clean(request.headers.get("x-irpa-access-session"));
      if (!sessionId || typeof readAccessAuthoritySession !== "function" || typeof verifyGatewaySigningAuthority !== "function")
        return { allowed: false };
      const session = await readAccessAuthoritySession(env,principal.uid,sessionId);
      if (!session?.authorityRole) return { allowed: false };
      await verifyGatewaySigningAuthority(env,{uid:principal.uid,email:String(claims?.email||""),token:claims?.token,firebaseClaims:claims?.firebaseClaims||{}},session.authorityRole);
      return { allowed: true };
    }
    return { allowed: false };
  }

  async function writeAudit(env, event) {
    const token = await getFirestoreAdminAccessToken(env);
    const project = getFirebaseProjectId(env);
    const id = crypto.randomUUID();
    const fields = Object.fromEntries(Object.entries({
      ...event,
      tenantId:"irpa",
      createdAt:now().toISOString(),
      recordOrigin:"GATEWAY"
    }).map(([key,value]) => [key,encodeFirestoreValue(value)]));
    const response = await fetchFn(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/authorityChainInquiryAudit?documentId=${encodeURIComponent(id)}`,{
      method:"POST",
      headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
      body:JSON.stringify({fields})
    });
    if (!response.ok) fail("Authority-chain audit record could not be persisted.", "AUTHORITY_AUDIT_WRITE_FAILED", 503);
    return `AUTHORITY_CHAIN_AUDIT:${id}`;
  }

  return async function authorityChainGatewayRouter(request, env, pathname = new URL(request.url).pathname.replace(/\/+$/,"")) {
    if (pathname !== "/api/integration/authority-chain/inquiry") return null;
    if (request.method !== "POST") return json({ok:false,error:"Method not allowed."},405,corsHeaders(request));
    try {
      const claims = await authenticateFirebaseRequest(request,env);
      const body = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) fail("A structured authority inquiry is required.", "INVALID_INQUIRY", 400);
      const requesterPortal = clean(body.requesterPortal);
      const sourcePortal = clean(body.sourcePortal);
      const connectionFlag = requesterPortal === "ADMINISTRATIVE_PROFILES"
        ? "AUTHORITY_CHAIN_PCU_TO_AP_ENABLED"
        : requesterPortal === "AUTHORIZATION_APPROVALS"
          ? "AUTHORITY_CHAIN_AP_TO_AA_ENABLED" : "";
      if (env.AUTHORITY_CHAIN_MASTER_ENABLED !== "true" ||
          env.AUTHORITY_CHAIN_OWNER_RELEASE_AUTHORIZED !== "true" ||
          !connectionFlag || env[connectionFlag] !== "true") {
        fail("This authority-chain connection is not enabled for release.", "AUTHORITY_CHAIN_DISABLED", 503);
      }
      const requestedFields = Array.isArray(body.requestedFields) ? body.requestedFields : [];
      const allowlist = sourcePortal === "PCU" ? PCU_FIELD_ALLOWLIST : ADMIN_FIELD_ALLOWLIST;
      if (requestedFields.some(field => !allowlist.has(clean(field)))) fail("The requested field list contains an unapproved field.", "FIELD_NOT_ALLOWED", 400);
      const principal = {uid:claims.user_id,authenticated:true,identityProvider:"FIREBASE_AUTH"};
      const handleInquiry = createAuthorityChainAdapter({
        authenticateRequester: async () => ({verified:true,provider:"FIREBASE_AUTH",uid:claims.user_id}),
        authorizeInquiry: args => authorizeInquiry({...args,request,env,claims}),
        readContext: async input => {
          const token = await getFirestoreAdminAccessToken(env);
          if (input.sourcePortal === "PCU") {
            const result = await readAdministrativeProfilesContext({
              env,token,principal,tenantId:input.tenantId,subjectUid:input.subjectUid,positionUid:input.positionUid
            });
            const allowed = new Set(input.requestedFields);
            const data = Object.fromEntries(Object.entries(result).filter(([key]) => allowed.has(key)));
            return {recordRefs:result.recordRefs,data};
          }
          if (input.sourcePortal === "ADMINISTRATIVE_PROFILES") {
            const result = await readAdministrativeProfilesContext({
              env,token,principal,tenantId:input.tenantId,subjectUid:input.subjectUid
            });
            const allowed = new Set(input.requestedFields);
            const data = Object.fromEntries(Object.entries(result).filter(([key]) => allowed.has(key)));
            return {recordRefs:result.recordRefs,data};
          }
          fail("Unsupported authority-chain source portal.", "INVALID_SOURCE_PORTAL", 400);
        },
        evaluateAuthorization: async ({ inquiry, positionAppointmentLinks, authorityContext }) => {
          const appointments = positionAppointmentLinks.map(item => ({
            appointmentUid:item.appointmentUid,
            personUid:item.personUid,
            positionUid:item.positionUid,
            status:item.appointmentStatus,
            effectiveFrom:item.effectiveFrom,
            effectiveTo:item.effectiveTo,
            scope:item.appointmentScope,
            limits:item.appointmentLimits,
            appointmentLetterDocumentUid:item.appointmentLetterDocumentUid,
            sourceRef:item.appointmentSourceRef,
            positionSourceRef:item.positionSourceRef,
            personSourceRef:item.personSourceRef,
            appointmentLetterSourceRef:item.appointmentLetterSourceRef
          }));
          const delegations = (authorityContext?.authorityContext?.delegationContext || [])
            .filter(item => item.delegateUid === inquiry.subjectUid);
          const token = await getFirestoreAdminAccessToken(env);
          const delegatorUids = [...new Set(delegations.map(item => clean(item.delegatorUid)).filter(Boolean))];
          const delegatorAppointments = [];
          for (const delegatorUid of delegatorUids) {
            const [appointmentRows,employeeRows,memberRows] = await Promise.all([
              getFirestoreDocumentsByField(env,"administrativeProfileAppointments","personUid",delegatorUid,token,100),
              getFirestoreDocumentsByField(env,"employees","uid",delegatorUid,token,20),
              getFirestoreDocumentsByField(env,"members","uid",delegatorUid,token,20)
            ]);
            const personnel = [...employeeRows,...memberRows].map(raw => ({
              ...(firestoreDocumentToPlain(raw)||{}),
              sourceRef:(employeeRows.includes(raw)?"EMPLOYEES:":"MEMBERS:")+documentId(raw)
            })).filter(item => clean(item.uid||item.firebaseAuthUid||item.authUid)===delegatorUid);
            const personRefs = [...new Set(personnel.map(item=>clean(item.personRef)).filter(Boolean))];
            if (personRefs.length !== 1 || personnel.length === 0) continue;
            for (const raw of appointmentRows) {
              const item = firestoreDocumentToPlain(raw)||{};
              if (clean(item.personUid)!==delegatorUid || clean(item.positionUid)!==inquiry.positionUid || clean(item.personRef)!==personRefs[0]) continue;
              delegatorAppointments.push({
                ...item,
                sourceRef:"ADMINISTRATIVE_PROFILES:APPOINTMENT:"+documentId(raw),
                personSourceRef:personnel[0].sourceRef
              });
            }
          }
          const evaluated = evaluatePositionActionAuthority({
            actorUid:inquiry.subjectUid,
            requesterUid:inquiry.requesterUid,
            positionUid:inquiry.positionUid,
            actionKey:inquiry.actionKey,
            actionScope:inquiry.actionScope,
            authorityVerified:true,
            appointments,
            delegations,
            delegatorAppointments,
            now:now().getTime()
          });
          const appointmentRefs = appointments.map(item=>item.sourceRef);
          const decisionRef = await writeAudit(env,{
            eventType:"AUTHORITY_ACTION_EVALUATED",
            requesterUid:inquiry.requesterUid,
            subjectUid:inquiry.subjectUid,
            positionUid:inquiry.positionUid,
            actionKey:inquiry.actionKey,
            actionScope:inquiry.actionScope,
            actionRef:inquiry.actionRef,
            purpose:inquiry.purpose,
            correlationId:inquiry.correlationId,
            decision:evaluated.decision,
            reasonCode:evaluated.reasonCode,
            reason:evaluated.reason,
            capacity:evaluated.capacity,
            sourceRecordRefs:[...appointmentRefs,...delegations.map(item=>item.sourceRef),...delegatorAppointments.map(item=>item.sourceRef)]
          });
          return {
            decision:evaluated.decision,
            reasonCode:evaluated.reasonCode,
            reason:evaluated.reason,
            decisionRef,
            recordRefs:[...evaluated.recordRefs,decisionRef]
          };
        },
        recordInquiryAudit: async event => { await writeAudit(env,event); }
      });
      const result = await handleInquiry({
        ...body,
        requesterUid:claims.user_id,
        requesterPortal,
        sourcePortal,
        requestedFields,
        __authenticatedUid:claims.user_id
      });
      return json({ok:true,result},200,corsHeaders(request));
    } catch (error) {
      const status = Number(error?.status) || 503;
      return json({ok:false,error:String(error?.message||"Authority-chain inquiry failed."),reasonCode:String(error?.code||"AUTHORITY_CHAIN_FAILED")},status,corsHeaders(request));
    }
  };

  return async function authorityChainGatewayRouter(request, env, pathname = new URL(request.url).pathname.replace(/\/+$/,"")) {
    if (pathname !== "/api/integration/authority-chain/inquiry") return null;
    if (request.method !== "POST") return json({ok:false,error:"Method not allowed."},405,corsHeaders(request));
    try {
      const claims = await authenticateFirebaseRequest(request,env);
      const body = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) fail("A structured authority inquiry is required.", "INVALID_INQUIRY", 400);
      const requesterPortal = clean(body.requesterPortal);
      const sourcePortal = clean(body.sourcePortal);
      const requestedFields = Array.isArray(body.requestedFields) ? body.requestedFields : [];
      const allowlist = sourcePortal === "PCU" ? PCU_FIELD_ALLOWLIST : ADMIN_FIELD_ALLOWLIST;
      if (requestedFields.some(field => !allowlist.has(clean(field)))) fail("The requested field list contains an unapproved field.", "FIELD_NOT_ALLOWED", 400);
      const result = await handleInquiry({
        ...body,
        requesterUid:claims.user_id,
        requesterPortal,
        sourcePortal,
        requestedFields,
        __authenticatedUid:claims.user_id,
        env,
        request
      });
      return json({ok:true,result},200,corsHeaders(request));
    } catch (error) {
      const status = Number(error?.status) || 503;
      return json({ok:false,error:String(error?.message||"Authority-chain inquiry failed."),reasonCode:String(error?.code||"AUTHORITY_CHAIN_FAILED")},status,corsHeaders(request));
    }
  };
}
