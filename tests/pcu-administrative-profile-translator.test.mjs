import test from "node:test";
import assert from "node:assert/strict";
import { translatePcuContextForAdministrativeProfiles } from "../src/integration/pcuAdministrativeProfileTranslator.mjs";

const pcu = {
  tenantId: "irpa",
  nodeTypes: [{ id: "directorate", label: "Directorate" }, { id: "unit", label: "Unit" }],
  nodes: [
    { id: "executive-directorate", tenantId: "irpa", typeId: "directorate", name: "Executive Directorate", parentIds: [], active: true, version: 2 },
    { id: "programmes-unit", tenantId: "irpa", typeId: "unit", name: "Programmes Unit", parentIds: ["executive-directorate"], active: true }
  ],
  positions: [{ id: "position-record-1", tenantId: "irpa", positionId: "position-key-1", positionUid: "pcu-position-uid-ed", title: "Executive Director", department: "Executive Office", unit: "Executive Office", reportingLine: "Board", status: "ACTIVE", version: 3 }],
  reportingEdges: [{ id: "edge-1", tenantId: "irpa", fromNodeId: "programmes-unit", toNodeId: "executive-directorate", relationship: "REPORTS_TO", active: true }],
  duties: [{ id: "duty-1", tenantId: "irpa", title: "Coordinate programmes", description: "Coordinate approved programmes.", parentMandateId: "mandate-1", cadence: "MONTHLY", performanceIndicators: ["progress report"], version: 1, status: "ACTIVE" }],
  dutyAssignments: [{ id: "assignment-1", tenantId: "irpa", assigneeType: "IDENTITY", assigneeId: "staff-uid-1", dutyId: "duty-1", status: "ASSIGNED", effectiveFrom: "2026-12-01T00:00:00.000Z", version: 1, permissionsActivated: false }],
  mandates: [{ id: "mandate-1", title: "Programme mandate", status: "ACTIVE", version: 1 }],
  approvalWorkflows: [{ id: "workflow-1", name: "PCU workflow structure", status: "ACTIVE", version: 1 }]
};

test("translates PCU organisation vocabulary into explicit personnel-context language", () => {
  const result = translatePcuContextForAdministrativeProfiles(pcu);
  assert.equal(result.translationVersion, "PCU-TO-ADMIN-PROFILES-V1");
  assert.equal(result.destinationPortal, "ADMINISTRATIVE_PROFILES");
  assert.equal(result.terminology.positionUid, "institutionalPositionIdentity");
  assert.equal(result.terminology.positionIdentityKey, "PCU_POSITION_UID");
  assert.equal(result.organisationalContext.nodes[0].displayName, "Executive Directorate");
  assert.equal(result.organisationalContext.nodes[0].positionUid, null);
  assert.equal(result.organisationalContext.nodes[0].positionIdentityKey, null);
  assert.equal(result.positionContext[0].positionUid, "pcu-position-uid-ed");
  assert.equal(result.positionContext[0].sourceRef, "PCU:POSITION:position-record-1");
  assert.ok(result.sourceRecordRefs.includes("PCU:POSITION:position-record-1"));
  assert.ok(result.authorityContext.sourceRecordRefs.includes("PCU:POSITION:position-record-1"));
  assert.equal(result.organisationalContext.nodes[1].positionUid, null, "position UID is never inferred for a unit without an explicit PCU identity");
  assert.equal(result.organisationalContext.nodes[1].nodeType, "Unit");
  assert.deepEqual(result.organisationalContext.nodes[1].parentNodeRefs, ["PCU:ORG_NODE:executive-directorate"]);
  assert.equal(result.organisationalContext.reportingRelationships[0].toNodeRef, "PCU:ORG_NODE:executive-directorate");
});

test("translates PCU duty and assignment terms without converting them into appointments", () => {
  const result = translatePcuContextForAdministrativeProfiles(pcu);
  assert.equal(result.dutyContext.duties[0].title, "Coordinate programmes");
  assert.equal(result.dutyContext.assignments[0].assignmentTargetType, "NAMED_PERSON_IDENTITY");
  assert.equal(result.dutyContext.assignments[0].assignmentTargetRef, "PCU:IDENTITY:staff-uid-1");
  assert.equal(result.dutyContext.assignments[0].assignmentTargetUid, "staff-uid-1");
  assert.equal(result.dutyContext.assignments[0].assignmentIdentityKey, "FIREBASE_AUTH_UID");
  assert.match(result.dutyContext.assignments[0].semantics, /NOT_AN_APPOINTMENT/);
  assert.equal(result.authorityBoundary.appointmentsRemainInAdministrativeProfiles, true);
});

test("PCU organisational and duty context never creates access or approval authority", () => {
  const result = translatePcuContextForAdministrativeProfiles(pcu);
  assert.equal(result.authorityBoundary.pcuContextGrantsPermissions, false);
  assert.equal(result.authorityBoundary.pcuContextGrantsFinancialOrSignatureAuthority, false);
  assert.equal(result.authorityBoundary.approvalDecisionsRemainInAuthorizationAndApprovals, true);
  assert.deepEqual(result.dutyContext.assignments[0].grantedClaims, []);
  assert.equal(result.dutyContext.assignments[0].permissionsActivated, false);
});

test("preserves source record references and source version metadata", () => {
  const result = translatePcuContextForAdministrativeProfiles(pcu);
  assert.ok(result.sourceRecordRefs.includes("PCU:ORG_NODE:executive-directorate"));
  assert.ok(result.sourceRecordRefs.includes("PCU:DUTY:duty-1"));
  assert.equal(result.organisationalContext.nodes[0].sourceVersion, 2);
  assert.equal(result.workflowStructureReferences[0].sourceRef, "PCU:APPROVAL_WORKFLOW:workflow-1");
});

test("rejects cross-tenant PCU records instead of translating them", () => {
  assert.throws(() => translatePcuContextForAdministrativeProfiles({
    ...pcu,
    nodes: [{ ...pcu.nodes[0], tenantId: "other-tenant" }]
  }), error => error.code === "TENANT_MISMATCH");
});

test("rejects assignments referencing duties absent from the PCU source context", () => {
  assert.throws(() => translatePcuContextForAdministrativeProfiles({
    ...pcu,
    dutyAssignments: [{ ...pcu.dutyAssignments[0], dutyId: "missing-duty" }]
  }), error => error.code === "UNKNOWN_DUTY");
});

test("preserves acknowledgement and revocation as PCU assignment states only", () => {
  const result = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    dutyAssignments: [
      { ...pcu.dutyAssignments[0], status: "ACKNOWLEDGED" },
      { ...pcu.dutyAssignments[0], id: "assignment-2", status: "REVOKED", revokedAt: "2026-12-29T10:00:00.000Z" }
    ]
  });
  assert.equal(result.dutyContext.assignments[0].acknowledged, true);
  assert.equal(result.dutyContext.assignments[1].status, "REVOKED");
  assert.equal(result.dutyContext.assignments[1].revokedAt, "2026-12-29T10:00:00.000Z");
});


test("carries PCU hierarchy, reporting, mandate and duty meaning as authority context without inventing powers", () => {
  const result = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    mandates: [{ id: "mandate-1", tenantId: "irpa", title: "Programme mandate", scope: "Coordinate approved programmes", status: "ACTIVE", version: 4 }]
  });
  const context = result.authorityContext;
  assert.equal(context.sourcePortal, "PCU");
  assert.equal(context.tenantId, "irpa");
  assert.equal(context.hierarchy[1].parentNodeRefs[0], "PCU:ORG_NODE:executive-directorate");
  assert.equal(context.reportingRelationships[0].relationship, "REPORTS_TO");
  assert.equal(context.mandateContext[0].sourceRecord.scope, "Coordinate approved programmes");
  assert.equal(context.dutyAssignments[0].assignmentTargetType, "NAMED_PERSON_IDENTITY");
  assert.equal(context.interpretationRules.positionIsNotOccupant, true);
  assert.equal(context.interpretationRules.reportingIsNotApprovalAuthority, true);
  assert.equal(context.interpretationRules.pcuContextAloneGrantsOperationalPermissions, false);
});

test("preserves PCU delegation scope, limits, dates and pending status without activating authority", () => {
  const result = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    delegations: [{
      id: "delegation-1", tenantId: "irpa", delegatorId: "uid-ed", delegateId: "uid-delegate",
      scopes: ["programme-approval"], startsAt: "2026-12-29T00:00:00.000Z",
      endsAt: "2027-01-05T00:00:00.000Z", limits: "Up to approved project scope",
      evidenceReference: "PCU:AUDIT:123", status: "PENDING_APPROVAL"
    }]
  });
  const delegation = result.authorityContext.delegationContext[0];
  assert.deepEqual(delegation.scopes, ["programme-approval"]);
  assert.equal(delegation.limits, "Up to approved project scope");
  assert.equal(delegation.startsAt, "2026-12-29T00:00:00.000Z");
  assert.equal(delegation.endsAt, "2027-01-05T00:00:00.000Z");
  assert.equal(delegation.status, "PENDING_APPROVAL");
  assert.equal(delegation.delegatorUid, "uid-ed");
  assert.equal(delegation.delegateUid, "uid-delegate");
  assert.equal(delegation.identityKey, "FIREBASE_AUTH_UID");
  assert.equal(delegation.permissionsActivated, false);
  assert.deepEqual(delegation.grantedClaims, []);
});

test("rejects cross-tenant PCU delegation records", () => {
  assert.throws(() => translatePcuContextForAdministrativeProfiles({
    ...pcu,
    delegations: [{ id: "delegation-2", tenantId: "other-tenant", delegatorId: "a", delegateId: "b", scopes: ["x"] }]
  }), error => error.code === "TENANT_MISMATCH");
});

test("carries PCU position UIDs unchanged and never derives them from node IDs or names", () => {
  const result = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    nodes: pcu.nodes.map(node => ({ ...node, positionUid: undefined })),
    positions: pcu.positions.map(position => ({ ...position, positionUid: undefined }))
  });
  assert.equal(result.organisationalContext.nodes[0].positionUid, null);
  assert.equal(result.organisationalContext.nodes[0].positionIdentityKey, null);
  assert.equal(result.authorityContext.hierarchy[0].positionUid, null);
  assert.equal(result.authorityContext.hierarchy[1].positionUid, null);
  assert.equal(result.positionContext[0].positionUid, null);
  assert.equal(result.positionContext[0].positionIdentityKey, null);
});

test("rejects duplicate PCU position UIDs within one tenant", () => {
  assert.throws(() => translatePcuContextForAdministrativeProfiles({
    ...pcu,
    positions: [
      ...pcu.positions,
      { ...pcu.positions[0], id: "position-record-2", positionUid: "pcu-position-uid-ed" }
    ]
  }), error => error.code === "DUPLICATE_POSITION_UID");
  assert.throws(() => translatePcuContextForAdministrativeProfiles({
    ...pcu,
    nodes: pcu.nodes.map(node => ({ ...node, positionUid: "pcu-position-uid-ed" }))
  }), error => error.code === "AMBIGUOUS_POSITION_NODE_MAPPING");
});

test("rejects PCU position records from another tenant", () => {
  assert.throws(() => translatePcuContextForAdministrativeProfiles({
    ...pcu,
    positions: [{ ...pcu.positions[0], tenantId: "other-tenant" }]
  }), error => error.code === "TENANT_MISMATCH");
});


test("allows an organisational node to reference its canonical position UID", () => {
  const result = translatePcuContextForAdministrativeProfiles({
    ...pcu,
    nodes: [{ ...pcu.nodes[0], positionUid: "pcu-position-uid-ed" }]
  });
  assert.equal(result.organisationalContext.nodes[0].positionUid, "pcu-position-uid-ed");
  assert.equal(result.positionContext[0].positionUid, "pcu-position-uid-ed");
  assert.equal(result.organisationalContext.nodes[0].positionIdentityKey, "PCU_POSITION_UID");
  assert.equal(result.positionContext[0].positionIdentityKey, "PCU_POSITION_UID");
});
