import { createInstitutionalUidLink, createVerifiedUidPrincipal } from "./uidIdentityContract.mjs";
import { createPositionAppointmentUidLink } from "./positionAppointmentUidLink.mjs";
import { buildAppointedOfficerProfileDistribution } from "./appointedOfficerProfileDistribution.mjs";

const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code) => {
  throw Object.assign(new Error(message), { code });
};

/**
 * Administrative Profiles' UID distribution stage.
 *
 * PCU context remains immutable. This layer associates PCU person-targeted
 * references with institutional personnel records only through exact,
 * verified Firebase UID matches. Appointment bindings additionally join an
 * explicit PCU Position UID to a Firebase Person UID through the authoritative
 * Administrative Profiles appointment record. This does not infer
 * appointments, permissions or effective authority.
 */
export function distributePcuUidContextToAdministrativeProfiles({
  principal,
  translatedPcuContext,
  personnelRecords = [],
  appointments = [],
  tenantId,
  subjectUid
} = {}) {
  const tenant = clean(tenantId);
  const verifiedPrincipal = createVerifiedUidPrincipal({ verified: principal?.authenticated === true, provider: principal?.identityProvider, uid: principal?.uid });
  if (!tenant || translatedPcuContext?.sourcePortal !== "PCU" ||
      translatedPcuContext?.tenantId !== tenant ||
      !translatedPcuContext?.authorityContext) {
    fail("A tenant-matched translated PCU authority context is required.", "INVALID_PCU_DISTRIBUTION_CONTEXT");
  }
  if (!Array.isArray(personnelRecords)) {
    fail("Administrative Profiles personnel records must be supplied as a list.", "INVALID_PERSONNEL_RECORDS");
  }
  if (!Array.isArray(appointments)) {
    fail("Administrative Profiles appointment records must be supplied as a list.", "INVALID_APPOINTMENT_RECORDS");
  }

  const requestedSubjectUid = clean(subjectUid);
  const assignments = translatedPcuContext.dutyContext?.assignments || [];
  const delegations = translatedPcuContext.delegationContext || [];
  const targetedUids = new Set([
    ...assignments.map(item => clean(item.assignmentTargetUid)),
    ...delegations.flatMap(item => [clean(item.delegatorUid), clean(item.delegateUid)]),
    ...appointments.map(item => clean(item.personUid)),
    requestedSubjectUid
  ].filter(Boolean));
  const recordsByUid = new Map();
  for (const record of personnelRecords) {
    const uid = clean(record?.uid || record?.firebaseAuthUid || record?.authUid);
    if (!uid || !targetedUids.has(uid)) continue;
    const recordTenant = clean(record?.tenantId || record?.institutionalTenantId);
    if (recordTenant !== tenant) continue;
    const recordRef = clean(record?.recordRef);
    const personRef = clean(record?.personRef);
    const recordType = clean(record?.recordType);
    if (!recordRef || !personRef || !recordType) {
      fail("UID-matched personnel records require explicit tenant, recordRef, personRef and recordType provenance.", "INCOMPLETE_PERSONNEL_PROVENANCE");
    }
    const link = createInstitutionalUidLink({
      verifierPrincipal: verifiedPrincipal,
      expectedUid: uid,
      tenantId: tenant,
      recordType,
      recordRef,
      personRef,
      record
    });
    const list = recordsByUid.get(uid) || [];
    list.push(link);
    recordsByUid.set(uid, list);
  }

  const positions = translatedPcuContext.positionContext || translatedPcuContext.authorityContext.positions || [];
  const positionsByUid = new Map(positions.filter(item => clean(item.positionUid)).map(item => [clean(item.positionUid), item]));
  const seenAppointmentUids = new Set();
  const appointmentIdentityLinks = [];
  const unresolvedAppointmentUids = [];
  for (const appointment of appointments) {
    const appointmentUid = clean(appointment?.appointmentUid);
    const appointmentRef = clean(appointment?.recordRef || appointment?.sourceRef);
    const positionUid = clean(appointment?.positionUid);
    const personUid = clean(appointment?.personUid);
    if (!appointmentUid || !appointmentRef || !positionUid || !personUid ||
        clean(appointment?.sourcePortal) !== "ADMINISTRATIVE_PROFILES" ||
        clean(appointment?.tenantId) !== tenant) {
      fail("Appointment bindings require a tenant-scoped Administrative Profiles source record with explicit appointment, position and person UIDs.", "INCOMPLETE_APPOINTMENT_PROVENANCE");
    }
    if (seenAppointmentUids.has(appointmentUid))
      fail("Appointment UIDs must be unique in one distribution response.", "DUPLICATE_APPOINTMENT_UID");
    seenAppointmentUids.add(appointmentUid);

    const position = positionsByUid.get(positionUid);
    const personRecords = recordsByUid.get(personUid) || [];
    const requestedPersonRef = clean(appointment.personRef);
    const matchingPeople = [...new Map(personRecords
      .filter(link => !requestedPersonRef || link.personRef === requestedPersonRef)
      .map(link => [link.personRef, link])).values()];
    if (!position || position.active === false || !personUid || matchingPeople.length !== 1) {
      appointmentIdentityLinks.push(Object.freeze({
        appointmentUid,
        appointmentSourceRef: appointmentRef,
        positionUid,
        personUid,
        resolved: false,
        reason: !position ? "POSITION_UID_UNRESOLVED" : matchingPeople.length === 0 ? "PERSON_UID_UNRESOLVED" : "PERSON_IDENTITY_AMBIGUOUS",
        binding: null
      }));
      unresolvedAppointmentUids.push(appointmentUid);
      continue;
    }

    const personLink = matchingPeople[0];
    const binding = createPositionAppointmentUidLink({
      tenantId: tenant,
      position: {
        ...position,
        identityKey: position.positionIdentityKey,
        sourceRef: position.sourceRef,
        sourcePortal: position.sourcePortal,
        authorityContextRef: position.authorityContextRef
      },
      person: {
        tenantId: tenant,
        personUid,
        identityKey: "FIREBASE_AUTH_UID",
        identityProvider: personLink.identityProvider,
        identityVerified: personLink.identityVerified,
        sourceRef: personLink.recordRef,
        personRef: personLink.personRef
      },
      appointment: {
        ...appointment,
        sourceRef: appointmentRef,
        sourcePortal: "ADMINISTRATIVE_PROFILES"
      }
    });
    appointmentIdentityLinks.push(Object.freeze({
      appointmentUid,
      appointmentSourceRef: appointmentRef,
      positionUid,
      personUid,
      resolved: true,
      reason: null,
      binding
    }));
  }

  const subjectIdentityLinks = requestedSubjectUid ? Object.freeze([...(recordsByUid.get(requestedSubjectUid) || [])]) : Object.freeze([]);
  const assignmentIdentityLinks = [];
  const unresolvedAssignmentUids = [];
  for (const assignment of assignments) {
    const uid = clean(assignment.assignmentTargetUid);
    if (!uid) continue;
    const links = recordsByUid.get(uid) || [];
    assignmentIdentityLinks.push(Object.freeze({
      assignmentSourceRef: assignment.sourceRef,
      uid,
      identityLinks: Object.freeze([...links]),
      resolved: links.length > 0
    }));
    if (links.length === 0) unresolvedAssignmentUids.push(uid);
  }

  const delegationIdentityLinks = [];
  const unresolvedDelegationUids = [];
  for (const delegation of delegations) {
    for (const role of ["delegator", "delegate"]) {
      const uid = clean(delegation[role + "Uid"]);
      if (!uid) continue;
      const links = recordsByUid.get(uid) || [];
      delegationIdentityLinks.push(Object.freeze({
        delegationSourceRef: delegation.sourceRef,
        party: role,
        uid,
        identityLinks: Object.freeze([...links]),
        resolved: links.length > 0
      }));
      if (links.length === 0) unresolvedDelegationUids.push(uid);
    }
  }

  const officerProfileDistribution = requestedSubjectUid &&
    appointments.some(item => clean(item?.personUid) === requestedSubjectUid)
    ? buildAppointedOfficerProfileDistribution({
        principal,
        translatedPcuContext,
        personnelRecords,
        appointments: appointments.filter(item => clean(item?.personUid) === requestedSubjectUid),
        tenantId: tenant,
        subjectUid: requestedSubjectUid
      })
    : null;

  const referencedUids = new Set([
    ...assignmentIdentityLinks.map(item => item.uid),
    ...delegationIdentityLinks.map(item => item.uid)
  ]);
  const identityLinks = [...referencedUids].flatMap(uid => recordsByUid.get(uid) || []);

  return Object.freeze({
    distributionVersion: "PCU-ADMIN-PROFILES-UID-DISTRIBUTION-V1",
    sourcePortal: "PCU",
    destinationPortal: "ADMINISTRATIVE_PROFILES",
    tenantId: tenant,
    principalUid: verifiedPrincipal.uid,
    identityProvider: "FIREBASE_AUTH",
    authorityContext: translatedPcuContext.authorityContext,
    identityLinks: Object.freeze(identityLinks),
    subjectUid: requestedSubjectUid || null,
    subjectIdentityLinks,
    unresolvedSubjectUid: requestedSubjectUid && subjectIdentityLinks.length === 0 ? requestedSubjectUid : null,
    assignmentIdentityLinks: Object.freeze(assignmentIdentityLinks),
    delegationIdentityLinks: Object.freeze(delegationIdentityLinks),
    appointmentIdentityLinks: Object.freeze(appointmentIdentityLinks),
    officerProfileDistribution,
    unresolvedAppointmentUids: Object.freeze([...new Set(unresolvedAppointmentUids)]),
    unresolvedAssignmentUids: Object.freeze([...new Set(unresolvedAssignmentUids)]),
    unresolvedDelegationUids: Object.freeze([...new Set(unresolvedDelegationUids)]),
    permissionsActivated: false,
    grantedClaims: Object.freeze([])
  });
}
