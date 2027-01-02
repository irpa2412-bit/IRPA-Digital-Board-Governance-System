const INACTIVE_STATUSES = new Set(["inactive", "disabled", "suspended", "expired", "revoked"]);

function normalized(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function splitRoles(values) {
  return values.flatMap(value => String(value || "").split(",").map(item => item.trim()).filter(Boolean));
}
function uniqueRolesByAuthorityId(values) {
  const roles = new Map();
  for (const value of values) {
    const role = String(value || "").trim();
    if (!role) continue;
    const authorityId = "IRPA-AUTH-" + role.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
    if (!roles.has(authorityId)) roles.set(authorityId, role);
  }
  return [...roles.values()];
}

function recordId(document) {
  return String(document?.name || "").split("/").pop() || "";
}

function hasFirebaseUid(record, uid) {
  const expected = String(uid || "").trim();
  return Boolean(expected) && [record?.uid, record?.authUid, record?.userUid, record?.firebaseUid, record?.id]
    .some(value => String(value || "").trim() === expected);
}

function hasAdministratorUid(record, uid) {
  const expected = String(uid || "").trim();
  return Boolean(expected) && [record?.administratorUid, record?.adminUid, record?.linkedAdministratorUid]
    .some(value => String(value || "").trim() === expected);
}

function pathwayFor(role, record) {
  const normalizedRole = normalized(role);
  const department = normalized(record?.department);
  if (normalizedRole === "administrator" || normalizedRole === "executive director") return "Executive Office Department";
  if (normalizedRole.includes("internal oversight")) return "Internal Oversight Department";
  if (normalizedRole.includes("finance")) return "Finance & Administration Department";
  if (normalizedRole.includes("human resources") || normalizedRole.startsWith("hr ")) return "Human Resources Department";
  if (normalizedRole.includes("livestock")) return "Livestock Department";
  if (normalizedRole.includes("environment") || normalizedRole.includes("rangeland")) return "Environment & Rangeland Department";
  if (normalizedRole.includes("outreach") || normalizedRole.includes("community development")) return "Outreach & Community Development Department";
  if (normalizedRole.includes("field")) return "Field Operations Department";
  if (normalizedRole.includes("procurement")) return "Finance & Administration Department · Procurement Unit";
  if (normalizedRole === "it" || normalizedRole.includes("information technology")) return "Information Technology Department";
  if (department) return String(record?.department || "").trim() + " Department";
  return "Institutional Governance Workspace";
}

function configuredPathwayFor(role) {
  const normalizedRole = normalized(role);
  if (normalizedRole === "administrator" || normalizedRole === "executive director") return "Executive Office Department";
  if (normalizedRole.includes("internal oversight")) return "Internal Oversight Department";
  if (normalizedRole.includes("finance")) return "Finance & Administration Department";
  if (normalizedRole.includes("human resources") || normalizedRole.startsWith("hr ")) return "Human Resources Department";
  if (normalizedRole.includes("livestock")) return "Livestock Department";
  if (normalizedRole.includes("environment") || normalizedRole.includes("rangeland")) return "Environment & Rangeland Department";
  if (normalizedRole.includes("outreach") || normalizedRole.includes("community development")) return "Outreach & Community Development Department";
  if (normalizedRole.includes("field")) return "Field Operations Department";
  if (normalizedRole.includes("procurement")) return "Finance & Administration Department · Procurement Unit";
  if (normalizedRole === "it" || normalizedRole.includes("information technology")) return "Information Technology Department";
  return "Institutional Governance Workspace";
}

function appointmentDate(value,{end=false}={}) {
  const raw=String(value||"").trim();
  if(!raw)return null;
  const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(raw);
  const parsed=new Date(dateOnly?raw+(end?"T23:59:59.999+03:00":"T00:00:00.000+03:00"):raw);
  return Number.isFinite(parsed.getTime())?parsed:null;
}
function currentAppointments(record,now) {
  const candidates=[
    ...(record?.currentAppointment&&typeof record.currentAppointment==="object"?[record.currentAppointment]:[]),
    ...(Array.isArray(record?.appointments)?record.appointments:[])
  ];
  return candidates.filter(appointment=>{
    if(appointment?.current!==true)return false;
    const from=appointmentDate(appointment.effectiveFrom||appointment.effectiveFromAt||appointment.startDate);
    const to=appointmentDate(appointment.effectiveTo||appointment.effectiveToAt||appointment.endDate,{end:true});
    return (!from||from<=now)&&(!to||to>=now);
  });
}
function appointmentRole(appointment) {
  return String(appointment?.title||appointment?.position||appointment?.designation||
    appointment?.institutionalDesignation||appointment?.departmentalRole||"").trim();
}
function testRecord(record) {
  return String(record?.recordOrigin||"").toUpperCase()==="TRIAL"||
    record?.trialData===true||record?.isTrial===true||record?.fixture===true||
    record?.testAccount===true||record?.accountEnvironment==="TEST";
}
export function buildAuthenticatedLoginContext({ uid, email, firebaseClaims = {}, adminDocument, memberDocuments = [], employeeDocuments = [], toPlain, now = new Date() }) {
  const clean = document => document ? { id: recordId(document), ...(toPlain(document) || {}) } : null;
  const admin = clean(adminDocument);
  const activeRecord = record => {
    if (!record) return false;
    const statuses=[record.status,record.employmentStatus,record.registrationStatus]
      .filter(value=>value!==null&&value!==undefined&&String(value).trim()!=="")
      .map(value=>String(value).trim().toLowerCase());
    return (!statuses.length||statuses.some(value=>["active","activated","registered"].includes(value)))&&
      !statuses.some(value=>INACTIVE_STATUSES.has(value));
  };
  const uniqueById = records => [...new Map(records.filter(Boolean).map(item => [
    String(item.id || item.uid || item.employeeNumber || item.email), item
  ])).values()];
  const members = uniqueById(memberDocuments.map(clean)).filter(record => activeRecord(record) && hasFirebaseUid(record, uid));
  const employees = uniqueById(employeeDocuments.map(clean)).filter(record => activeRecord(record) && (
    hasFirebaseUid(record, uid) || hasAdministratorUid(record, uid)
  ));
  const edRecords=employees.filter(record=>currentAppointments(record,now)
    .some(appointment=>normalized(appointmentRole(appointment)).replace(/[^a-z0-9]/g,"")==="executivedirector"));
  const currentEmployeeRecords=employees.filter(record=>currentAppointments(record,now).length>0);
  const ambiguous=edRecords.length>1||
    (edRecords.length===0&&employees.length>1&&currentEmployeeRecords.length!==1);
  const employee=edRecords.length===1?edRecords[0]:
    (edRecords.length===0&&!ambiguous&&currentEmployeeRecords.length===1?currentEmployeeRecords[0]:
      (employees.length===1?employees[0]:null));
  const member=!employee&&!ambiguous&&members.length===1?members[0]:null;
  const identityLinkType=employee
    ?(hasAdministratorUid(employee,uid)&&!hasFirebaseUid(employee,uid)?"ADMINISTRATOR_LINK":"UID")
    :member?"UID":"NONE";
  const isExecutiveDirector=Boolean(employee&&edRecords.length===1);
  const employeeCurrentAppointments=employee?currentAppointments(employee,now):[];
  const employeeRoles=isExecutiveDirector?["Executive Director"]:
    employee?[...new Set((employeeCurrentAppointments.length?employeeCurrentAppointments.flatMap(appointment=>[
      appointment.role,appointment.title,appointment.position,appointment.designation,
      appointment.institutionalDesignation,appointment.departmentalRole,
      ...(Array.isArray(appointment.roles)?appointment.roles:[]),
      ...(Array.isArray(appointment.assignedRoles)?appointment.assignedRoles:[])
    ]):[
      ...(Array.isArray(employee.roles)?employee.roles:[]),employee.role,employee.title,employee.jobTitle,employee.position,employee.institutionalDesignation,
      ...(Array.isArray(employee.assignedRoles)?employee.assignedRoles:[]),
      ...(Array.isArray(employee.selectedRoles)?employee.selectedRoles:[]),
      ...(Array.isArray(employee.roleAssignments)?employee.roleAssignments:[])
    ]).flatMap(value=>splitRoles([value])).filter(value=>normalized(value).replace(/[^a-z0-9]/g,"")!=="executivedirector"))]:[];
  const memberRoles=member?[...new Set([
    ...(Array.isArray(member.roles)?member.roles:[]),member.role,member.boardPosition
  ].flatMap(value=>splitRoles([value])).filter(Boolean))]:[];
  const selectedRoles=isExecutiveDirector?["Executive Director"]:employee?employeeRoles:member?memberRoles:[];
  const configuredRoles=splitRoles(Array.isArray(firebaseClaims.irpaRoles)?firebaseClaims.irpaRoles:[]);
  const adminActive=admin?.active===true;
  const selectedRecord=employee||member;
  const roles=ambiguous?[]:employee?selectedRoles:member?
    uniqueRolesByAuthorityId([...memberRoles,...configuredRoles]):
    uniqueRolesByAuthorityId([...configuredRoles,...(firebaseClaims.admin===true||adminActive?["Administrator"]:[])]);
  const authorities=roles.map(role=>{
    const cleanRole=String(role||"").trim();
    const authorityId="IRPA-AUTH-"+cleanRole.toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,48);
    return {id:authorityId,authorityId,role:cleanRole,
      pathway:pathwayFor(cleanRole,selectedRecord||{}),
      department:selectedRecord?.department||null,unit:selectedRecord?.unit||null,
      source:employee?"Employee Register":configuredRoles.some(value=>{
        const configuredId="IRPA-AUTH-"+String(value||"").trim().toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,48);
        return configuredId===authorityId;
      })?"Gateway Configuration":member?"Member Register":"Gateway Configuration",active:true};
  });
  const linkedRecords=[
    ...members.map(record=>({collection:"members",id:record.id,uid:record.uid||record.id,
      linkedBy:"FIREBASE_UID",role:String(record.boardPosition||record.role||"Member"),
      appointment:null,isTest:testRecord(record),...(testRecord(record)?{testOwnerLinkPresent:Boolean(record.testAccountOwnerUid||record.testOwnerUid||record.testAccountOwnerFirebaseUid)}:{}),recordOrigin:record.recordOrigin||"PRODUCTION"})),
    ...employees.map(record=>{
      const appointments=currentAppointments(record,now);
      const appointment=appointments.length===1?appointments[0]:null;
      return {collection:"employees",id:record.id,uid:record.uid||record.id,
        linkedBy:hasAdministratorUid(record,uid)&&!hasFirebaseUid(record,uid)?"ADMINISTRATOR_UID":"FIREBASE_UID",
        role:isExecutiveDirector&&record.id===employee?.id?"Executive Director":
          String(appointment?appointmentRole(appointment):record.role||record.jobTitle||record.position||"Unresolved"),
        appointment:appointment?{
          title:appointmentRole(appointment),
          effectiveFrom:appointment.effectiveFrom||appointment.effectiveFromAt||appointment.startDate||null,
          effectiveTo:appointment.effectiveTo||appointment.effectiveToAt||appointment.endDate||null,
          current:appointment.current===true
        }:null,
        isTest:testRecord(record),...(testRecord(record)?{testOwnerLinkPresent:Boolean(record.testAccountOwnerUid||record.testOwnerUid||record.testAccountOwnerFirebaseUid)}:{}),recordOrigin:record.recordOrigin||"PRODUCTION"};
    })
  ];
  const identityResolution=ambiguous?"AMBIGUOUS":
    isExecutiveDirector?"EXECUTIVE_DIRECTOR_APPOINTMENT":
    employee?identityLinkType:
    member?"MEMBER_REGISTER":
    roles.length?"GATEWAY_CONFIGURATION":"NONE";
  return {
    ok:true,uid,email,
    administrator:adminActive?admin:null,
    member,
    employee:employee?{...employee,roles:employeeRoles}:null,
    roles,authorities,linkedRecords,identityLinkType,
    recognisedRole:roles.length===1?roles[0]:null,
    identityResolution,
    testAccount:linkedRecords.length>0&&linkedRecords.every(record=>record.isTest),
    testAuditNote:linkedRecords.some(record=>record.isTest)
      ?"TEST account/register record. This identity is for isolated testing only and must not be treated as production authority."
      :null
  };
}

export function createLoginContextRoute(dependencies) {
  const {
    authenticateFirebaseRequest, getFirestoreAdminAccessToken, getFirestoreDocument,
    getFirestoreDocumentsByField, firestoreDocumentToPlain, json, corsHeaders
  } = dependencies;

  return async function loginContextRoute(request, env) {
    if (request.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405, corsHeaders(request));
    let claims;
    try {
      claims = await authenticateFirebaseRequest(request, env, { skipActivation: true });
    } catch (error) {
      const message = String(error?.message || error);
      const authenticationFailure = message === "Firebase authentication is required." ||
        message.startsWith("Invalid Firebase") || message === "Firebase token is expired." ||
        message === "Firebase token signing key not found.";
      if (authenticationFailure) {
        return json({ ok: false, error: "Authentication is required to resolve the IRPA login context." }, 401, corsHeaders(request));
      }
      throw error;
    }
    const uid = String(claims?.user_id || "").trim();
    if (!uid) return json({ ok: false, error: "Authentication is required to resolve the IRPA login context." }, 401, corsHeaders(request));

    const adminToken = await getFirestoreAdminAccessToken(env);
    const [adminDocument, directMember, directEmployee] = await Promise.all([
      getFirestoreDocument(env, `adminProfiles/${uid}`, adminToken),
      getFirestoreDocument(env, `members/${uid}`, adminToken),
      getFirestoreDocument(env, `employees/${uid}`, adminToken)
    ]);
    const memberDocuments = directMember ? [directMember] : [];
    const employeeDocuments = directEmployee ? [directEmployee] : [];
    const email = String(claims.email || "").trim().toLowerCase();

    // A profile is an authenticated identity only when its registered Firebase
    // UID matches this token. Email is not an ownership key: shared or stale
    // emails must never select another person's Member/Employee profile.
    if (!directMember) {
      const uidMatches = await getFirestoreDocumentsByField(env, "members", "uid", uid, adminToken, 10);
      memberDocuments.push(...uidMatches.filter(document => String((firestoreDocumentToPlain(document) || {}).uid || "").trim() === uid));
    }
    if (!directEmployee) {
      for (const field of ["uid", "authUid", "userUid", "firebaseUid"]) {
        const uidMatches = await getFirestoreDocumentsByField(env, "employees", field, uid, adminToken, 10);
        employeeDocuments.push(...uidMatches.filter(document => hasFirebaseUid(firestoreDocumentToPlain(document) || {}, uid)));
      }
    }

    const admin = adminDocument ? firestoreDocumentToPlain(adminDocument) : null;
    // Employee Register identity links are authoritative only when they match this
    // authenticated Firebase UID. Query explicit administrator-link fields for every
    // signed-in account; an active Administrator profile is not required to prove the link.
    const linkedFields = ["administratorUid", "adminUid", "linkedAdministratorUid"];
    for (const field of linkedFields) {
      const matches = await getFirestoreDocumentsByField(env, "employees", field, uid, adminToken, 10);
      const explicitMatches = matches.filter(document =>
        hasAdministratorUid(firestoreDocumentToPlain(document) || {}, uid));
      employeeDocuments.push(...explicitMatches);
      if (explicitMatches.length) break;
    }

    return json(buildAuthenticatedLoginContext({
      uid, email, firebaseClaims: claims.firebaseClaims || {},
      adminDocument, memberDocuments, employeeDocuments, toPlain: firestoreDocumentToPlain
    }), 200, corsHeaders(request));
  };
}
