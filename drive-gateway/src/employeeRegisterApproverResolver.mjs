/**
 * Shared server-side approver resolution.
 * Employee Register is the sole identity/appointment source. Delegations are
 * explicit, dated, scoped config entries; empty by default (fail closed).
 */
export const APPROVER_RULE_VERSION = "IRPA-EMPLOYEE-APPROVER-V1";
export const APPROVER_DOC_TYPE_ROLE_SCOPE = Object.freeze({
  PURCHASE_ORDER: Object.freeze(["executivedirector","procurementofficer","financeofficer","directorinternaloversight","directorofinternaloversight","internaloversightdirector"])
});
export const INSTITUTIONAL_HIGHER_OFFICIAL_APPOINTMENTS = Object.freeze([
  // Add only formally approved higher-official appointment titles, with dated scope.
]);
export const INSTITUTIONAL_APPROVER_DELEGATIONS = Object.freeze([
  // Add approved appointment/delegation records here; never infer authority
  // from a Board Secretary role or from a member/administrative profile.
]);
const norm = value => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const boardSecretary = value => norm(value) === "boardsecretary";
const director = value => {
  const role = norm(value);
  return role === "executivedirector" || role.includes("director");
};
const active = row => {
  const statuses = [row?.status,row?.employmentStatus,row?.registrationStatus].filter(value => value !== null && value !== undefined && String(value).trim() !== "").map(value => String(value).trim().toLowerCase());
  return statuses.some(value => ["active","activated","registered"].includes(value)) && !statuses.some(value => ["inactive","suspended","former","terminated","archived"].includes(value));
};
const date = value => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const endDate = value => {
  const raw = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return new Date(raw + "T23:59:59.999Z");
  return date(value);
};
function appointmentOf(row) {
  const appointment = row?.currentAppointment && typeof row.currentAppointment === "object"
    ? row.currentAppointment : row;
  const title = row?.role || row?.position || appointment.title || appointment.position || appointment.designation ||
    appointment.institutionalDesignation || "";
  const start = date(appointment.effectiveFrom || appointment.startDate || row?.appointmentStartDate || row?.startDate);
  const end = endDate(appointment.effectiveTo || appointment.endDate || row?.appointmentEndDate || row?.endDate);
  const now = new Date();
  const current = appointment.current === false || row?.appointmentCurrent === false ? false :
    !!start && start <= now && (!end || end >= now);
  return { title: String(title), current, start, end };
}
function delegationFor(row, portal, docType, now, delegations = INSTITUTIONAL_APPROVER_DELEGATIONS) {
  return delegations.find(item =>
    item.employeeUid === (row.uid || row.id) &&
    ["APPROVED","ACTIVE"].includes(item.status) &&
    (!item.portal || item.portal === portal || item.portal === "BOTH" || (portal === "PROCUREMENT" && item.portal === "DOCUMENTS")) &&
    (!Array.isArray(item.docTypes) || item.docTypes.includes(docType) || item.docTypes.includes("*")) &&
    date(item.effectiveFrom) && date(item.effectiveFrom) <= now &&
    (!item.effectiveTo || (endDate(item.effectiveTo) && endDate(item.effectiveTo) >= now))
  ) || null;
}
function separationConflict(row, portal, docType, requesterId, context) {
  const uid = String(row.uid || row.id || "");
  if (uid === String(requesterId || "")) return "SELF_APPROVAL";
  if (portal === "FINANCE" && context?.procurementInitiatorUid === uid)
    return "PROCUREMENT_INITIATOR_CANNOT_APPROVE_PAYMENT";
  if (portal === "PROCUREMENT" && docType === "PURCHASE_ORDER" &&
      context?.poStageApproverUids?.includes(uid)) return "SAME_PERSON_CANNOT_APPROVE_PO_TWICE";
  if (portal === "FINANCE" && context?.poStageApproverUids?.includes(uid))
    return "PO_APPROVER_CANNOT_APPROVE_PAYMENT";
  return null;
}
export async function resolveApprovers({ portal, docType, requesterId, deps, env = {}, context = {}, now = new Date(), delegations = null }) {
  if (!["DOCUMENTS","FINANCE","PROCUREMENT"].includes(String(portal).toUpperCase()))
    throw Object.assign(new Error("Unsupported approval portal."), {code:"INVALID_APPROVER_PORTAL",status:400});
  if (typeof deps?.getFirestoreDocumentsByField !== "function" ||
      typeof deps?.getFirestoreAdminAccessToken !== "function" ||
      typeof deps?.firestoreDocumentToPlain !== "function")
    throw Object.assign(new Error("Employee Register is unavailable for approver resolution."), {code:"EMPLOYEE_REGISTER_UNAVAILABLE",status:503});
  const token = await deps.getFirestoreAdminAccessToken(env);
  const [activeRows, employmentRows, registrationRows] = await Promise.all([
    deps.getFirestoreDocumentsByField(env,"employees","status","Active",token,500),
    deps.getFirestoreDocumentsByField(env,"employees","employmentStatus","Active",token,500),
    deps.getFirestoreDocumentsByField(env,"employees","registrationStatus","Activated",token,500)
  ]);
  if (!Array.isArray(delegations)) {
    const configured = await deps.getFirestoreDocumentsByField(env,"approverDelegations","status","ACTIVE",token,500).catch(() => []);
    delegations = [...configured.map(deps.firestoreDocumentToPlain).filter(Boolean), ...INSTITUTIONAL_APPROVER_DELEGATIONS];
  }
  const rows = [...new Map([...activeRows,...employmentRows,...registrationRows]
    .map(deps.firestoreDocumentToPlain)
    .filter(row => row && row.uid && row.fixture !== true &&
      String(row.recordOrigin || "PRODUCTION").toUpperCase() !== "TRIAL" &&
      row.trialData !== true && row.isTrial !== true)
    .map(row => [String(row.uid),row])).values()];
  const currentExecutiveDirectorUids = rows.filter(row => active(row) && appointmentOf(row).current && norm(appointmentOf(row).title) === "executivedirector").map(row => String(row.uid));
  delegations = delegations.filter(item => !item.edUid || currentExecutiveDirectorUids.includes(String(item.edUid)));
  const resolved = [];
  for (const row of rows) {
    if (!active(row) || row.documentApprovalAvailable === false || row.approvalEligible === false) continue;
    const appointment = appointmentOf(row);
    if (!appointment.current) continue;
    // A Board Secretary appointment is never an approval basis. If the same
    // person also holds ED, the ED appointment alone is considered.
    const appointmentTitle = appointment.title;
    const higherOfficial = INSTITUTIONAL_HIGHER_OFFICIAL_APPOINTMENTS.find(item =>
      norm(item.appointmentTitle) === norm(appointmentTitle) && item.status === "APPROVED" &&
      date(item.effectiveFrom) && date(item.effectiveFrom) <= now &&
      (!item.effectiveTo || (endDate(item.effectiveTo) && endDate(item.effectiveTo) >= now)) &&
      (!item.docTypes || item.docTypes.includes(docType) || item.docTypes.includes("*"))
    );
    const operationalTitle = !boardSecretary(appointmentTitle) && director(appointmentTitle) ? appointmentTitle : null;
    const roleScope = APPROVER_DOC_TYPE_ROLE_SCOPE[String(docType || "").toUpperCase()];
    const baseAppointmentTitle = operationalTitle || (higherOfficial ? appointmentTitle : null);
    const scopedOperationalTitle = baseAppointmentTitle && (!roleScope || roleScope.includes(norm(baseAppointmentTitle))) ? baseAppointmentTitle : null;
    const delegation = delegationFor(row,String(portal).toUpperCase(),docType,now,delegations);
    const isExecutiveDirector = norm(appointmentTitle) === "executivedirector";
    // Directors/higher officials are eligible candidates, but an active ED-issued
    // delegation is required before they can authorise. The ED appointment itself
    // remains independently eligible (subject to document-specific scope).
    if (!baseAppointmentTitle || (!isExecutiveDirector && !delegation)) continue;
    const conflict = separationConflict(row,String(portal).toUpperCase(),docType,requesterId,context);
    // Keep an otherwise eligible requester visible in the picker, but mark the
    // option unselectable. Other separation-of-duties conflicts remain hidden.
    if (conflict && conflict !== "SELF_APPROVAL") continue;
    const authority = scopedOperationalTitle || (delegation ? baseAppointmentTitle : null);
    if (!authority || boardSecretary(authority)) continue;
    if (docType === "PURCHASE_ORDER" && delegation && delegation.allowPurchaseOrder === false) continue;
    resolved.push({
      uid:String(row.uid), displayName:String(row.fullName || row.name || row.displayName || row.email || row.uid),
      authorityRole:String(authority), appointmentTitle:appointment.title,
      email:String(row.emailAddress || row.email || ""),
      delegated:!!delegation, delegationId:delegation?.id || null,
      selectable:!conflict,
      selectionDisabledReason:conflict==="SELF_APPROVAL"?"REQUESTER_CANNOT_APPROVE_OWN_REQUEST":null,
      seniorityRank:Number.isSafeInteger(Number(row.seniorityRank || row.hierarchyRank || row.rank)) && Number(row.seniorityRank || row.hierarchyRank || row.rank) > 0 ? Number(row.seniorityRank || row.hierarchyRank || row.rank) : 9999,
      ruleVersion:APPROVER_RULE_VERSION, employeeRegisterId:String(row.id || row.uid)
    });
  }
  return resolved.sort((a,b)=>a.seniorityRank-b.seniorityRank || a.displayName.localeCompare(b.displayName));
}
export async function assertApproverEligible({ portal, docType, requesterId, approverId, deps, env, context, now }) {
  const candidates = await resolveApprovers({portal,docType,requesterId,deps,env,context,now});
  const match = candidates.find(candidate => candidate.uid === String(approverId || ""));
  if (!match || match.selectable === false) throw Object.assign(new Error("Selected approver is not currently eligible in the Employee Register for this portal and document type, or a separation-of-duties conflict applies."), {code:"APPROVER_NOT_ELIGIBLE",status:403});
  return match;
}
