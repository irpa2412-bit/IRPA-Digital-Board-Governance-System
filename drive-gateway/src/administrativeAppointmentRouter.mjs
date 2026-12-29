const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code, status = 403) => { throw Object.assign(new Error(message), { code, status }); };
const encode = value => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number" && Number.isFinite(value)) return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key,item]) => [key,encode(item)])) } };
  return { stringValue: String(value) };
};
const documentId = raw => String(raw?.name || "").split("/").pop() || "";
const dateValue = value => {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : null;
};

export function createAdministrativeAppointmentRouter(deps = {}) {
  const {
    authenticateFirebaseRequest, getFirebaseProjectId, getFirestoreAdminAccessToken,
    getFirestoreDocument, getFirestoreDocumentsByField, firestoreDocumentToPlain,
    readAccessAuthoritySession, verifyGatewaySigningAuthority, json, corsHeaders,
    fetchFn = fetch, now = () => new Date()
  } = deps;
  if ([authenticateFirebaseRequest,getFirebaseProjectId,getFirestoreAdminAccessToken,getFirestoreDocument,
       getFirestoreDocumentsByField,firestoreDocumentToPlain,json,corsHeaders].some(fn => typeof fn !== "function"))
    throw new Error("Administrative appointment Gateway dependencies are incomplete.");

  async function actor(request, env) {
    const claims = await authenticateFirebaseRequest(request, env);
    const uid = clean(claims?.user_id);
    if (!uid) fail("Sign in before managing appointment records.", "AUTHENTICATION_REQUIRED", 401);
    return { claims, uid };
  }
  async function manager(request, env, claims, uid) {
    const sessionId = clean(request.headers.get("x-irpa-access-session"));
    const session = await readAccessAuthoritySession(env, uid, sessionId);
    const role = clean(session?.authorityRole);
    const permitted = ["EXECUTIVE DIRECTOR","DIRECTOR HUMAN RESOURCES","HR MANAGER","HR OFFICER"];
    if (!role || !permitted.includes(role.toUpperCase()))
      fail("A current Executive Director or Human Resources authority session is required to administer appointments.", "APPOINTMENT_ADMIN_AUTHORITY_REQUIRED");
    await verifyGatewaySigningAuthority(env, {
      uid, email:clean(claims?.email), token:claims?.token,
      firebaseClaims:claims?.firebaseClaims || {}
    }, role);
    return session;
  }
  async function readPosition(env, token, positionUid) {
    const project = getFirebaseProjectId(env);
    const parent = `projects/${project}/databases/(default)/documents/pcuTenants/irpa`;
    const response = await fetchFn(`https://firestore.googleapis.com/v1/${parent}:runQuery`, {
      method:"POST", headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
      body:JSON.stringify({structuredQuery:{from:[{collectionId:"jobDescriptions"}],where:{fieldFilter:{field:{fieldPath:"positionUid"},op:"EQUAL",value:{stringValue:positionUid}}},limit:10}})
    });
    if (!response.ok) fail("PCU position source could not be read.", "PCU_POSITION_READ_FAILED", 503);
    const rows = await response.json();
    const found = (Array.isArray(rows)?rows:[]).filter(row=>row.document).map(row=>({
      ...firestoreDocumentToPlain(row.document), id:documentId(row.document),
      sourceRef:`PCU:POSITION:${documentId(row.document)}`
    }));
    if (found.length !== 1) fail(found.length ? "The supplied Position UID is ambiguous in PCU." : "The supplied Position UID does not exist in PCU.", found.length ? "POSITION_UID_AMBIGUOUS" : "POSITION_UID_NOT_FOUND", 422);
    if (clean(found[0].status).toUpperCase() !== "ACTIVE") fail("The PCU position is not active.", "POSITION_NOT_ACTIVE", 422);
    return found[0];
  }
  async function readPerson(env, token, personUid) {
    const [employees,members] = await Promise.all([
      getFirestoreDocumentsByField(env,"employees","uid",personUid,token,20),
      getFirestoreDocumentsByField(env,"members","uid",personUid,token,20)
    ]);
    const rows = [
      ...employees.map(raw=>({...(firestoreDocumentToPlain(raw)||{}),recordRef:`EMPLOYEES:${documentId(raw)}`,recordType:"EMPLOYEE"})),
      ...members.map(raw=>({...(firestoreDocumentToPlain(raw)||{}),recordRef:`MEMBERS:${documentId(raw)}`,recordType:"MEMBER"}))
    ].filter(row=>clean(row.uid||row.firebaseAuthUid||row.authUid)===personUid);
    const refs=[...new Set(rows.map(row=>clean(row.personRef)).filter(Boolean))];
    if (!rows.length || rows.some(row=>!clean(row.recordRef)) || refs.length !== 1)
      fail("The supplied Person UID does not resolve to one canonical, source-linked personnel identity.", "PERSON_UID_UNRESOLVED", 422);
    return { rows, personRef:refs[0], sourceRefs:rows.map(row=>row.recordRef) };
  }
  async function readStampedAppointmentLetter(env, token, documentUid) {
    if (!documentUid) fail("Select the system-UID-stamped Appointment Letter document.", "APPOINTMENT_LETTER_UID_REQUIRED", 422);
    const raw = await getFirestoreDocument(env,"documents/"+encodeURIComponent(documentUid),token);
    const doc = raw ? firestoreDocumentToPlain(raw) : null;
    if (!doc || clean(doc.documentUid)!==documentUid || !/appointment letter/i.test(clean(doc.documentType||doc.title)))
      fail("The supplied Document UID does not resolve to a registered Appointment Letter.", "APPOINTMENT_LETTER_UID_UNRESOLVED", 422);
    return { sourceRef:`DOCUMENTS:${documentUid}`, documentUid };
  }
  async function writeRecord(env, token, id, record, merge = false) {
    const project = getFirebaseProjectId(env);
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/administrativeProfileAppointments/${encodeURIComponent(id)}`;
    const existing = await getFirestoreDocument(env,"administrativeProfileAppointments/"+id,token);
    if (!merge && existing) fail("Appointment UID collision; no record was overwritten.", "APPOINTMENT_UID_COLLISION", 409);
    const response = await fetchFn(url,{method:"PATCH",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(record).map(([key,value])=>[key,encode(value)]))})});
    if (!response.ok) fail("Appointment record could not be saved through Gateway.", "APPOINTMENT_WRITE_FAILED", 503);
    return record;
  }
  async function listAppointments(env, token, personUid) {
    const rows = await getFirestoreDocumentsByField(env,"administrativeProfileAppointments","personUid",personUid,token,100);
    return rows.map(raw=>({id:documentId(raw),...(firestoreDocumentToPlain(raw)||{})}))
      .sort((a,b)=>String(b.effectiveFrom||"").localeCompare(String(a.effectiveFrom||"")));
  }

  return async function administrativeAppointmentRouter(request, env, pathname = new URL(request.url).pathname.replace(/\\/+$/,"")) {
    if (pathname !== "/api/admin-profile/appointments" && !pathname.startsWith("/api/admin-profile/appointments/")) return null;
    try {
      const {claims,uid} = await actor(request,env);
      const token = await getFirestoreAdminAccessToken(env);
      if (request.method === "GET" && pathname === "/api/admin-profile/appointments") {
        const personUid = clean(new URL(request.url).searchParams.get("personUid")) || uid;
        if (personUid !== uid) await manager(request,env,claims,uid);
        return json({ok:true,appointments:await listAppointments(env,token,personUid)},200,corsHeaders(request));
      }
      if (request.method !== "POST") return json({ok:false,error:"Method not allowed.",reasonCode:"METHOD_NOT_ALLOWED"},405,corsHeaders(request));
      await manager(request,env,claims,uid);
      const body = await request.json();
      const parts = pathname.split("/").filter(Boolean);
      if (parts.length === 5 && parts[4] === "revoke") {
        const appointmentUid = clean(parts[3]);
        const raw = await getFirestoreDocument(env,"administrativeProfileAppointments/"+appointmentUid,token);
        if (!raw) fail("Appointment record was not found.", "APPOINTMENT_NOT_FOUND", 404);
        const existing = firestoreDocumentToPlain(raw)||{};
        if (clean(existing.personUid) !== clean(body.personUid)) fail("Appointment subject does not match the selected profile.", "APPOINTMENT_SUBJECT_MISMATCH", 409);
        if (clean(existing.status).toUpperCase() === "REVOKED") return json({ok:true,appointment:{id:appointmentUid,...existing},idempotent:true},200,corsHeaders(request));
        const updated = {...existing,status:"REVOKED",revoked:true,revokedAt:now().toISOString(),revokedByUid:uid,updatedAt:now().toISOString(),updatedByUid:uid};
        await writeRecord(env,token,appointmentUid,updated,true);
        await audit(env,token,{eventType:"APPOINTMENT_REVOKED",appointmentUid,personUid:existing.personUid,positionUid:existing.positionUid,actorUid:uid,sourceRecordRefs:[`ADMINISTRATIVE_PROFILES:APPOINTMENT:${appointmentUid}`]});
        return json({ok:true,appointment:{id:appointmentUid,...updated}},200,corsHeaders(request));
      }
      if (pathname !== "/api/admin-profile/appointments") return json({ok:false,error:"Unknown appointment operation.",reasonCode:"UNKNOWN_APPOINTMENT_OPERATION"},404,corsHeaders(request));
      const personUid = clean(body.personUid), positionUid = clean(body.positionUid);
      const effectiveFrom = clean(body.effectiveFrom), effectiveTo = clean(body.effectiveTo);
      const scopes = Array.isArray(body.scope) ? body.scope.map(clean).filter(Boolean) : [];
      const documentUid = clean(body.appointmentLetterDocumentUid);
      if (!personUid || !positionUid || !effectiveFrom || !scopes.length)
        fail("Person UID, exact PCU Position UID, effective-from date and at least one explicit action scope are required.", "APPOINTMENT_FIELDS_REQUIRED", 422);
      const start = dateValue(effectiveFrom), end = effectiveTo ? dateValue(effectiveTo) : null;
      if (start === null || (effectiveTo && end === null) || (end !== null && end < start))
        fail("Appointment effective dates are invalid or reversed.", "APPOINTMENT_DATES_INVALID", 422);
      const [person,position,letter] = await Promise.all([
        readPerson(env,token,personUid),readPosition(env,token,positionUid),readStampedAppointmentLetter(env,token,documentUid)
      ]);
      const existing = await listAppointments(env,token,personUid);
      if (existing.some(item=>clean(item.positionUid)===positionUid && clean(item.status).toUpperCase()==="ACTIVE" && !item.revoked && !item.revokedAt &&
          dateValue(item.effectiveFrom)!==null && dateValue(item.effectiveFrom)<=Date.now() && (!item.effectiveTo || dateValue(item.effectiveTo)>=Date.now())))
        fail("A current appointment already exists for this person and Position UID. Review or revoke it before adding another.", "CURRENT_APPOINTMENT_ALREADY_EXISTS", 409);
      const appointmentUid = "APPT-"+now().toISOString().slice(0,10).replace(/-/g,"")+"-"+crypto.randomUUID();
      const record = {
        appointmentUid,tenantId:"irpa",personUid,personRef:person.personRef,
        positionUid,positionSourceRef:position.sourceRef,
        appointmentLetterDocumentUid:letter.documentUid,appointmentLetterSourceRef:letter.sourceRef,
        effectiveFrom,effectiveTo:effectiveTo||null,status:"ACTIVE",scope:scopes,limits:clean(body.limits),
        sourcePortal:"ADMINISTRATIVE_PROFILES",sourceRef:`ADMINISTRATIVE_PROFILES:APPOINTMENT:${appointmentUid}`,
        createdAt:now().toISOString(),createdByUid:uid,updatedAt:now().toISOString(),updatedByUid:uid,
        permissionsActivated:false,authorityActivated:false,grantedClaims:[]
      };
      await writeRecord(env,token,appointmentUid,record,false);
      await audit(env,token,{eventType:"APPOINTMENT_CREATED",appointmentUid,personUid,positionUid,actorUid:uid,sourceRecordRefs:[...person.sourceRefs,position.sourceRef,letter.sourceRef,record.sourceRef]});
      return json({ok:true,appointment:{id:appointmentUid,...record}},201,corsHeaders(request));
    } catch(error) {
      return json({ok:false,error:String(error?.message||"Appointment request failed."),reasonCode:String(error?.code||"APPOINTMENT_REQUEST_FAILED")},Number(error?.status)||503,corsHeaders(request));
    }
  };

  async function audit(env,token,event) {
    const id=crypto.randomUUID(),project=getFirebaseProjectId(env);
    const fields=Object.fromEntries(Object.entries({...event,tenantId:"irpa",createdAt:now().toISOString(),recordOrigin:"GATEWAY"}).map(([key,value])=>[key,encode(value)]));
    const response=await fetchFn(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/authorityChainInquiryAudit?documentId=${id}`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({fields})});
    if(!response.ok)fail("Appointment audit record could not be persisted.","APPOINTMENT_AUDIT_FAILED",503);
  }
}
