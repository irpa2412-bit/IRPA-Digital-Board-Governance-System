/**
 * Semantic translation from PCU's organisational/governance vocabulary into
 * Administrative Profiles' personnel-context vocabulary.
 *
 * This is a loss-minimising projection, not a new source of institutional
 * meaning. PCU remains authoritative for its nodes, reporting edges, duties,
 * assignments and mandates. Administrative Profiles may explain and associate
 * those records with verified personnel, appointments and delegations, but
 * must not convert an organisation node or duty into a permission or approval.
 */
const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, code) => {
  throw Object.assign(new Error(message), { code });
};
const list = value => Array.isArray(value) ? value : [];

export const PCU_PROFILE_TERMINOLOGY = Object.freeze({
  tenantId: "institutionalScope",
  nodeTypes: "organisationNodeTypes",
  nodes: "organisationalPositionsAndUnits",
  positions: "institutionalPositions",
  positionUid: "institutionalPositionIdentity",
  positionIdentityKey: "PCU_POSITION_UID",
  reportingEdges: "reportingRelationships",
  duties: "institutionalDuties",
  dutyAssignments: "dutyAssignments",
  mandates: "mandateReferences",
  approvalWorkflows: "workflowStructureReferences",
  assigneeType: "assignmentTargetType",
  assigneeId: "assignmentTargetReference",
  ORG_NODE: "ORGANISATIONAL_POSITION_OR_UNIT",
  IDENTITY: "NAMED_PERSON_IDENTITY",
  ASSIGNED: "ASSIGNED",
  ACKNOWLEDGED: "ACKNOWLEDGED",
  REVOKED: "REVOKED"
});

function sourceRef(kind, id) {
  const safeKind = clean(kind);
  const safeId = clean(id);
  if (!safeKind || !safeId) fail("PCU translation requires stable source record references.", "MISSING_PCU_REFERENCE");
  return `PCU:${safeKind}:${safeId}`;
}

export function translatePcuContextForAdministrativeProfiles(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail("PCU context must be a structured object.", "INVALID_PCU_CONTEXT");
  const tenantId = clean(input.tenantId);
  if (!tenantId) fail("PCU context must identify its tenant scope.", "MISSING_TENANT_SCOPE");

  const nodeTypes = list(input.nodeTypes);
  const nodes = list(input.nodes);
  const positions = list(input.positions || input.jobDescriptions);
  const reportingEdges = list(input.reportingEdges);
  const duties = list(input.duties);
  const dutyAssignments = list(input.dutyAssignments);
  const mandates = list(input.mandates);
  const approvalWorkflows = list(input.approvalWorkflows);
  const delegations = list(input.delegations);

  const nodeTypeById = new Map(nodeTypes.map(item => [clean(item.id), item]));
  const nodeById = new Map(nodes.map(item => [clean(item.id), item]));
  const dutyById = new Map(duties.map(item => [clean(item.id), item]));
  // Position UID uniqueness applies to canonical PCU position records. An
  // organisational node may legitimately reference the same UID as its
  // canonical position; that is a foreign-key link, not a second position.
  const canonicalPositionUids = positions.map(position => clean(position.positionUid)).filter(Boolean);
  if (new Set(canonicalPositionUids).size !== canonicalPositionUids.length)
    fail("Canonical PCU position records must have unique Position UIDs within their tenant.", "DUPLICATE_POSITION_UID");

  // A Position UID may identify at most one organisational node in this
  // projection. Multiple node references would make position-scoped duty
  // distribution ambiguous even when the canonical position is unique.
  const nodePositionUids = nodes.map(node => clean(node.positionUid)).filter(Boolean);
  if (new Set(nodePositionUids).size !== nodePositionUids.length)
    fail("A PCU Position UID cannot map to multiple organisational nodes.", "AMBIGUOUS_POSITION_NODE_MAPPING");

  const translatedNodes = nodes.map(node => {
    if (node.tenantId !== tenantId) fail("Cross-tenant PCU node rejected during translation.", "TENANT_MISMATCH");
    const type = nodeTypeById.get(clean(node.typeId));
    return Object.freeze({
      sourceRef: sourceRef("ORG_NODE", node.id),
      sourcePortal: "PCU",
      sourceTenantId: tenantId,
      // A position identity is issued and maintained by PCU. Never derive it
      // from the node label, Firestore document ID or current office-holder.
      positionUid: clean(node.positionUid) || null,
      positionIdentityKey: clean(node.positionUid) ? "PCU_POSITION_UID" : null,
      displayName: clean(node.name),
      nodeType: type ? clean(type.label) || clean(type.id) : clean(node.typeId),
      parentNodeRefs: Object.freeze(list(node.parentIds).map(id => sourceRef("ORG_NODE", id))),
      active: node.active !== false && node.status !== "REMOVED",
      sourceVersion: node.version ?? null,
      semantics: "ORGANISATIONAL_CONTEXT_ONLY"
    });
  });

  const translatedPositions = positions.map(position => {
    if (position.tenantId !== tenantId)
      fail("Cross-tenant PCU position rejected during translation.", "TENANT_MISMATCH");
    return Object.freeze({
      sourceRef: sourceRef("POSITION", position.id),
      sourcePortal: "PCU",
      sourceTenantId: tenantId,
      positionUid: clean(position.positionUid) || null,
      positionIdentityKey: clean(position.positionUid) ? "PCU_POSITION_UID" : null,
      positionId: clean(position.positionId) || null,
      title: clean(position.title || position.name),
      department: clean(position.department),
      unit: clean(position.unit),
      reportingLine: clean(position.reportingLine),
      jobDescription: Object.freeze({
        purpose: clean(position.purpose),
        keyDuties: Object.freeze(list(position.keyDuties).map(clean).filter(Boolean)),
        dailyActions: Object.freeze(list(position.dailyActions).map(clean).filter(Boolean)),
        weeklyActions: Object.freeze(list(position.weeklyActions).map(clean).filter(Boolean)),
        monthlyActions: Object.freeze(list(position.monthlyActions).map(clean).filter(Boolean)),
        quarterlyActions: Object.freeze(list(position.quarterlyActions).map(clean).filter(Boolean)),
        annualActions: Object.freeze(list(position.annualActions).map(clean).filter(Boolean)),
        authorityBoundary: clean(position.authorityBoundary),
        status: clean(position.status),
        version: position.version ?? null,
        sourceRef: sourceRef("POSITION", position.id)
      }),
      mandateRef: clean(position.mandateId) ? sourceRef("MANDATE", position.mandateId) : null,
      authorityContextRef: sourceRef("POSITION", position.id),
      authorityContextRefs: Object.freeze([sourceRef("POSITION", position.id), ...(clean(position.mandateId) ? [sourceRef("MANDATE", position.mandateId)] : [])]),
      status: clean(position.status),
      active: clean(position.status).toUpperCase() === "ACTIVE",
      version: position.version ?? null,
      permissionsActivated: false,
      grantedClaims: Object.freeze([]),
      semantics: "PCU_POSITION_IDENTITY_AND_AUTHORITY_CONTEXT; OCCUPANT_REQUIRES_SEPARATE_ADMINISTRATIVE_PROFILES_APPOINTMENT"
    });
  });

  const translatedReporting = reportingEdges.map(edge => {
    if (edge.tenantId !== tenantId) fail("Cross-tenant PCU reporting edge rejected during translation.", "TENANT_MISMATCH");
    if (!nodeById.has(clean(edge.fromNodeId)) || !nodeById.has(clean(edge.toNodeId)))
      fail("PCU reporting edge references an unknown organisation node.", "UNKNOWN_REPORTING_NODE");
    return Object.freeze({
      sourceRef: sourceRef("REPORTING_EDGE", edge.id),
      fromNodeRef: sourceRef("ORG_NODE", edge.fromNodeId),
      toNodeRef: sourceRef("ORG_NODE", edge.toNodeId),
      relationship: clean(edge.relationship || edge.type) || "REPORTS_TO",
      active: edge.active !== false,
      semantics: "REPORTING_CONTEXT_NOT_APPROVAL_AUTHORITY"
    });
  });

  const translatedDuties = duties.map(duty => {
    if (duty.tenantId !== tenantId) fail("Cross-tenant PCU duty rejected during translation.", "TENANT_MISMATCH");
    return Object.freeze({
      sourceRef: sourceRef("DUTY", duty.id),
      title: clean(duty.title),
      description: clean(duty.description),
      mandateRef: clean(duty.parentMandateId) ? sourceRef("MANDATE", duty.parentMandateId) : null,
      cadence: clean(duty.cadence) || "AD_HOC",
      serviceStandard: clean(duty.serviceStandard),
      performanceIndicators: Object.freeze([...list(duty.performanceIndicators)]),
      sourceVersion: duty.version ?? null,
      active: duty.status !== "REVOKED" && duty.status !== "INACTIVE",
      semantics: "DUTY_DESCRIPTION_NOT_ROLE_APPOINTMENT_OR_PERMISSION"
    });
  });

  const translatedAssignments = dutyAssignments.map(assignment => {
    if (assignment.tenantId !== tenantId) fail("Cross-tenant PCU duty assignment rejected during translation.", "TENANT_MISMATCH");
    if (!dutyById.has(clean(assignment.dutyId)))
      fail("PCU duty assignment references an unknown duty.", "UNKNOWN_DUTY");
    if (!["ORG_NODE", "IDENTITY"].includes(assignment.assigneeType))
      fail("PCU duty assignment has an unknown assignee type.", "UNKNOWN_ASSIGNEE_TYPE");
    return Object.freeze({
      sourceRef: sourceRef("DUTY_ASSIGNMENT", assignment.id),
      dutyRef: sourceRef("DUTY", assignment.dutyId),
      assignmentTargetType: assignment.assigneeType === "ORG_NODE" ? "ORGANISATIONAL_POSITION_OR_UNIT" : "NAMED_PERSON_IDENTITY",
      assignmentTargetRef: sourceRef(assignment.assigneeType, assignment.assigneeId),
      assignmentTargetUid: assignment.assigneeType === "IDENTITY" ? clean(assignment.assigneeId) : null,
      assignmentIdentityKey: assignment.assigneeType === "IDENTITY" ? "FIREBASE_AUTH_UID" : null,
      status: clean(assignment.status),
      effectiveFrom: assignment.effectiveFrom ?? null,
      dueAt: assignment.dueAt ?? null,
      version: assignment.version ?? null,
      supersedesRef: clean(assignment.supersedesId) ? sourceRef("DUTY_ASSIGNMENT", assignment.supersedesId) : null,
      revokedAt: assignment.revokedAt ?? null,
      acknowledged: assignment.status === "ACKNOWLEDGED",
      permissionsActivated: false,
      grantedClaims: Object.freeze([]),
      semantics: "DUTY_ASSIGNMENT_IS_NOT_AN_APPOINTMENT_DELEGATION_OR_APPROVAL"
    });
  });

  const translatedDelegations = delegations.map(delegation => {
    if (delegation.tenantId !== tenantId)
      fail("Cross-tenant PCU delegation rejected during translation.", "TENANT_MISMATCH");
    return Object.freeze({
      sourceRef: sourceRef("DELEGATION", delegation.id),
      delegatorRef: sourceRef("IDENTITY", delegation.delegatorId),
      delegatorUid: clean(delegation.delegatorId),
      delegateRef: sourceRef("IDENTITY", delegation.delegateId),
      delegateUid: clean(delegation.delegateId),
      identityKey: "FIREBASE_AUTH_UID",
      scopes: Object.freeze([...list(delegation.scopes)]),
      startsAt: delegation.startsAt ?? null,
      endsAt: delegation.endsAt ?? null,
      limits: delegation.limits ?? "",
      evidenceReference: delegation.evidenceReference ?? "",
      status: clean(delegation.status),
      sourceVersion: delegation.version ?? null,
      permissionsActivated: false,
      grantedClaims: Object.freeze([]),
      semantics: "PCU_DELEGATION_RECORD_PRESERVED; EFFECTIVE_AUTHORITY_REQUIRES_INDEPENDENT_APPROVAL_AND_RUNTIME_VALIDATION"
    });
  });

  const authorityContext = Object.freeze({
    sourcePortal: "PCU",
    tenantId,
    sourceRecordRefs: Object.freeze([
      ...nodes.map(item => sourceRef("ORG_NODE", item.id)),
      ...positions.map(item => sourceRef("POSITION", item.id)),
      ...reportingEdges.map(item => sourceRef("REPORTING_EDGE", item.id)),
      ...duties.map(item => sourceRef("DUTY", item.id)),
      ...dutyAssignments.map(item => sourceRef("DUTY_ASSIGNMENT", item.id)),
      ...mandates.map(item => sourceRef("MANDATE", item.id)),
      ...approvalWorkflows.map(item => sourceRef("APPROVAL_WORKFLOW", item.id)),
      ...delegations.map(item => sourceRef("DELEGATION", item.id))
    ]),
    positions: Object.freeze(translatedPositions),
    hierarchy: Object.freeze(translatedNodes.map(node => Object.freeze({
      sourceRef: node.sourceRef,
      positionUid: node.positionUid,
      positionIdentityKey: node.positionIdentityKey,
      displayName: node.displayName,
      nodeType: node.nodeType,
      parentNodeRefs: node.parentNodeRefs,
      active: node.active,
      sourceVersion: node.sourceVersion,
      semantics: "PCU_DEFINED_POSITION_OR_UNIT_CONTEXT; DOES_NOT_IDENTIFY_THE_CURRENT_OCCUPANT"
    }))),
    reportingRelationships: Object.freeze(translatedReporting),
    mandateContext: Object.freeze(mandates.map(item => Object.freeze({
      sourceRef: sourceRef("MANDATE", item.id),
      sourceRecord: Object.freeze({ ...item }),
      semantics: "PCU_MANDATE_MEANING_PRESERVED; NO_ADDITIONAL_SCOPE_INFERRED"
    }))),
    dutyContext: Object.freeze(translatedDuties),
    dutyAssignments: Object.freeze(translatedAssignments),
    delegationContext: Object.freeze(translatedDelegations),
    workflowStructure: Object.freeze(approvalWorkflows.map(item => Object.freeze({
      sourceRef: sourceRef("APPROVAL_WORKFLOW", item.id),
      sourceRecord: Object.freeze({ ...item }),
      semantics: "PCU_WORKFLOW_STRUCTURE_PRESERVED; NOT_A_LIVE_AUTHORIZATION_DECISION"
    }))),
    interpretationRules: Object.freeze({
      positionIsNotOccupant: true,
      reportingIsNotApprovalAuthority: true,
      dutyAssignmentIsNotAppointment: true,
      mandateScopeMustNotBeExpanded: true,
      delegationStatusScopeLimitsAndDatesMustBePreserved: true,
      effectiveAuthorityRequiresAuthoritativeApprovalAndActionTimeValidation: true,
      pcuContextAloneGrantsOperationalPermissions: false
    })
  });

  return Object.freeze({
    translationVersion: "PCU-TO-ADMIN-PROFILES-V1",
    sourcePortal: "PCU",
    destinationPortal: "ADMINISTRATIVE_PROFILES",
    tenantId,
    sourceRecordRefs: Object.freeze([
      ...nodes.map(item => sourceRef("ORG_NODE", item.id)),
      ...positions.map(item => sourceRef("POSITION", item.id)),
      ...reportingEdges.map(item => sourceRef("REPORTING_EDGE", item.id)),
      ...duties.map(item => sourceRef("DUTY", item.id)),
      ...dutyAssignments.map(item => sourceRef("DUTY_ASSIGNMENT", item.id)),
      ...mandates.map(item => sourceRef("MANDATE", item.id)),
      ...approvalWorkflows.map(item => sourceRef("APPROVAL_WORKFLOW", item.id)),
      ...delegations.map(item => sourceRef("DELEGATION", item.id))
    ]),
    terminology: PCU_PROFILE_TERMINOLOGY,
    positionContext: Object.freeze(translatedPositions),
    organisationalContext: Object.freeze({
      nodeTypes: Object.freeze(nodeTypes.map(item => Object.freeze({ id: clean(item.id), label: clean(item.label) }))),
      nodes: Object.freeze(translatedNodes),
      reportingRelationships: Object.freeze(translatedReporting)
    }),
    dutyContext: Object.freeze({
      duties: Object.freeze(translatedDuties),
      assignments: Object.freeze(translatedAssignments)
    }),
    mandateReferences: Object.freeze(mandates.map(item => Object.freeze({
      sourceRef: sourceRef("MANDATE", item.id),
      title: clean(item.title || item.name),
      status: clean(item.status),
      sourceVersion: item.version ?? null
    }))),
    workflowStructureReferences: Object.freeze(approvalWorkflows.map(item => Object.freeze({
      sourceRef: sourceRef("APPROVAL_WORKFLOW", item.id),
      name: clean(item.name),
      status: clean(item.status),
      version: item.version ?? null,
      semantics: "STRUCTURE_REFERENCE_ONLY_DECISIONS_REMAIN_WITH_AUTHORIZATION_AND_APPROVALS"
    }))),
    delegationContext: Object.freeze(translatedDelegations),
    authorityContext,
    authorityBoundary: Object.freeze({
      appointmentsRemainInAdministrativeProfiles: true,
      delegationsRemainInTheirAuthoritativeRecords: true,
      approvalDecisionsRemainInAuthorizationAndApprovals: true,
      pcuContextGrantsPermissions: false,
      pcuContextGrantsFinancialOrSignatureAuthority: false
    })
  });
}
