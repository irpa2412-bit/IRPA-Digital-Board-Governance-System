import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveDocumentOfficeAttribution,
  officeDocumentReadAllowed,
  officeProfileMappingKey,
  officeDocumentAttributionEnabled,
  officeDocumentUploadEnabled,
  resolveOfficeProfileId,
  officeDelegationScopeAllowsDocument,
  resolveOfficeConfidentialityLevel
} from "../src/documentOfficeAttribution.mjs";

const opaque = () => crypto.randomUUID().replace(/-/g, "");
const actor = () => crypto.randomUUID();

function appointmentFixture() {
  return {
    authoritySourceCollection: "employees",
    authoritySourceRecordId: opaque(),
    authorityRole: "Executive Director",
    authorityDisplayName: "Registered office identity",
    authorityAppointmentTitle: "Executive Director",
    verified: true,
    current: true
  };
}

test("the ED appointment, not either login identity, determines the shared owner profile", async () => {
  const appointment = appointmentFixture();
  const holderUid = actor();
  const bridgedAdministratorUid = actor();
  const mappings = new Map();
  const getMapping = async key => mappings.get(key) || null;
  const createMapping = async (key, value) => {
    if (mappings.has(key)) throw Object.assign(new Error("mapping exists"), { code: "ALREADY_EXISTS" });
    mappings.set(key, value);
  };
  const holderProfileId = await resolveOfficeProfileId({ sourceCollection: appointment.authoritySourceCollection, sourceRecordId: appointment.authoritySourceRecordId, getMapping, createMapping });
  const administratorProfileId = await resolveOfficeProfileId({ sourceCollection: appointment.authoritySourceCollection, sourceRecordId: appointment.authoritySourceRecordId, getMapping, createMapping });
  const holder = resolveDocumentOfficeAttribution({
    enabled: true, authenticatedUid: holderUid, selectedAuthority: appointment.authorityRole,
    authorityVerification: appointment, officeProfileId: holderProfileId
  });
  const administrator = resolveDocumentOfficeAttribution({
    enabled: true, authenticatedUid: bridgedAdministratorUid, selectedAuthority: appointment.authorityRole,
    authorityVerification: appointment, officeProfileId: administratorProfileId
  });
  const delegateUid = actor();
  const delegatedAuthority = { ...appointment, authorityCapacity: "delegate", authorityDelegationVerified: true, authorityDelegationId: opaque() };
  const delegate = resolveDocumentOfficeAttribution({
    enabled: true, authenticatedUid: delegateUid, selectedAuthority: appointment.authorityRole,
    authorityVerification: delegatedAuthority, officeProfileId: holderProfileId
  });

  assert.equal(holder.ownerProfileId, holderProfileId);
  assert.equal(administrator.ownerProfileId, holderProfileId);
  assert.equal(delegate.ownerProfileId, holderProfileId);
  assert.equal(delegate.ownerAuthorityCapacity, "delegate");
  assert.ok(delegate.ownerAuthorityDelegationId);
  assert.equal(holder.ownerProfileId, administrator.ownerProfileId);
  assert.notEqual(holder.ownerUid, administrator.ownerUid);
  assert.equal(holder.ownerUid, holderUid);
  assert.equal(administrator.ownerUid, bridgedAdministratorUid);
  assert.equal(administrator.ownerAuthorityRole, "Executive Director");
  assert.equal(administrator.ownerName, appointment.authorityDisplayName);
  assert.equal(administrator.ownerTitle, appointment.authorityAppointmentTitle);
});

test("the selected ED office label resolves to the registered ED appointment title",()=>{
  const appointment=appointmentFixture();
  const result=resolveDocumentOfficeAttribution({enabled:true,authenticatedUid:actor(),selectedAuthority:"Executive Director (Office)",authorityVerification:appointment,officeProfileId:opaque()});
  assert.equal(result.ownerAuthorityRole,"Executive Director (Office)");
  assert.equal(result.ownerTitle,appointment.authorityAppointmentTitle);
});

test("the stable office-profile mapping key is based on the appointment record, not the acting account", () => {
  const appointment = appointmentFixture();
  const holderUid = actor();
  const bridgedAdministratorUid = actor();
  const holderKey = officeProfileMappingKey(appointment.authoritySourceCollection, appointment.authoritySourceRecordId);
  const administratorKey = officeProfileMappingKey(appointment.authoritySourceCollection, appointment.authoritySourceRecordId);
  assert.equal(holderKey, administratorKey);
  assert.equal(holderKey.includes(holderUid), false);
  assert.equal(holderKey.includes(bridgedAdministratorUid), false);
  assert.equal(holderKey.includes(appointment.authoritySourceRecordId), true);
});

test("a valid active office holder or delegate sees the same office documents; Administrator status alone grants nothing", () => {
  const officeProfileId = opaque();
  const anotherOfficeProfileId = opaque();
  const document = { ownerProfileId: officeProfileId, confidentialityLevel: "L2" };
  const currentHolder = { profileId: officeProfileId, readableConfidentialityLevels: ["L1", "L2"], designatedL3: false, active: true };
  const validDelegate = { ...currentHolder };
  const unrelatedAdministrator = { profileId: anotherOfficeProfileId, readableConfidentialityLevels: ["L1", "L2", "L3"], designatedL3: true, active: true, isAdministrator: true };

  assert.equal(officeDocumentReadAllowed(document, currentHolder), true);
  assert.equal(officeDocumentReadAllowed(document, validDelegate), true);
  assert.equal(officeDocumentReadAllowed(document, unrelatedAdministrator), false);
  assert.equal(officeDocumentReadAllowed({ ...document, confidentialityLevel: "L3" }, currentHolder), false);
  assert.equal(officeDocumentReadAllowed({ ...document, confidentialityLevel: "L3" }, unrelatedAdministrator), false);
  assert.equal(officeDocumentReadAllowed({ ...document, confidentialityLevel: "L3" }, { ...currentHolder, designatedL3: true, readableConfidentialityLevels: ["L1", "L2", "L3"] }), true);
});

test("delegated office visibility is limited to the active document-type scope",()=>{
  const delegate={authorityCapacity:"delegate",authorityDelegationVerified:true,authorityDelegationScope:{portal:"DOCUMENTS",docTypes:["INVOICE","PURCHASE_ORDER"]}};
  assert.equal(officeDelegationScopeAllowsDocument(delegate,{documentType:"INVOICE"}),true);
  assert.equal(officeDelegationScopeAllowsDocument(delegate,{documentType:"PURCHASE_ORDER"}),true);
  assert.equal(officeDelegationScopeAllowsDocument(delegate,{documentType:"CASH_RECEIPT"}),false);
  assert.equal(officeDelegationScopeAllowsDocument({...delegate,authorityDelegationVerified:false},{documentType:"INVOICE"}),false);
  assert.equal(officeDelegationScopeAllowsDocument({authorityCapacity:"holder"},{documentType:"CASH_RECEIPT"}),true);
});

test("document classifications map conservatively to L1/L2/L3 and unknown values fail closed",()=>{
  assert.equal(resolveOfficeConfidentialityLevel({classification:"Public"}),"L1");
  assert.equal(resolveOfficeConfidentialityLevel({classification:"Internal"}),"L2");
  assert.equal(resolveOfficeConfidentialityLevel({classification:"Restricted"}),"L3");
  assert.equal(resolveOfficeConfidentialityLevel({classification:"Confidential"}),"L3");
  assert.equal(resolveOfficeConfidentialityLevel({confidentialityLevel:"L2",classification:"Public"}),"L2");
  assert.equal(resolveOfficeConfidentialityLevel({classification:"Unknown"}),null);
});

test("office document upload activation is independently controlled from wider office signing attribution",()=>{
  assert.equal(officeDocumentUploadEnabled({}),false);
  assert.equal(officeDocumentUploadEnabled({SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED:"false"}),false);
  assert.equal(officeDocumentUploadEnabled({SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED:"true"}),true);
  assert.equal(officeDocumentAttributionEnabled({SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED:"true"}),false);
});

test("the feature flag is OFF by default and OFF preserves legacy login ownership", () => {
  const appointment = appointmentFixture();
  const loginUid = actor();
  assert.equal(officeDocumentAttributionEnabled({}), false);
  assert.equal(officeDocumentAttributionEnabled({ SIGNATURE_OFFICE_OWNERSHIP_V1_ENABLED: "false" }), false);
  const legacy = resolveDocumentOfficeAttribution({
    enabled: officeDocumentAttributionEnabled({}),
    authenticatedUid: loginUid,
    selectedAuthority: appointment.authorityRole,
    authorityVerification: appointment
  });
  assert.equal(legacy.ownerUid, loginUid);
  assert.equal(legacy.ownerProfileId, null);
  assert.equal(legacy.ownerName, undefined);
  assert.equal(legacy.ownerTitle, undefined);
});

test("unverified, expired, or mismatched authority cannot establish an office owner", () => {
  const appointment = appointmentFixture();
  assert.throws(() => resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: actor(),
    selectedAuthority: appointment.authorityRole,
    authorityVerification: { ...appointment, verified: false }
  }), { code: "OFFICE_AUTHORITY_NOT_VERIFIED" });
  assert.throws(() => resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: actor(),
    selectedAuthority: "Different Office",
    authorityVerification: appointment
  }), { code: "OFFICE_AUTHORITY_MISMATCH" });
  assert.throws(() => resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: actor(),
    selectedAuthority: appointment.authorityRole,
    authorityVerification: { ...appointment, current: false }
  }), { code: "OFFICE_AUTHORITY_NOT_CURRENT" });
  assert.throws(() => resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: actor(),
    selectedAuthority: appointment.authorityRole,
    authorityVerification: { ...appointment, authorityCapacity: "delegate", authorityDelegationVerified: false }
  }), { code: "OFFICE_DELEGATION_NOT_VERIFIED" });
});
