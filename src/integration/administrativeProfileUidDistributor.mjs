import { createInstitutionalUidLink, createVerifiedUidPrincipal } from "./uidIdentityContract.mjs";

const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code) => {
  throw Object.assign(new Error(message), { code });
};

/**
 * Administrative Profiles' UID distribution stage.
 *
 * PCU context remains immutable. This layer associates PCU person-targeted
 * references with institutional personnel records only through exact,
 * verified Firebase UID matches. It does not infer appointments, permissions
 * or effective authority from those identity links.
 */
export function distributePcuUidContextToAdministrativeProfiles({
  principal,
  translatedPcuContext,
  personnelRecords = [],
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

  const requestedSubjectUid = clean(subjectUid);
  const assignments = translatedPcuContext.dutyContext?.assignments || [];
  const delegations = translatedPcuContext.delegationContext || [];
  const targetedUids = new Set([
    ...assignments.map(item => clean(item.assignmentTargetUid)),
    ...delegations.flatMap(item => [clean(item.delegatorUid), clean(item.delegateUid)]),
    requestedSubjectUid
  ].filter(Boolean));
  const recordsByUid = new Map();
  for (const record of personnelRecords) {
    const uid = clean(record?.uid || record?.firebaseAuthUid || record?.authUid);
    if (!uid || !targetedUids.has(uid)) continue;
    const recordTenant = clean(record?.tenantId || record?.institutionalTenantId);
    if (recordTenant && recordTenant !== tenant) continue;
    const recordRef = clean(record?.recordRef);
    const personRef = clean(record?.personRef);
    const recordType = clean(record?.recordType);
    if (!recordRef || !personRef || !recordType) {
      fail("UID-matched personnel records require explicit recordRef, personRef and recordType provenance.", "INCOMPLETE_PERSONNEL_PROVENANCE");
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
    unresolvedAssignmentUids: Object.freeze([...new Set(unresolvedAssignmentUids)]),
    unresolvedDelegationUids: Object.freeze([...new Set(unresolvedDelegationUids)]),
    permissionsActivated: false,
    grantedClaims: Object.freeze([])
  });
}
