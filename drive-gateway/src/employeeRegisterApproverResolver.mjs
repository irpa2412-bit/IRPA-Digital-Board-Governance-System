/**
 * Shared server-side approver resolution.
 * Employee Register is the sole identity/appointment source. Delegations are
 * explicit, dated, scoped config entries; empty by default (fail closed).
 */
export const APPROVER_RULE_VERSION = "IRPA-EMPLOYEE-APPROVER-V1";
export const APPROVER_DOC_TYPE_ROLE_SCOPE = Object.freeze({
  PURCHASE_ORDER: Object.freeze(["procurementofficer","financeofficer","directorinternaloversight","directorofinternaloversight","internaloversightdirector"])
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
const hasExplicitIdentityLink=row=>[row?.authUid,row?.userUid,row?.firebaseUid,row?.administratorUid,row?.adminUid,row?.linkedAdministratorUid].some(value=>String(value||"").trim());
const validEdPosition=row=>row?.positionId==="executive-director"&&row?.positionIdentityKey==="PCU_POSITION_UID"&&row?.uidLifecycle==="PERMANENT"&&row?.identityPurpose==="ORGANISATION_SYSTEM_OWNER"&&row?.ownerIdentityDesignation==="EXECUTIVE_DIRECTOR"&&Boolean(String(row?.positionUid||"").trim());
async function readPermanentEdPosition(deps,env,token){
 if(typeof deps.getFirestoreDocument!=="function")return null;
 const raw=await deps.getFirestoreDocument(env,"pcuTenants/irpa/jobDescriptions/jd-executive-director",token);
 const position=raw?deps.firestoreDocumentToPlain(raw):null;
 return validEdPosition(position)?position:null;
}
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
function appointmentOf(row, now = new Date()) {
  const appointment = row?.currentAppointment && typeof row.currentAppointment === "object"
    ? row.currentAppointment : row;
  const title = appointment.title || appointment.position || appointment.designation || appointment.institutionalDesignation || row?.role || row?.position || "";
  const start = date(appointment.effectiveFrom || appointment.startDate || row?.appointmentStartDate || row?.startDate);
  const end = endDate(appointment.effectiveTo || appointment.endDate || row?.appointmentEndDate || row?.endDate);
  const current = appointment.current === false || row?.appointmentCurrent === false ? false :
    !!start && start <= now && (!end || end >= now);
  return { title: String(title), current, start, end, positionUid:String(appointment.positionUid||row?.positionUid||"").trim() };
}
function isPermanentEdOfficeHolder(row,position,now=new Date()){
 const appointment=appointmentOf(row,now);
 return Boolean(position&&active(row)&&appointment.current&&norm(appointment.title)==="executivedirector"&&appointment.positionUid===String(position.positionUid||"").trim());
}
function delegationFor(row, portal, docType, now, delegations = INSTITUTIONAL_APPROVER_DELEGATIONS) {
  return delegations.find(item =>
    item.employeeUid === (row.uid || row.id) &&
    String(item.grantType || "APPROVER").toUpperCase() === "APPROVER" &&
    ["APPROVED","ACTIVE"].includes(String(item.status || "").toUpperCase()) &&
    item.revoked !== true && !item.revokedAt && !item.endedAt && !item.revokedByUid &&
    (!item.portal || String(item.portal).toUpperCase() === portal || String(item.portal).toUpperCase() === "BOTH" || (portal === "PROCUREMENT" && String(item.portal).toUpperCase() === "DOCUMENTS")) &&
    (!Array.isArray(item.docTypes) || item.docTypes.includes(docType) || item.docTypes.includes("*")) &&
    (!item.appointmentTitle || norm(item.appointmentTitle) === norm(appointmentOf(row).title)) &&
    date(item.effectiveFrom) && date(item.effectiveFrom) <= now &&
    (!item.effectiveTo || (endDate(item.effectiveTo) && endDate(item.effectiveTo) >= now))
  ) || null;
}
function separationConflict(row, portal, docType, requesterId, context) {
  const identityUids=[row.uid,row.id,row.authUid,row.userUid,row.firebaseUid,row.administratorUid,row.adminUid,row.linkedAdministratorUid].map(value=>String(value||"")).filter(Boolean);
  if (identityUids.includes(String(requesterId||"")) || identityUids.includes(String(context?.initiatorUid||""))) return "SELF_APPROVAL";
  const uid = String(row.uid || row.id || "");
  if (portal === "FINANCE" && context?.procurementInitiatorUid === uid)
    return "PROCUREMENT_INITIATOR_CANNOT_APPROVE_PAYMENT";
  if (portal === "PROCUREMENT" && docType === "PURCHASE_ORDER" &&
      context?.poStageApproverUids?.includes(uid)) return "SAME_PERSON_CANNOT_APPROVE_PO_TWICE";
  if (portal === "PROCUREMENT" && docType === "PURCHASE_ORDER" && context?.financeApproverUids?.includes(uid))
    return "FINANCE_APPROVER_CANNOT_APPROVE_SAME_PO";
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
  const [activeRows, employmentRows, registrationRows, edPosition] = await Promise.all([
    deps.getFirestoreDocumentsByField(env,"employees","status","Active",token,500),
    deps.getFirestoreDocumentsByField(env,"employees","employmentStatus","Active",token,500),
    deps.getFirestoreDocumentsByField(env,"employees","registrationStatus","Activated",token,500),
    readPermanentEdPosition(deps,env,token)
  ]);
  if (!Array.isArray(delegations)) {
    const [activeDelegations,approvedDelegations] = await Promise.all([
      deps.getFirestoreDocumentsByField(env,"approverDelegations","status","ACTIVE",token,500).catch(() => []),
      deps.getFirestoreDocumentsByField(env,"approverDelegations","status","APPROVED",token,500).catch(() => [])
    ]);
    delegations = [...activeDelegations,...approvedDelegations].map(deps.firestoreDocumentToPlain).filter(Boolean).concat(INSTITUTIONAL_APPROVER_DELEGATIONS);
  }
  const rows = [...new Map([...activeRows,...employmentRows,...registrationRows]
    .map(deps.firestoreDocumentToPlain)
    .filter(row => row && row.uid && row.fixture !== true &&
      String(row.recordOrigin || "PRODUCTION").toUpperCase() !== "TRIAL" &&
      row.trialData !== true && row.isTrial !== true)
    .map(row => [String(row.uid),row])).values()];
  const currentExecutiveDirectorUids = rows.filter(row => isPermanentEdOfficeHolder(row,edPosition,now)&&hasExplicitIdentityLink(row)).map(row => String(row.uid));
  delegations = delegations.filter(item => item.edUid && currentExecutiveDirectorUids.includes(String(item.edUid)));
  const isInternalOversightDirector = row => ["directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(norm(appointmentOf(row).title));
  const requesterIsExecutiveDirector = rows.some(row => ([row.uid,row.authUid,row.userUid,row.firebaseUid,row.administratorUid,row.adminUid,row.linkedAdministratorUid].some(value=>String(value||"")===String(requesterId||""))) && isPermanentEdOfficeHolder(row,edPosition,now));
  const activeInternalOversightDirectorExists = rows.some(row => active(row) && appointmentOf(row).current && isInternalOversightDirector(row));
  const resolved = [];
  for (const row of rows) {
    const appointment = appointmentOf(row);
    const isExecutiveDirector = isPermanentEdOfficeHolder(row,edPosition,now);
    // ED management authority is inherent in the current ED appointment. Other
    // employees retain every existing eligibility flag and restriction.
    if (!active(row) || (!isExecutiveDirector && (row.documentApprovalAvailable === false || row.approvalEligible === false))) continue;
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
    // Executive Director is never treated as an ordinary director fallback: without the canonical permanent PCU position and current linked appointment, ED authority must fail closed.
    const operationalTitle = !boardSecretary(appointmentTitle) && norm(appointmentTitle)!=="executivedirector" && director(appointmentTitle) ? appointmentTitle : null;
    const roleScope = APPROVER_DOC_TYPE_ROLE_SCOPE[String(docType || "").toUpperCase()];
    const baseAppointmentTitle = operationalTitle || (higherOfficial ? appointmentTitle : null);
    const scopedOperationalTitle = isExecutiveDirector
      ? appointmentTitle
      : baseAppointmentTitle && (!roleScope || roleScope.includes(norm(baseAppointmentTitle))) ? baseAppointmentTitle : null;
    const delegation = delegationFor(row,String(portal).toUpperCase(),docType,now,delegations);
    // ED authority is additive and remains independently eligible across every
    // management document type. Delegations never replace or narrow ED authority.
    const financePortal = String(portal).toUpperCase() === "FINANCE";
    if (financePortal && requesterIsExecutiveDirector) {
      // ED-originated claims and requests are independently authorized by the
      // Board-reporting Director of Internal Oversight. An ED delegate is a
      // fallback only when no active, current DIO appointment exists.
      if (activeInternalOversightDirectorExists) {
        if (!isInternalOversightDirector(row)) continue;
      } else if (!delegation) continue;
    } else if (financePortal && !isExecutiveDirector && !delegation) continue;
    if (!financePortal && !isExecutiveDirector && !scopedOperationalTitle && !delegation) continue;
    const conflict = separationConflict(row,String(portal).toUpperCase(),docType,requesterId,context);
    // Self-approval remains prohibited for the ED. Other stage/role conflicts do
    // not remove the accounting officer's precedence over management decisions.
    if (conflict && !(isExecutiveDirector && conflict !== "SELF_APPROVAL")) continue;
    const authority = isExecutiveDirector ? appointmentTitle
      : financePortal && requesterIsExecutiveDirector && isInternalOversightDirector(row) ? appointmentTitle
      : financePortal ? (delegation ? "ED Delegate" : null)
      : (scopedOperationalTitle || (delegation ? "ED Delegate" : null));
    if (!authority || boardSecretary(authority)) continue;
    if (docType === "PURCHASE_ORDER" && delegation && delegation.allowPurchaseOrder === false) continue;
    resolved.push({
      uid:String(row.uid), displayName:String(row.fullName || row.name || row.displayName || row.email || row.uid),
      authorityRole:String(authority), appointmentTitle:appointment.title,
      email:String(row.emailAddress || row.email || ""),
      delegated:!!delegation, delegationId:delegation?.id || null, edUid:delegation?.edUid || null, delegationScope:delegation ? {portal:delegation.portal||"BOTH",docTypes:delegation.docTypes||["*"],effectiveFrom:delegation.effectiveFrom,effectiveTo:delegation.effectiveTo||null} : null,
      seniorityRank:Number.isSafeInteger(Number(row.seniorityRank || row.hierarchyRank || row.rank)) && Number(row.seniorityRank || row.hierarchyRank || row.rank) > 0 ? Number(row.seniorityRank || row.hierarchyRank || row.rank) : 9999,
      ruleVersion:APPROVER_RULE_VERSION, employeeRegisterId:String(row.id || row.uid)
    });
  }
  return resolved.sort((a,b)=>a.seniorityRank-b.seniorityRank || a.displayName.localeCompare(b.displayName));
}
export async function assertApproverEligible({ portal, docType, requesterId, approverId, deps, env, context, now }) {
  const candidates = await resolveApprovers({portal,docType,requesterId,deps,env,context,now});
  const match = candidates.find(candidate => candidate.uid === String(approverId || ""));
  if (!match) throw Object.assign(new Error("Selected approver is not currently eligible in the Employee Register for this portal and document type, or a separation-of-duties conflict applies."), {code:"APPROVER_NOT_ELIGIBLE",status:403});
  return match;
}


/** Resolve initiation authority from the live Employee Register and ED grants. */
export const INITIATOR_RULE_VERSION = "IRPA-EMPLOYEE-INITIATOR-V1";
const currentAppointmentRows = (row, now = new Date()) => {
  const rows = Array.isArray(row?.appointments) ? row.appointments : [];
  const current = row?.currentAppointment && typeof row.currentAppointment === "object" ? [row.currentAppointment] : [];
  const base = current.length ? current : rows.length ? rows : [row];
  return base.filter(a => {
    const title = String(a?.title || a?.position || a?.designation || a?.institutionalDesignation || row?.role || row?.position || "");
    const start = date(a?.effectiveFrom || a?.startDate || row?.appointmentStartDate || row?.startDate);
    const end = endDate(a?.effectiveTo || a?.endDate || row?.appointmentEndDate || row?.endDate);
    return title && a?.current !== false && row?.appointmentCurrent !== false && !!start && start <= now && (!end || end >= now);
  });
};
const hasOnlyBoardSecretaryAppointment = (row, now = new Date()) => {
  const current = currentAppointmentRows(row, now);
  return current.length > 0 && current.every(a => boardSecretary(a.title || a.position || a.designation || a.institutionalDesignation || row?.role || row?.position));
};
const initiatorGrantFor = (row, portal, docType, now, delegations) => delegations.find(item =>
  item.employeeUid === String(row.uid || row.id || "") &&
  String(item.grantType || "").toUpperCase() === "INITIATOR" &&
  ["ACTIVE","APPROVED"].includes(String(item.status || "").toUpperCase()) &&
  (!item.portal || item.portal === portal || item.portal === "BOTH" || (portal === "DOCUMENTS" && item.portal === "DOCUMENTS")) &&
  Array.isArray(item.docTypes) && (item.docTypes.includes(docType) || item.docTypes.includes("*")) &&
  date(item.effectiveFrom) && date(item.effectiveFrom) <= now &&
  (!item.effectiveTo || (endDate(item.effectiveTo) && endDate(item.effectiveTo) >= now))
) || null;

export async function canInitiate({ portal, docType, employeeId, deps, env = {}, now = new Date(), delegations = null }) {
  const scope = String(portal || "").toUpperCase();
  const type = String(docType || "").toUpperCase();
  const uid = String(employeeId || "").trim();
  if (!["DOCUMENTS","FINANCE","PROCUREMENT"].includes(scope) || !type || !uid)
    throw Object.assign(new Error("A valid portal, document type and employee ID are required."), {code:"INVALID_INITIATOR_SCOPE",status:400});
  if (typeof deps?.getFirestoreDocumentsByField !== "function" ||
      typeof deps?.getFirestoreAdminAccessToken !== "function" ||
      typeof deps?.firestoreDocumentToPlain !== "function")
    throw Object.assign(new Error("Employee Register is unavailable for initiation-authority resolution."), {code:"EMPLOYEE_REGISTER_UNAVAILABLE",status:503});
  const token = await deps.getFirestoreAdminAccessToken(env);
  const [a,b,c,edPosition] = await Promise.all([
    deps.getFirestoreDocumentsByField(env,"employees","status","Active",token,500),
    deps.getFirestoreDocumentsByField(env,"employees","employmentStatus","Active",token,500),
    deps.getFirestoreDocumentsByField(env,"employees","registrationStatus","Activated",token,500),
    readPermanentEdPosition(deps,env,token)
  ]);
  const rows = [...new Map([...a,...b,...c].map(deps.firestoreDocumentToPlain)
    .filter(row => row?.uid && row.fixture !== true &&
      String(row.recordOrigin || "PRODUCTION").toUpperCase() !== "TRIAL" &&
      row.trialData !== true && row.isTrial !== true)
    .map(row => [String(row.uid),row])).values()];
  const employee = rows.find(row => [row.uid,row.authUid,row.userUid,row.firebaseUid,row.administratorUid,row.adminUid,row.linkedAdministratorUid].some(value=>String(value||"")===uid));
  const employeeRegisterUid=String(employee?.uid||uid);
  // Initiation is distinct from approval. Owner-granted INITIATOR authority
  // must not be suppressed by approval-only eligibility flags.
  if (!employee || !active(employee) || hasOnlyBoardSecretaryAppointment(employee, now))
    return {allowed:false,employeeUid:employeeRegisterUid,grantId:null,ruleVersion:INITIATOR_RULE_VERSION,reason:"INITIATOR_NOT_ELIGIBLE"};
  const appointments = currentAppointmentRows(employee, now);
  if (!appointments.length) return {allowed:false,employeeUid:employeeRegisterUid,grantId:null,ruleVersion:INITIATOR_RULE_VERSION,reason:"CURRENT_APPOINTMENT_REQUIRED"};
  // The Executive Director may initiate on the strength of the current ED appointment.
  const hasEdAppointment = isPermanentEdOfficeHolder(employee,edPosition,now);
  if (hasEdAppointment) return {allowed:true,employeeUid:employeeRegisterUid,grantId:null,appointmentTitle:"Executive Director",ruleVersion:INITIATOR_RULE_VERSION};
  if (!Array.isArray(delegations)) {
    const stored = await deps.getFirestoreDocumentsByField(env,"approverDelegations","status","ACTIVE",token,500).catch(() => []);
    delegations = stored.map(deps.firestoreDocumentToPlain).filter(Boolean);
  }
  const grant = initiatorGrantFor({...employee,uid:employeeRegisterUid},scope,type,now,delegations);
  if (!grant) return {allowed:false,employeeUid:employeeRegisterUid,grantId:null,ruleVersion:INITIATOR_RULE_VERSION,reason:"ACTIVE_INITIATOR_GRANT_REQUIRED"};
  return {allowed:true,employeeUid:employeeRegisterUid,grantId:grant.id || null,appointmentTitle:appointments[0].title || appointments[0].position || "",ruleVersion:INITIATOR_RULE_VERSION};
}

export async function assertInitiatorEligible(args) {
  const result = await canInitiate(args);
  if (!result.allowed) throw Object.assign(new Error("The employee is not currently authorised to initiate this document type. Check their active Employee Register appointment and ED-issued Initiator grant."), {code:result.reason || "INITIATOR_NOT_ELIGIBLE",status:403});
  return result;
}
