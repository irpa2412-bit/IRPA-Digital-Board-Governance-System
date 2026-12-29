const clean = value => typeof value === "string" ? value.trim() : "";
const list = value => Array.isArray(value) ? value : typeof value === "string" ? value.split(",").map(clean).filter(Boolean) : [];
function time(value) {
  if (value == null || value === "") return null;
  if (typeof value === "object" && Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}
function current(record, now) {
  const status = clean(record?.status).toUpperCase();
  if (!["ACTIVE", "APPROVED"].includes(status) || record?.revoked === true || record?.revokedAt || record?.revokedByUid || record?.endedAt) return false;
  const start = time(record?.effectiveFrom ?? record?.startsAt);
  const end = time(record?.effectiveTo ?? record?.endsAt);
  return start !== null && start <= now && (end === null || end >= now);
}
function scopeMatches(value, requested) {
  const scopes = list(value).map(item => item.toUpperCase());
  return scopes.includes("*") || scopes.includes(requested.toUpperCase());
}
function result(decision, reasonCode, reason, refs = [], capacity = null) {
  return Object.freeze({ decision, reasonCode, reason, capacity, recordRefs: Object.freeze([...new Set(refs.filter(Boolean))]) });
}

/**
 * Evaluates one action against exact, current AP appointment and PCU delegation
 * records. It never infers authority from a title, profile distribution or node.
 */
export function evaluatePositionActionAuthority({
  actorUid, requesterUid, positionUid, actionKey, actionScope,
  authorityVerified = false, appointments = [], delegations = [],
  delegatorAppointments = [], now = Date.now()
} = {}) {
  const actor = clean(actorUid), requester = clean(requesterUid), position = clean(positionUid);
  const action = clean(actionKey).toUpperCase(), scope = clean(actionScope);
  if (!actor || !position || !action || !scope)
    return result("INDETERMINATE", "ACTION_CONTEXT_INCOMPLETE", "The authenticated actor, exact Position UID, action and action scope are required.");
  if (!authorityVerified)
    return result("DENY", "GATEWAY_AUTHORITY_SESSION_UNVERIFIED", "The current Gateway authority session could not be verified.");
  if (["APPROVE", "REJECT"].includes(action) && requester && requester === actor)
    return result("DENY", "SELF_AUTHORISATION_FORBIDDEN", "A requester cannot approve or reject their own request.");

  const actorRows = appointments.filter(item =>
    clean(item?.personUid) === actor && clean(item?.positionUid) === position
  );
  const activeActorRows = actorRows.filter(item => current(item, Number(now)));
  if (activeActorRows.length > 1)
    return result("INDETERMINATE", "AMBIGUOUS_CURRENT_APPOINTMENT", "More than one current appointment matches this exact person and Position UID.", activeActorRows.map(x => x.sourceRef));
  if (activeActorRows.length === 1) {
    const appointment = activeActorRows[0];
    const refs = [appointment.sourceRef, appointment.positionSourceRef, appointment.personSourceRef, appointment.appointmentLetterSourceRef];
    if (!clean(appointment.appointmentUid))
      return result("DENY", "APPOINTMENT_UID_REQUIRED", "The current appointment has no stable appointment UID.", refs);
    if (!clean(appointment.appointmentLetterDocumentUid)) {
      // One-time 30-day compliance window set by the 29 Dec 2026 owner decision.
      // Position/person/appointment UIDs, current status, scope and limits remain mandatory.
      const graceOpensAt = Date.parse("2026-12-29T00:00:00+03:00");
      const graceClosesAt = Date.parse("2027-01-28T00:00:00+03:00");
      if (Number(now) < graceOpensAt || Number(now) >= graceClosesAt)
        return result("DENY", "APPOINTMENT_COMPLIANCE_GRACE_EXPIRED", "The 30-day appointment compliance period has closed; appointed-officer functions are suspended until the system-UID-stamped appointment letter is linked.", refs);
      if (!scopeMatches(appointment.scope, scope))
        return result("DENY", "APPOINTMENT_SCOPE_NOT_GRANTED", "The current appointment does not record this exact action scope.", refs);
      if (clean(appointment.limits))
        return result("INDETERMINATE", "APPOINTMENT_LIMITS_REQUIRE_REVIEW", "Appointment limits are recorded but cannot be safely evaluated by the current action resolver.", refs);
      return result("ALLOW", "APPOINTMENT_COMPLIANCE_GRACE_PERIOD", "Existing appointment-scoped functions remain available during the one-time 30-day compliance period; the stamped appointment letter must be linked before the deadline.", refs, "APPOINTEE_GRACE");
    }
    if (!scopeMatches(appointment.scope, scope))
      return result("DENY", "APPOINTMENT_SCOPE_NOT_GRANTED", "The current appointment does not record this exact action scope.", refs);
    if (clean(appointment.limits))
      return result("INDETERMINATE", "APPOINTMENT_LIMITS_REQUIRE_REVIEW", "Appointment limits are recorded but cannot be safely evaluated by the current action resolver.", refs);
    return result("ALLOW", null, "Current appointment, exact Position UID, action scope and stamped appointment-letter link are verified.", refs, "APPOINTEE");
  }

  const revokedActor = actorRows.find(item => clean(item.status).toUpperCase() === "REVOKED" || item.revoked === true || item.revokedAt || item.revokedByUid || item.endedAt);
  if (revokedActor)
    return result("DENY", "APPOINTMENT_REVOKED", "The matching appointment has been revoked or ended.", [revokedActor.sourceRef]);
  const expiredActor = actorRows.find(item => {
    const end = time(item.effectiveTo);
    return end !== null && end < Number(now);
  });
  if (expiredActor)
    return result("DENY", "APPOINTMENT_EXPIRED", "The matching appointment has expired.", [expiredActor.sourceRef]);
  const futureActor = actorRows.find(item => {
    const start = time(item.effectiveFrom);
    return start !== null && start > Number(now);
  });
  if (futureActor)
    return result("DENY", "APPOINTMENT_NOT_YET_EFFECTIVE", "The matching appointment has not reached its effective date.", [futureActor.sourceRef]);

  const relatedDelegations = delegations.filter(item =>
    clean(item?.delegateUid) === actor &&
    (!clean(item?.positionUid) || clean(item.positionUid) === position)
  );
  const expired = relatedDelegations.find(item => {
    const end = time(item.endsAt);
    return end !== null && end < Number(now);
  });
  if (expired)
    return result("DENY", "DELEGATION_EXPIRED", "The matching PCU delegation has expired.", [expired.sourceRef]);
  const revoked = relatedDelegations.find(item =>
    clean(item.status).toUpperCase() === "REVOKED" || item.revoked === true || item.revokedAt || item.revokedByUid || item.endedAt
  );
  if (revoked)
    return result("DENY", "DELEGATION_REVOKED", "The matching PCU delegation has been revoked or ended.", [revoked.sourceRef]);
  const delegation = relatedDelegations.find(item =>
    current({ status: item.status, effectiveFrom: item.startsAt, effectiveTo: item.endsAt, revoked: item.revoked, revokedAt: item.revokedAt, revokedByUid: item.revokedByUid, endedAt: item.endedAt }, Number(now)) &&
    scopeMatches(item.scopes, scope)
  );
  if (!delegation) {
    const hasUndelegated = relatedDelegations.length > 0;
    return result("DENY", hasUndelegated ? "NO_CURRENT_SCOPED_DELEGATION" : "NO_CURRENT_APPOINTMENT_OR_DELEGATION",
      hasUndelegated ? "No current delegation covers this exact action scope." : "No current appointment or delegation links this officer to the requested Position UID.",
      relatedDelegations.map(x => x.sourceRef));
  }
  if (clean(delegation.limits))
    return result("INDETERMINATE", "DELEGATION_LIMITS_REQUIRE_REVIEW", "Delegation limits are recorded but cannot be safely evaluated by the current action resolver.", [delegation.sourceRef]);
  const principalAppointmentRows = delegatorAppointments.filter(item =>
    clean(item?.personUid) === clean(delegation.delegatorUid) &&
    clean(item?.positionUid) === position
  );
  const currentPrincipalRows = principalAppointmentRows.filter(item => current(item, Number(now)));
  if (currentPrincipalRows.length !== 1)
    return result("DENY", currentPrincipalRows.length ? "AMBIGUOUS_DELEGATOR_APPOINTMENT" : "DELEGATOR_APPOINTMENT_NOT_CURRENT",
      "The delegator does not have exactly one current appointment for this Position UID.", [delegation.sourceRef, ...principalAppointmentRows.map(x => x.sourceRef)]);
  const principal = currentPrincipalRows[0];
  if (!clean(principal.appointmentUid))
    return result("DENY", "DELEGATOR_APPOINTMENT_UID_REQUIRED", "The delegator's current appointment has no stable Appointment UID.", [delegation.sourceRef, principal.sourceRef]);
  if (!clean(principal.appointmentLetterDocumentUid)) {
    const graceOpensAt = Date.parse("2026-12-29T00:00:00+03:00");
    const graceClosesAt = Date.parse("2027-01-28T00:00:00+03:00");
    if (Number(now) < graceOpensAt || Number(now) >= graceClosesAt)
      return result("DENY", "APPOINTMENT_COMPLIANCE_GRACE_EXPIRED", "The delegator's appointment compliance grace period has closed; delegated functions are suspended until the system-UID-stamped appointment letter is linked.", [delegation.sourceRef, principal.sourceRef]);
    if (!scopeMatches(principal.scope, scope))
      return result("DENY", "DELEGATOR_APPOINTMENT_SCOPE_NOT_GRANTED", "The delegator's current appointment does not record this exact action scope.", [delegation.sourceRef, principal.sourceRef]);
    if (clean(principal.limits))
      return result("INDETERMINATE", "DELEGATOR_APPOINTMENT_LIMITS_REQUIRE_REVIEW", "The delegator's appointment limits cannot be safely evaluated.", [delegation.sourceRef, principal.sourceRef]);
    return result("ALLOW", "APPOINTMENT_COMPLIANCE_GRACE_PERIOD", "The current delegation and delegator appointment remain valid during the one-time compliance window; the stamped appointment letter must be linked before the deadline.", [delegation.sourceRef, principal.sourceRef], "DELEGATE");
  }
  if (!scopeMatches(principal.scope, scope))
    return result("DENY", "DELEGATOR_APPOINTMENT_SCOPE_NOT_GRANTED", "The delegator's current appointment does not record this exact action scope.", [delegation.sourceRef, principal.sourceRef]);
  if (clean(principal.limits))
    return result("INDETERMINATE", "DELEGATOR_APPOINTMENT_LIMITS_REQUIRE_REVIEW", "The delegator's appointment limits cannot be safely evaluated.", [delegation.sourceRef, principal.sourceRef]);
  return result("ALLOW", null, "Current PCU delegation, delegator appointment, exact Position UID and action scope are verified.", [delegation.sourceRef, principal.sourceRef], "DELEGATE");
}
