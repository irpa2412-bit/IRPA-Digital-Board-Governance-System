const clean = value => String(value ?? "").trim();
const norm = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const rank = value => Number.isSafeInteger(Number(value?.seniorityRank)) && Number(value.seniorityRank) > 0
  ? Number(value.seniorityRank) : 9999;
const date = value => {
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const fail = (status, code, message) => {
  throw Object.assign(new Error(message), { status, code });
};
const boardSecretary = candidate => norm(candidate?.appointmentTitle || candidate?.authorityRole) === "boardsecretary";

export function requiresExecutiveDirectorAuthorisation(tier) {
  const value = Number(tier);
  if (![1,2,3].includes(value)) fail(400, "INVALID_REQUEST_TIER", "Request tier must be 1, 2 or 3.");
  return value === 1 || value === 2;
}

export function resolveSecondMostSeniorDirector(candidates, requesterUid) {
  const requester = clean(requesterUid);
  const eligible = (Array.isArray(candidates) ? candidates : [])
    .filter(candidate => {
      const uid = clean(candidate?.uid);
      const title = norm(candidate?.appointmentTitle || candidate?.authorityRole);
      const dio = ["directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(title);
      return uid && uid !== requester &&
        (dio || candidate?.delegated === true) &&
        !boardSecretary(candidate) &&
        candidate?.active !== false &&
        candidate?.current !== false &&
        candidate?.approvalEligible !== false &&
        candidate?.documentApprovalAvailable !== false;
    })
    .sort((left,right) => rank(left)-rank(right));
  // The DIO is the ED's Board-reporting peer. An active, scoped ED delegate
  // is a fallback only when the DIO is not present in the resolver result.
  return eligible.find(candidate => ["directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(norm(candidate?.appointmentTitle || candidate?.authorityRole)))
    || eligible.find(candidate => candidate?.delegated === true)
    || null;
}

export function validateSelectedAuthoriser({selectedUid, requesterUid, eligibleCandidates}) {
  const selected = clean(selectedUid), requester = clean(requesterUid);
  if (!selected) fail(422, "AUTHORISER_REQUIRED", "Select an eligible authorising officer.");
  if (selected === requester) fail(403, "SELF_SELECTION_BLOCKED", "A requester cannot select themself as authoriser.");
  const candidate = (Array.isArray(eligibleCandidates) ? eligibleCandidates : [])
    .find(item => clean(item?.uid) === selected);
  if (!candidate || candidate.active === false || candidate.current === false ||
      candidate.approvalEligible === false || candidate.documentApprovalAvailable === false ||
      boardSecretary(candidate)) {
    fail(409, "AUTHORISER_UNAVAILABLE", "The selected authorising officer is no longer eligible.");
  }
  return Object.freeze({
    uid:selected,
    appointmentTitle:clean(candidate.appointmentTitle || candidate.authorityRole),
    seniorityRank:rank(candidate),
    resolverRuleVersion:clean(candidate.ruleVersion) || "IRPA-EMPLOYEE-APPROVER-V1",
    delegationId:clean(candidate.delegationId) || null
  });
}

export async function revalidateSelectedAuthoriser({portal="DOCUMENTS",docType="REQUEST",requesterUid,selectedUid,deps,env,context,now=new Date()}) {
  if (typeof deps?.assertApproverEligible !== "function") {
    fail(503, "APPROVER_RESOLVER_UNAVAILABLE", "The Employee Register approver resolver is unavailable.");
  }
  const result = await deps.assertApproverEligible({
    portal, docType, requesterId:requesterUid, approverId:selectedUid, deps:deps.resolverDeps, env, context, now
  });
  if (!result || clean(result.uid) !== clean(selectedUid)) {
    fail(409, "AUTHORISER_CHANGED", "The selected officer is no longer eligible; resolve the succession route again.");
  }
  return result;
}

export function buildRequestTrackingRecord({id,requesterUid,tier,submittedAt=new Date(),selectedAuthoriser=null,emergency=false,requesterChosenAuthority=null,finalDestination=null}) {
  const value = Number(tier);
  const submitted = date(submittedAt);
  if (!clean(id) || !clean(requesterUid) || !submitted) fail(400, "REQUEST_TRACKING_FIELDS_REQUIRED", "Request ID, requester and submitted date are required.");
  const requiresEd = requiresExecutiveDirectorAuthorisation(value);
  if (requiresEd && !selectedAuthoriser?.uid && !emergency) {
    fail(422, "AUTHORISER_REQUIRED", "Tier 1 and Tier 2 requests require an ED-office authoriser.");
  }
  return Object.freeze({
    id:clean(id),
    requesterUid:clean(requesterUid),
    tier:value,
    submittedAt:submitted.toISOString(),
    status:requiresEd ? "PENDING_AUTHORISATION" : "READY_FOR_DESTINATION",
    approvalRequired:requiresEd,
    authorisingOffice:requiresEd ? "Office of the Executive Director" : null,
    selectedAuthoriser:selectedAuthoriser?.uid || null,
    selectedAuthoriserAppointment:selectedAuthoriser?.appointmentTitle || null,
    resolverRuleVersion:selectedAuthoriser?.resolverRuleVersion || null,
    delegationId:selectedAuthoriser?.delegationId || null,
    emergency:emergency === true,
    requesterChosenAuthority:requesterChosenAuthority || null,
    withdrawAvailableAt:new Date(submitted.getTime()+14*24*60*60*1000).toISOString(),
    withdrawnAt:null,
    finalDestination:requiresEd ? null : finalDestination || null,
    createdAt:submitted.toISOString(),
    updatedAt:submitted.toISOString()
  });
}

export function canWithdrawRequest(record, now=new Date()) {
  const submitted = date(record?.submittedAt);
  const current = date(now);
  if (!submitted || !current) return false;
  if (["COMPLETED","WITHDRAWN","CANCELLED"].includes(clean(record?.status).toUpperCase())) return false;
  return current.getTime() >= submitted.getTime()+14*24*60*60*1000;
}

export function resolveRequesterChosenAppealAuthority({chosenUid,requesterUid,eligibleCandidates}) {
  const chosen = clean(chosenUid);
  if (!chosen) fail(422, "APPEAL_AUTHORITY_REQUIRED", "The requester must select an appeal authority.");
  if (chosen === clean(requesterUid)) fail(403, "APPEAL_SELF_AUTHORITY_BLOCKED", "The requester cannot be the appeal authority.");
  const officer=(Array.isArray(eligibleCandidates)?eligibleCandidates:[]).find(candidate=>clean(candidate?.uid)===chosen);
  if(!officer || officer.active===false || officer.current===false || officer.approvalEligible===false || boardSecretary(officer)) {
    fail(409,"APPEAL_AUTHORITY_UNAVAILABLE","The chosen appeal authority is not an available legitimate officer.");
  }
  return {uid:chosen,appointmentTitle:clean(officer.appointmentTitle||officer.authorityRole),ruleVersion:clean(officer.ruleVersion)||"IRPA-EMPLOYEE-APPROVER-V1"};
}

export function nextSuccessionOfficer({orderedOfficers,currentUid,requesterUid}) {
  const officers=Array.isArray(orderedOfficers)?orderedOfficers:[];
  const currentIndex=officers.findIndex(officer=>clean(officer?.uid)===clean(currentUid));
  const candidates=currentIndex>=0?officers.slice(currentIndex+1):officers;
  return candidates.find(officer=>{
    const uid=clean(officer?.uid);
    return uid&&uid!==clean(requesterUid)&&officer?.active!==false&&officer?.current!==false&&
      officer?.approvalEligible!==false&&!boardSecretary(officer);
  })||null;
}

export function resolveFinalRequestDestination({record,allAuthorisationsComplete,destination}) {
  if (!record || !clean(destination)) fail(422, "FINAL_DESTINATION_REQUIRED", "A final destination is required.");
  if (record.approvalRequired === true && allAuthorisationsComplete !== true) {
    fail(409, "AUTHORISATION_INCOMPLETE", "The request cannot reach its destination until all required authorisations are complete.");
  }
  return Object.freeze({...record,status:"READY_FOR_DESTINATION",finalDestination:clean(destination),updatedAt:new Date().toISOString()});
}

/**
 * Uses the shared Employee Register resolver supplied by the Gateway adapter.
 * The resolver is always re-run at decision time; this module never trusts a
 * client-supplied authority, appointment, seniority or delegation.
 */
export function createRequestAuthorisationPolicy({resolveApprovers,assertApproverEligible,now=()=>new Date()}={}) {
  if(typeof resolveApprovers!=="function"||typeof assertApproverEligible!=="function") {
    fail(503,"EMPLOYEE_REGISTER_RESOLVER_REQUIRED","The shared Employee Register approver resolver is required.");
  }
  return Object.freeze({
    resolveCandidates:({requesterUid,docType="REQUEST",portal="DOCUMENTS",deps,env,context}) =>
      resolveApprovers({requesterId:requesterUid,docType,portal,deps,env,context,now:now()}),
    validateSelectedAuthoriser:({selectedUid,requesterUid,candidates}) =>
      validateSelectedAuthoriser({selectedUid,requesterUid,eligibleCandidates:candidates}),
    revalidateAtDecision:({requesterUid,selectedUid,docType="REQUEST",portal="DOCUMENTS",deps,env,context}) =>
      revalidateSelectedAuthoriser({requesterUid,selectedUid,docType,portal,deps,env,context,now:now()}),
    secondMostSeniorDirector:(candidates,requesterUid) => resolveSecondMostSeniorDirector(candidates,requesterUid)
  });
}
