import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveDocumentOfficeAttribution,
  officeDocumentReadAllowed,
  officeProfileMappingKey,
  officeDocumentAttributionEnabled
} from "../src/documentOfficeAttribution.mjs";

const opaque = () => crypto.randomUUID().replace(/-/g, "");
const actor = () => crypto.randomUUID();

function appointmentFixture() {
  return {
    sourceCollection: "employees",
    sourceRecordId: opaque(),
    officeProfileId: opaque(),
    authorityRole: "Executive Director",
    authorityDisplayName: "Registered office identity",
    authorityAppointmentTitle: "Executive Director",
    verified: true,
    current: true
  };
}

test("the ED appointment, not either login identity, determines the shared owner profile", () => {
  const appointment = appointmentFixture();
  const holderUid = actor();
  const bridgedAdministratorUid = actor();
  const holder = resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: holderUid,
    selectedAuthority: appointment.authorityRole,
    authorityVerification: appointment
  });
  const administrator = resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: bridgedAdministratorUid,
    selectedAuthority: appointment.authorityRole,
    authorityVerification: appointment
  });

  assert.equal(holder.ownerProfileId, appointment.officeProfileId);
  assert.equal(administrator.ownerProfileId, appointment.officeProfileId);
  assert.equal(holder.ownerProfileId, administrator.ownerProfileId);
  assert.notEqual(holder.ownerUid, administrator.ownerUid);
  assert.equal(holder.ownerUid, holderUid);
  assert.equal(administrator.ownerUid, bridgedAdministratorUid);
  assert.equal(administrator.ownerAuthorityRole, "Executive Director");
  assert.equal(administrator.ownerName, appointment.authorityDisplayName);
  assert.equal(administrator.ownerTitle, appointment.authorityAppointmentTitle);
});

test("the stable office-profile mapping key is based on the appointment record, not the acting account", () => {
  const appointment = appointmentFixture();
  const holderUid = actor();
  const bridgedAdministratorUid = actor();
  const holderKey = officeProfileMappingKey(appointment.sourceCollection, appointment.sourceRecordId);
  const administratorKey = officeProfileMappingKey(appointment.sourceCollection, appointment.sourceRecordId);
  assert.equal(holderKey, administratorKey);
  assert.equal(holderKey.includes(holderUid), false);
  assert.equal(holderKey.includes(bridgedAdministratorUid), false);
  assert.equal(holderKey.includes(appointment.officeProfileId), false);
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
});
