const clean = value => typeof value === "string" ? value.trim() : "";
const list = value => Array.isArray(value) ? value : [];
const fail = (message, code) => { throw Object.assign(new Error(message), { code }); };

/**
 * Builds informational content for an appointed officer's Administrative Profile.
 * The source appointment and PCU records remain authoritative; this projection
 * neither edits them nor activates authority, permissions or approval claims.
 */
export function buildAppointedOfficerProfileDistribution({
  principal, translatedPcuContext, personnelRecords = [], appointments = [],
  tenantId, subjectUid
} = {}) {
  const tenant = clean(tenantId);
  const subject = clean(subjectUid);
  if (principal?.authenticated !== true || principal?.identityProvider !== "FIREBASE_AUTH" ||
      !clean(principal?.uid) || !tenant || !subject) {
    fail("A verified Firebase actor, tenant and exact officer UID are required.", "VERIFIED_PROFILE_IDENTITY_REQUIRED");
  }
  if (translatedPcuContext?.sourcePortal !== "PCU" || translatedPcuContext?.tenantId !== tenant) {
    fail("A tenant-matched PCU context is required.", "PCU_PROFILE_CONTEXT_REQUIRED");
  }
  const people = list(personnelRecords).filter(record =>
    clean(record?.uid || record?.firebaseAuthUid || record?.authUid) === subject &&
    clean(record?.tenantId || record?.institutionalTenantId) === tenant
  );
  const personRefs = [...new Set(people.map(record => clean(record?.personRef)).filter(Boolean))];
  if (!people.length || people.some(record => !clean(record?.recordRef) || !clean(record?.recordType)) || personRefs.length !== 1) {
    fail("The officer UID must resolve to one canonical, source-linked personnel identity.", "OFFICER_PROFILE_IDENTITY_UNRESOLVED");
  }
  const personRef = personRefs[0];
  const positions = list(translatedPcuContext.positionContext || translatedPcuContext.authorityContext?.positions);
  const positionsByUid = new Map(positions.filter(position => clean(position.positionUid)).map(position => [clean(position.positionUid), position]));
  const officerAppointments = list(appointments).filter(appointment => clean(appointment?.personUid) === subject);
  const resolvedAppointments = [];
  const unresolvedAppointments = [];
  for (const appointment of officerAppointments) {
    const appointmentUid = clean(appointment?.appointmentUid);
    const appointmentRef = clean(appointment?.recordRef || appointment?.sourceRef);
    const positionUid = clean(appointment?.positionUid);
    if (!appointmentUid || !appointmentRef || !positionUid ||
        clean(appointment?.sourcePortal) !== "ADMINISTRATIVE_PROFILES" ||
        clean(appointment?.tenantId) !== tenant ||
        (clean(appointment?.personRef) && clean(appointment.personRef) !== personRef)) {
      fail("Appointment records require exact tenant, appointment, position, person UID and source provenance.", "APPOINTMENT_PROFILE_PROVENANCE_INVALID");
    }
    const position = positionsByUid.get(positionUid);
    if (!position) {
      unresolvedAppointments.push(Object.freeze({ appointmentUid, appointmentRef, positionUid, reason: "POSITION_UID_UNRESOLVED" }));
      continue;
    }
    resolvedAppointments.push(Object.freeze({
      appointmentUid, appointmentRef, positionUid, positionSourceRef: position.sourceRef,
      personUid: subject, personRef, status: clean(appointment.status),
      effectiveFrom: appointment.effectiveFrom ?? null, effectiveTo: appointment.effectiveTo ?? null,
      scope: appointment.scope ?? null, limits: appointment.limits ?? null,
      appointmentLetterDocumentUid: clean(appointment.appointmentLetterDocumentUid) || null,
      appointmentLetterSourceRef: clean(appointment.appointmentLetterSourceRef) || null,
      positionTitle: position.title, positionStatus: position.status
    }));
  }
  if (!resolvedAppointments.length) {
    fail("No source-linked appointment for this exact officer UID and a known Position UID was found.", "OFFICER_APPOINTMENT_UNRESOLVED");
  }
  const positionUids = new Set(resolvedAppointments.map(item => item.positionUid));
  const nodePositionByRef = new Map(list(translatedPcuContext.organisationalContext?.nodes)
    .filter(node => clean(node.positionUid)).map(node => [clean(node.sourceRef), clean(node.positionUid)]));
  const dutiesByRef = new Map(list(translatedPcuContext.dutyContext?.duties).map(duty => [clean(duty.sourceRef), duty]));
  const dutyAssignments = list(translatedPcuContext.dutyContext?.assignments).flatMap(assignment => {
    const directPerson = clean(assignment.assignmentTargetUid) === subject;
    const assignedPositionUid = nodePositionByRef.get(clean(assignment.assignmentTargetRef)) || "";
    const positionMatch = assignment.assignmentTargetType === "ORGANISATIONAL_POSITION_OR_UNIT" && positionUids.has(assignedPositionUid);
    if (!directPerson && !positionMatch) return [];
    const duty = dutiesByRef.get(clean(assignment.dutyRef));
    if (!duty) return [];
    return [Object.freeze({
      assignmentSourceRef: assignment.sourceRef, dutySourceRef: duty.sourceRef,
      positionUid: positionMatch ? assignedPositionUid : null,
      dutyTitle: duty.title, description: duty.description, cadence: duty.cadence,
      serviceStandard: duty.serviceStandard, performanceIndicators: duty.performanceIndicators,
      assignmentStatus: assignment.status, effectiveFrom: assignment.effectiveFrom,
      dueAt: assignment.dueAt, revokedAt: assignment.revokedAt,
      semantics: "PROFILE_DUTY_INFORMATION_ONLY_NOT_AUTHORITY"
    })];
  });
  const jobDescriptions = [...new Map(resolvedAppointments.map(appointment => {
    const position = positionsByUid.get(appointment.positionUid);
    return [appointment.positionUid, Object.freeze({
      positionUid: appointment.positionUid, sourceRef: position.sourceRef,
      title: position.title, department: position.department, unit: position.unit,
      reportingLine: position.reportingLine, status: position.jobDescription?.status || position.status,
      version: position.jobDescription?.version ?? position.version ?? null,
      purpose: position.jobDescription?.purpose || "",
      keyDuties: Object.freeze(list(position.jobDescription?.keyDuties)),
      dailyActions: Object.freeze(list(position.jobDescription?.dailyActions)),
      weeklyActions: Object.freeze(list(position.jobDescription?.weeklyActions)),
      monthlyActions: Object.freeze(list(position.jobDescription?.monthlyActions)),
      quarterlyActions: Object.freeze(list(position.jobDescription?.quarterlyActions)),
      annualActions: Object.freeze(list(position.jobDescription?.annualActions)),
      authorityBoundary: position.jobDescription?.authorityBoundary || "Job description is informational and does not independently grant authority."
    })];
  }))].map(([, value]) => value);
  return Object.freeze({
    distributionVersion: "APPOINTED-OFFICER-PROFILE-CONTENT-V1",
    tenantId: tenant, subjectUid: subject, identityKey: "FIREBASE_AUTH_UID",
    personRef, personnelSourceRefs: Object.freeze(people.map(record => clean(record.recordRef))),
    appointmentRecords: Object.freeze(resolvedAppointments),
    unresolvedAppointments: Object.freeze(unresolvedAppointments),
    dutyAssignments: Object.freeze(dutyAssignments),
    jobDescriptions: Object.freeze(jobDescriptions),
    permissionsActivated: false, authorityActivated: false, grantedClaims: Object.freeze([])
  });
}
