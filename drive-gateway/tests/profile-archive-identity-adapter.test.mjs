import test from "node:test";
import assert from "node:assert/strict";
import { createProfileArchiveGatewayAdapters } from "../src/profileArchiveGatewayAdapters.mjs";

const project = "irpa-profile-identity-test";
const base = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents";
const encode = value => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)])) } };
  return { stringValue: String(value) };
};
const decode = value => {
  if (!value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decode);
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decode(item)]));
  return null;
};
const toPlain = raw => raw?.fields
  ? Object.fromEntries(Object.entries(raw.fields).map(([key, value]) => [key, decode(value)]))
  : null;
const rawDocument = (path, data) => ({
  name: base + "/" + path,
  fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)]))
});

function fixture({ member = null, employee = null } = {}) {
  const documents = new Map();
  if (member) documents.set("members/fixture-auth-uid-001", rawDocument("members/fixture-auth-uid-001", member));
  if (employee) documents.set("employees/fixture-auth-uid-001", rawDocument("employees/fixture-auth-uid-001", employee));
  let creates = 0;
  const adapters = createProfileArchiveGatewayAdapters({
    getAdminToken: async () => "admin-token",
    getDocument: async (_env, path) => documents.get(path) || null,
    getDocumentsByField: async () => [],
    documentToPlain: toPlain,
    getDriveToken: async () => "drive-token",
    driveFetch: async () => ({ files: [] }),
    rootFolderName: () => "IRPA Governance System",
    fetchImpl: async (url, options = {}) => {
      const parsed = new URL(url);
      if (options.method !== "POST") throw new Error("Unexpected Firestore method: " + (options.method || "GET"));
      const collection = parsed.pathname.split("/").at(-1);
      const id = parsed.searchParams.get("documentId");
      if (!collection || !id) throw new Error("Missing Firestore collection/document ID.");
      const path = collection + "/" + id;
      if (documents.has(path)) {
        return new Response(JSON.stringify({ error: { message: "Already exists" } }), { status: 409 });
      }
      const body = JSON.parse(options.body || "{}");
      const raw = { name: base + "/" + path, fields: body.fields || {} };
      documents.set(path, raw);
      creates += 1;
      return new Response(JSON.stringify(raw), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  return { adapters, documents, get creates() { return creates; } };
}

test("verified employee gets a persisted opaque server-owned profile ID, not a UID, email, name or role", async () => {
  const h = fixture({ employee: {
    uid: "fixture-auth-uid-001",
    status: "Active",
    roles: ["Employee"],
    displayName: "Fixture Employee"
  } });
  const claims = { user_id: "fixture-auth-uid-001", email: "fixture.employee@example.invalid" };
  const session = { authorityRole: "Employee" };

  const first = await h.adapters.resolveAccessProfile({ FIREBASE_PROJECT_ID: project }, claims, session);
  assert.equal(first.active, true);
  assert.match(first.profileId, /^[A-Za-z0-9_-]{16,96}$/);
  assert.notEqual(first.profileId, claims.user_id);
  assert.notEqual(first.profileId, claims.email);
  assert.notEqual(first.profileId, "Fixture Employee");
  assert.notEqual(first.profileId, "Employee");
  assert.equal(first.identityReads, 4);

  const mapping = toPlain(h.documents.get("accessProfileIdentities/employees_fixture-auth-uid-001"));
  assert.equal(mapping.sourceCollection, "employees");
  assert.equal(mapping.sourceUid, claims.user_id);
  assert.equal(mapping.profileId, first.profileId);
  assert.equal(mapping.createdByGateway, true);

  const second = await h.adapters.resolveAccessProfile({ FIREBASE_PROJECT_ID: project }, claims, session);
  assert.equal(second.profileId, first.profileId);
  assert.equal(h.creates, 1);
  assert.equal(second.identityReads, 4);
});

test("no active record matching the selected authority creates no opaque profile mapping", async () => {
  const h = fixture({ employee: {
    uid: "fixture-auth-uid-001",
    status: "Inactive",
    roles: ["Employee"]
  } });
  const result = await h.adapters.resolveAccessProfile(
    { FIREBASE_PROJECT_ID: project },
    { user_id: "fixture-auth-uid-001", email: "fixture.employee@example.invalid" },
    { authorityRole: "Employee" }
  );
  assert.equal(result, null);
  assert.equal(h.creates, 0);
  assert.equal(h.documents.has("accessProfileIdentities/employees_fixture-auth-uid-001"), false);
});

test("ambiguous simultaneous member and employee authority records fail closed without creating a profile mapping", async () => {
  const h = fixture({
    member: { uid: "fixture-auth-uid-001", status: "Active", roles: ["Employee"] },
    employee: { uid: "fixture-auth-uid-001", status: "Active", roles: ["Employee"] }
  });
  const result = await h.adapters.resolveAccessProfile(
    { FIREBASE_PROJECT_ID: project },
    { user_id: "fixture-auth-uid-001", email: "fixture.employee@example.invalid" },
    { authorityRole: "Employee" }
  );
  assert.equal(result, null);
  assert.equal(h.creates, 0);
});
