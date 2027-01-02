import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const data = read("../src/firebase/data.js");
const app = read("../src/App.jsx");
const administrativeProfiles = read("../src/pages/AdministrativeProfiles.jsx");
const loginContext = read("../drive-gateway/src/loginContext.mjs");
const gateway = read("../drive-gateway/src/index.js");
const identityResolver = read("../drive-gateway/src/identityResolver.mjs");

test("Member, Employee and Auditor profile lookup is Firebase-UID bound, not email bound", () => {
  const member = data.slice(data.indexOf("export async function getCurrentMemberProfile"), data.indexOf("export async function getCurrentEmployeeProfile"));
  const employee = data.slice(data.indexOf("export async function getCurrentEmployeeProfile"), data.indexOf("export async function getCurrentAuditorProfile"));
  const auditor = data.slice(data.indexOf("export async function getCurrentAuditorProfile"), data.indexOf("export async function resolveAuthenticatedLoginContext"));
  for (const resolver of [member, employee, auditor]) {
    assert.match(resolver, /auth\.currentUser\?\.uid/);
    assert.doesNotMatch(resolver, /where\(["']email["']/);
    assert.doesNotMatch(resolver, /firebaseAuthEmail/);
    assert.doesNotMatch(resolver, /fallbackName/);
  }
});

test("login context accepts exact UID records and explicit administrator links only", () => {
  assert.match(loginContext, /function hasFirebaseUid\(record, uid\)/);
  assert.match(loginContext, /record\?\.uid, record\?\.authUid, record\?\.userUid, record\?\.firebaseUid, record\?\.id/);
  assert.match(loginContext, /function hasAdministratorUid\(record, uid\)/);
  assert.match(loginContext, /record\?\.administratorUid, record\?\.adminUid, record\?\.linkedAdministratorUid/);
  assert.doesNotMatch(loginContext, /fallbackQueries/);
  assert.doesNotMatch(loginContext, /identityName/);
  assert.match(loginContext, /"ADMINISTRATOR_LINK"/);
});

test("shared Gateway identity and signing-authority lookups require exact Firebase UID ownership", () => {
  const resolver = gateway.slice(gateway.indexOf("async function getInstitutionalProfileForUser"), gateway.indexOf("function isActiveResearchArchiveAuthority"));
  assert.match(resolver, /getFirestoreDocumentsByField\(env, "members", "uid", uid/);
  assert.match(resolver, /getFirestoreDocumentsByField\(env, "employees", "uid", uid/);
  assert.doesNotMatch(resolver, /getFirestoreDocumentsByEmail/);
  const signature = gateway.slice(gateway.indexOf("async function updateSignerAuthorityRoute"), gateway.indexOf("async function reconcileRegisteredIdentityUidsRoute"));
  assert.match(signature, /getFirestoreDocumentsByField\(env, collectionName, "uid", uid/);
  assert.doesNotMatch(signature, /"email", email/);
  assert.doesNotMatch(identityResolver, /getFirestoreDocumentsByEmail\(env, "signatureProfiles"/);
});

test("Executive Director Employee identity takes precedence over a coexisting Member record", () => {
  assert.match(app, /let m=serverContextMember\|\|memberDirect, activeEmployee=serverContextEmployee\|\|employeeDirect/);
  assert.match(app, /loginContext\?\.identityResolution==="ADMINISTRATOR_LINK"\|\|isExecutiveDirectorEmployee/);
  assert.match(app, /enrollmentType:canonicalIsEmployee \? "employee" : "member"/);
  assert.match(app, /registeredProfileUid:String\(activeEmployee\.uid\|\|activeEmployee\.id\|\|""\)/);
  assert.match(app, /setEmployee\(activeEmployeeContext\)/);
});

test("Administrative Profile records retain the verified subject owner Firebase UID", () => {
  assert.match(administrativeProfiles, /ownerUid:subjectUid,firebaseUid:subjectUid/);
  assert.match(administrativeProfiles, /storedUid&&storedUid!==subjectUid/);
  assert.doesNotMatch(administrativeProfiles, /storedUid!==subjectUid&&storedUid!==clean\(record\.id\)/);
});
