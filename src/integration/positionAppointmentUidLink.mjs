const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code) => { throw Object.assign(new Error(message), { code }); };
export const POSITION_APPOINTMENT_UID_LINK_VERSION = "IRPA-POSITION-APPOINTMENT-UID-V1";

/**
 * Links a stable PCU position identity to a Firebase person identity through
 * the authoritative Administrative Profiles appointment record.
 * The binding carries position authority context; it does not itself activate
 * permissions or decide whether the appointment is currently exercisable.
 */
export function createPositionAppointmentUidLink({ tenantId, position, person, appointment } = {}) {
  const tenant = clean(tenantId);
  const positionUid = clean(position?.positionUid);
  const personUid = clean(person?.personUid);
  const appointmentUid = clean(appointment?.appointmentUid);
  const positionRef = clean(position?.sourceRef);
  const personRecordRef = clean(person?.sourceRef);
  const personRef = clean(person?.personRef);
  const appointmentRef = clean(appointment?.sourceRef);
  const appointmentLetterDocumentUid = clean(appointment?.appointmentLetterDocumentUid);
  const appointmentLetterSourceRef = clean(appointment?.appointmentLetterSourceRef);
  if (!tenant || !positionUid || !personUid || !appointmentUid || !positionRef || !personRecordRef || !personRef || !appointmentRef || !appointmentLetterDocumentUid || !appointmentLetterSourceRef)
    fail("Tenant, stable position/person/appointment UIDs, source references and the stamped appointment-letter Document UID are required.", "INCOMPLETE_POSITION_APPOINTMENT_LINK");
  for (const record of [position, person, appointment]) {
    if (clean(record?.tenantId) !== tenant)
      fail("Position, person and appointment records must belong to the same tenant.", "POSITION_APPOINTMENT_TENANT_MISMATCH");
  }
  if (clean(position.identityKey) !== "PCU_POSITION_UID" ||
      clean(person.identityKey) !== "FIREBASE_AUTH_UID" ||
      clean(appointment.positionUid) !== positionUid ||
      clean(appointment.personUid) !== personUid)
    fail("The authoritative appointment must explicitly bind this PCU Position UID to this Firebase Person UID.", "POSITION_APPOINTMENT_UID_MISMATCH");
  if (!clean(position.sourcePortal) || clean(position.sourcePortal) !== "PCU" ||
      !clean(person.identityProvider) || clean(person.identityProvider) !== "FIREBASE_AUTH" ||
      person.identityVerified !== true ||
      clean(appointment.sourcePortal) !== "ADMINISTRATIVE_PROFILES")
    fail("Position, verified person identity and appointment must retain their authoritative portal provenance.", "POSITION_APPOINTMENT_PROVENANCE_REQUIRED");
  const authorityContextRef = clean(position.authorityContextRef);
  if (!authorityContextRef)
    fail("Position authority context must retain its PCU source reference.", "MISSING_POSITION_AUTHORITY_CONTEXT");
  return Object.freeze({
    linkVersion: POSITION_APPOINTMENT_UID_LINK_VERSION,
    tenantId: tenant,
    positionUid,
    positionSourceRef: positionRef,
    positionIdentityKey: "PCU_POSITION_UID",
    personUid,
    personSourceRef: personRecordRef,
    personRef,
    personIdentityKey: "FIREBASE_AUTH_UID",
    appointmentUid,
    appointmentSourceRef: appointmentRef,
    appointmentLetterDocumentUid,
    appointmentLetterSourceRef,
    appointmentStatus: clean(appointment.status).toUpperCase(),
    effectiveFrom: appointment.effectiveFrom ?? null,
    effectiveTo: appointment.effectiveTo ?? null,
    appointmentScope: Object.freeze([...(Array.isArray(appointment.scope) ? appointment.scope : [])]),
    appointmentLimits: appointment.limits ?? null,
    positionAuthorityContextRef: authorityContextRef,
    authoritySource: "PCU_POSITION_CONTEXT_VIA_ADMINISTRATIVE_PROFILES",
    bindingValidated: true,
    authoritativeSourceVerificationRequired: true,
    identityVerificationRequired: true,
    authorityActivated: false,
    permissionsActivated: false,
    grantedClaims: Object.freeze([]),
    resolutionRequirement: "AUTHORIZATION_AND_APPROVALS_MUST_VALIDATE_APPOINTMENT_STATUS_EFFECTIVE_DATES_SCOPE_LIMITS_AND_ACTION_AGAINST_PCUs_POSITION_CONTEXT"
  });
}
