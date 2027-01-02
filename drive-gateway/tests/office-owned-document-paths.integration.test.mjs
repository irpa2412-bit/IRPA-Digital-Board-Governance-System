import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveDocumentOfficeAttribution } from "../src/documentOfficeAttribution.mjs";

const gateway = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
const signaturePlatform = readFileSync(new URL("../../src/firebase/signaturePlatform.js", import.meta.url), "utf8");

const fixture = Object.freeze({
  actorUid: crypto.randomUUID(),
  administratorUid: crypto.randomUUID(),
  appointment: Object.freeze({
    authoritySourceCollection: "employees",
    authoritySourceRecordId: crypto.randomUUID(),
    authorityRole: "Executive Director",
    authorityDisplayName: "Executive Director Office",
    authorityAppointmentTitle: "Executive Director",
    verified: true,
    current: true
  }),
  officeProfileId: crypto.randomUUID(),
  officeProfileFolderId: crypto.randomUUID()
});

function officeAttribution(actorUid = fixture.actorUid) {
  return resolveDocumentOfficeAttribution({
    enabled: true,
    authenticatedUid: actorUid,
    selectedAuthority: fixture.appointment.authorityRole,
    authorityVerification: fixture.appointment,
    officeProfileId: fixture.officeProfileId
  });
}

function functionSource(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end < 0 ? undefined : end);
}

const uploadRoute = functionSource(gateway, "async function uploadControlledDocument", "\nasync function ");
const registerRoute = functionSource(gateway, "async function registerControlledDocumentRecord", "\nasync function ");
const legacySign = functionSource(signaturePlatform, "export async function signEnvelope(", "\nexport async function ");
const myDocuments = functionSource(signaturePlatform, "export async function getMySignedDocuments(", "\nasync function mySignatureCopyRequest");

test("controlled upload and document registration use the selected verified appointment, not the login profile", () => {
  const attribution = officeAttribution();
  assert.equal(attribution.ownerProfileId, fixture.officeProfileId);
  assert.equal(attribution.ownerUid, fixture.actorUid);
  assert.notEqual(attribution.ownerProfileId, fixture.administratorUid);

  assert.match(uploadRoute, /officeDocumentUploadEnabled\(env\)/);
  assert.match(registerRoute, /officeDocumentUploadEnabled\(env\)/);
  assert.match(gateway, /IRPA-OFFICE-/);
  assert.match(gateway, /profileDriveFolders/);
  assert.match(uploadRoute, /resolveSignatureOfficeContext\(request,\s*env,\s*claims\)/);
  assert.doesNotMatch(uploadRoute, /\badminToken\b/);
  assert.doesNotMatch(uploadRoute, /getFirestoreAdminAccessToken/);
  assert.match(uploadRoute, /ownerProfileId/);
  assert.match(uploadRoute, /ownerProfileFolderId/);
  assert.match(uploadRoute, /const rootId = officeContext \? officeContext\.ownerProfileFolderId/);
  assert.match(registerRoute, /resolveSignatureOfficeContext\(request,\s*env,\s*claims,\s*adminToken\)/);
  assert.match(registerRoute, /ownerProfileId/);
  assert.match(registerRoute, /ownerProfileFolderId/);
  assert.match(signaturePlatform, /selectedAccessAuthorityHeader\(\)/);
});

test("legacy client signing archives under the verified office while retaining the authenticated signer as actor", () => {
  const attribution = officeAttribution();
  assert.equal(attribution.ownerProfileId, fixture.officeProfileId);
  assert.equal(attribution.ownerUid, fixture.actorUid);

  assert.match(legacySign, /ownerProfileId/);
  assert.match(legacySign, /ownerProfileFolderId/);
  assert.match(gateway, /const rootId = officeContext \? officeContext\.ownerProfileFolderId/);
  assert.match(legacySign, /signerUid:\s*u\.uid/);
  assert.match(legacySign, /ensureSignedDocumentArchive\(/);
  assert.match(legacySign, /ownerProfileFolderId/);
});

test("My Documents fails closed for a selected office session instead of reverting to the login UID query", () => {
  const attribution = officeAttribution(fixture.administratorUid);
  assert.equal(attribution.ownerProfileId, fixture.officeProfileId);
  assert.equal(attribution.ownerUid, fixture.administratorUid);

  assert.doesNotMatch(myDocuments, /body\?\.code!==["']OFFICE_OWNERSHIP_DISABLED["']/);
  assert.match(myDocuments, /selectedAccessAuthorityHeader\(\)/);
  assert.match(myDocuments, /signerUid/);
  assert.match(gateway, /officeDocumentReadAllowed/);
});


const signatureStorage = readFileSync(new URL("../../src/firebase/signatureStorage.js", import.meta.url), "utf8");
const storageAuthHeaders = functionSource(signatureStorage, "async function authHeaders()", "\\nasync function gatewayPost");
const storageGatewayPost = functionSource(signatureStorage, "async function gatewayPost(", "\\nexport async function ");

test("legacy controlled upload transport forwards the Gateway-verified selected office appointment", () => {
  assert.ok(storageAuthHeaders.includes("selectedAccessAuthorityHeader()"));
  assert.ok(signatureStorage.includes('"x-irpa-access-session"'));
  assert.ok(storageGatewayPost.includes("headers: await authHeaders()"));
  assert.ok(signatureStorage.includes('gatewayPost("/api/upload-controlled-document"'));
  assert.ok(signatureStorage.includes('gatewayPost("/api/upload-controlled-document/register"'));
});

test("legacy signing transport carries the same selected office session through shared storage", () => {
  assert.ok(legacySign.includes("ensureSignedDocumentArchive("));
  assert.ok(storageAuthHeaders.includes("selectedAccessAuthorityHeader()"));
  assert.ok(storageGatewayPost.includes("headers: await authHeaders()"));
});

test("My Documents remains profile-scoped and fails closed without administrator identity fallback", () => {
  assert.ok(myDocuments.includes("selectedAccessAuthorityHeader()"));
  assert.ok(myDocuments.includes("Personal-signer fallback is unavailable while an office authority is selected"));
  assert.ok(gateway.includes('code:"OFFICE_OWNERSHIP_DISABLED"'));
});
