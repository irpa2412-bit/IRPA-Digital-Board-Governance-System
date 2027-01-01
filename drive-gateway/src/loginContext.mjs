const INACTIVE_STATUSES = new Set(["inactive", "disabled", "suspended", "expired", "revoked"]);

function normalized(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function splitRoles(values) {
  return values.flatMap(value => String(value || "").split(",").map(item => item.trim()).filter(Boolean));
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

export function buildAuthenticatedLoginContext({ uid, email, firebaseClaims = {}, adminDocument, memberDocuments = [], employeeDocuments = [], toPlain }) {
  const clean = document => document ? { id: recordId(document), ...(toPlain(document) || {}) } : null;
  const admin = clean(adminDocument);
  const activeRecord = record => {
    if (!record) return false;
    const status = String(record.status || record.employmentStatus || record.registrationStatus || "Active").trim().toLowerCase();
    return !INACTIVE_STATUSES.has(status);
  };
  const uniqueById = records => [...new Map(records.filter(Boolean).map(item => [
    String(item.id || item.uid || item.employeeNumber || item.email), item
  ])).values()];
  const members = uniqueById(memberDocuments.map(clean)).filter(record => activeRecord(record) && hasFirebaseUid(record, uid));
  const employees = uniqueById(employeeDocuments.map(clean)).filter(record => activeRecord(record) && (
    hasFirebaseUid(record, uid) || hasAdministratorUid(record, uid)
  ));
  const isCurrentExecutiveDirectorRecord = record => {
    const appointments = [
      ...(record?.currentAppointment && typeof record.currentAppointment === "object" ? [record.currentAppointment] : []),
      ...(Array.isArray(record?.appointments) ? record.appointments : [])
    ];
    return appointments.some(appointment => appointment?.current !== false &&
      normalized(appointment?.title || appointment?.position || appointment?.designation ||
        appointment?.institutionalDesignation || record?.role || record?.position) === "executive director");
  };
  // An explicit Administrator-to-Employee link to the active ED appointment
  // identifies the office-holder even when the same Firebase account also has
  // a direct departmental Employee Register record.
  const employee = employees.find(record => hasAdministratorUid(record, uid) &&
    isCurrentExecutiveDirectorRecord(record)) || employees[0] || null;
  // Employee Register records may store the held office in the current
  // institutional designation rather than the legacy role/title fields.
  // Expose that same current appointment capacity to the selector; do not
  // promote a historical appointment (current:false) into an active authority.
  const currentAppointmentRoles = employees.flatMap(record => {
    const current = record?.currentAppointment && typeof record.currentAppointment === "object" &&
      record.currentAppointment.current !== false ? [record.currentAppointment] : [];
    const currentHistory = Array.isArray(record?.appointments)
      ? record.appointments.filter(appointment => appointment?.current === true)
      : [];
    return [...current, ...currentHistory].flatMap(appointment => [
      appointment?.role, appointment?.title, appointment?.position,
      appointment?.designation, appointment?.institutionalDesignation,
      appointment?.departmentalRole,
      ...(Array.isArray(appointment?.roles) ? appointment.roles : []),
      ...(Array.isArray(appointment?.assignedRoles) ? appointment.assignedRoles : [])
    ]);
  });
  const employeeRoles = [...new Set([
    ...employees.flatMap(record => [
      ...(Array.isArray(record?.roles) ? record.roles : []), record?.role,
      record?.institutionalDesignation,
      ...(Array.isArray(record?.assignedRoles) ? record.assignedRoles : []),
      ...(Array.isArray(record?.selectedRoles) ? record.selectedRoles : []),
      ...(Array.isArray(record?.roleAssignments) ? record.roleAssignments : [])
    ]),
    ...currentAppointmentRoles
  ].flatMap(value => splitRoles([value])))];

  const financeRoleAliases = new Map([
    ["financepersonnel","Finance Personnel"],
    ["financemanager","Finance Manager"],
    ["accountant","Accountant"],
    ["financeofficer","Finance Officer"],
    ["executivedirector","Executive Director"],
    ["directorfinanceadministration","Director Finance & Administration"],
    ["directorfinanceandadministration","Director Finance and Administration"],
    ["directoroffinanceandadministration","Director of Finance and Administration"],
    ["directoroffinanceadministration","Director of Finance and Administration"]
  ]);
  const financeRoleValues = employees.flatMap(record => [
    record?.title, record?.position, record?.departmentalRole,
    record?.currentAppointment?.title, record?.currentAppointment?.position,
    record?.currentAppointment?.designation, record?.jobTitle
  ]).map(value => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
  financeRoleValues.forEach(value => {
    const role = financeRoleAliases.get(value);
    if (role && !employeeRoles.includes(role)) employeeRoles.push(role);
  });

  const contextValues = employees.flatMap(record => [
    record?.department, record?.unit, record?.jobTitle, record?.position, record?.title, record?.designation
  ]).map(normalized).filter(Boolean);
  if (
    contextValues.some(value => value === "it" || value === "it unit" || value.includes("information technology") ||
      value.includes("it specialist") || value.includes("information technology officer")) &&
    !employeeRoles.some(role => ["IT Specialist", "Information Technology Officer"].includes(role))
  ) employeeRoles.push("IT Specialist");

  const configuredRoles = splitRoles(Array.isArray(firebaseClaims.irpaRoles) ? firebaseClaims.irpaRoles : []);
  if (firebaseClaims.admin === true && !configuredRoles.includes("Administrator")) configuredRoles.unshift("Administrator");
  const configuredAuthorityMap = new Map();
  configuredRoles.forEach(role => {
    const cleanRole = String(role || "").trim();
    if (!cleanRole) return;
    const authorityId = "IRPA-AUTH-" + cleanRole.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
    configuredAuthorityMap.set(authorityId, {
      id: authorityId, authorityId, role: cleanRole, pathway: configuredPathwayFor(cleanRole),
      source: "Gateway Configuration", active: true
    });
  });

  const slug = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  const authorityMap = new Map();
  const addAuthority = (role, record, source) => {
    const cleanRole = String(role || "").trim();
    if (!cleanRole) return;
    const suppliedId = String(record?.accessAuthorityId || record?.authorityId || "").trim();
    const authorityId = suppliedId || "IRPA-AUTH-" + slug(cleanRole) + (record?.unit ? "-" + slug(record.unit) : "");
    const existing = authorityMap.get(authorityId);
    const authority = {
      id: authorityId, authorityId, role: cleanRole, pathway: pathwayFor(cleanRole, record),
      department: record?.department || null, unit: record?.unit || null, source, active: true
    };
    authorityMap.set(authorityId, existing ? { ...existing, ...authority } : authority);
  };

  if (admin?.active === true) addAuthority("Administrator", admin, "Administrator Registry");
  members.forEach(record => {
    const values = [
      ...(Array.isArray(record?.roles) ? record.roles : []), record?.role, record?.boardPosition
    ].flatMap(value => splitRoles([value]));
    const guaranteed = values.length ? values : [String(record?.boardPosition || "Board Member").trim()];
    guaranteed.filter(Boolean).forEach(role => addAuthority(role, record, "Member Register"));
  });
  employees.forEach(record => {
    const values = [
      ...(Array.isArray(record?.roles) ? record.roles : []), record?.role,
      ...(Array.isArray(record?.assignedRoles) ? record.assignedRoles : []),
      ...(Array.isArray(record?.selectedRoles) ? record.selectedRoles : []),
      ...(Array.isArray(record?.roleAssignments) ? record.roleAssignments : [])
    ].flatMap(value => splitRoles([value]));
    const institutionalFallback = String(record?.jobTitle || record?.position || record?.title || record?.designation || record?.department || "Employee").trim();
    const guaranteed = values.length ? values : [institutionalFallback];
    guaranteed.filter(Boolean).forEach(role => addAuthority(role, record, "Employee Register"));
  });
  employeeRoles.forEach(role => addAuthority(role, employee, "Employee Register"));

  const authorities = [...configuredAuthorityMap.values(), ...authorityMap.values()]
    .filter((authority, index, list) => list.findIndex(item => String(item.authorityId) === String(authority.authorityId)) === index);

  return {
    ok: true, uid, email,
    administrator: admin?.active === true ? admin : null,
    member: members[0] || null,
    employee: employee ? { ...employee, roles: [...new Set([...(Array.isArray(employee.roles) ? employee.roles : []), ...employeeRoles])] } : null,
    roles: configuredRoles.length ? configuredRoles : employeeRoles,
    authorities,
    identityResolution: employee
      ? (hasAdministratorUid(employee, uid) && !hasFirebaseUid(employee, uid) ? "ADMINISTRATOR_LINK" : "UID")
      : "NONE"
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
    if (admin?.active === true) {
      const linkedFields = ["administratorUid", "adminUid", "linkedAdministratorUid"];
      for (const field of linkedFields) {
        const matches = await getFirestoreDocumentsByField(env, "employees", field, uid, adminToken, 10);
        const explicitMatches = matches.filter(document =>
          hasAdministratorUid(firestoreDocumentToPlain(document) || {}, uid));
        employeeDocuments.push(...explicitMatches);
        if (explicitMatches.length) break;
      }
      // Keep explicit administrator-linked ED records alongside a direct
      // departmental Employee record. The authenticated UID remains the
      // identity key; email/name similarity is never used for ownership.
    }

    return json(buildAuthenticatedLoginContext({
      uid, email, firebaseClaims: claims.firebaseClaims || {},
      adminDocument, memberDocuments, employeeDocuments, toPlain: firestoreDocumentToPlain
    }), 200, corsHeaders(request));
  };
}
