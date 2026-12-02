const assert = require("node:assert/strict");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

const projectId = "demo-irpa-dgbs";
process.env.WORKSPACE_SEARCH_CURSOR_SECRET = "emulator-only-workspace-search-cursor-secret";
const app = initializeApp({ projectId });
const db = getFirestore(app);
const { resolveActiveAuthorities, searchWorkspaceIndex } = require("./workspaceSearch")._test;

function authorityId(role) {
  return "IRPA-AUTH-" + String(role).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}
async function addProjection(uid, role, id, title, snippet, route) {
  const selectedAuthority = authorityId(role);
  await db.collection("workspaceSearchIndex").doc(uid).collection("authorities").doc(selectedAuthority)
    .collection("entries").doc(id).set({
      principalUid: uid,
      authorityId: selectedAuthority,
      approvedForSearch: true,
      resultType: "document",
      title,
      approvedSnippet: snippet,
      route,
      searchTokens: ["gis", "field", "document"],
      updatedAt: new Date()
    });
}

const profiles = [
  { uid: "ed-uid", role: "Executive Director", collection: "employees" },
  { uid: "secretary-uid", role: "Board Secretary", collection: "employees" },
  { uid: "board-uid", role: "Board Member", collection: "members" },
  { uid: "gis-officer-uid", role: "GIS Officer", collection: "employees" },
  { uid: "gis-specialist-uid", role: "GIS Specialist", collection: "employees" },
  { uid: "gis-technician-uid", role: "GIS Technician", collection: "employees" },
  { uid: "oversight-uid", role: "Director of Internal Oversight", collection: "employees" },
  { uid: "admin-uid", role: "Administrator", collection: "adminProfiles" }
];

async function seedProfiles() {
  for (const profile of profiles) {
    const data = profile.collection === "adminProfiles"
      ? { active: true, status: "Active" }
      : { status: "Active", role: profile.role };
    await db.collection(profile.collection).doc(profile.uid).set(data);
    await addProjection(profile.uid, profile.role, "allowed", "Allowed " + profile.role + " result", "Approved " + profile.role + " snippet", "/documents/allowed");
  }
  await addProjection("gis-technician-uid", "Executive Director", "secret", "GIS Technician secret title", "Restricted confidential snippet", "/finance/payroll/secret");
  const techPath = db.collection("workspaceSearchIndex").doc("gis-technician-uid").collection("authorities").doc(authorityId("GIS Technician")).collection("entries");
  await techPath.doc("unsafe-route").set({ principalUid: "gis-technician-uid", authorityId: authorityId("GIS Technician"), approvedForSearch: true, resultType: "document", title: "Unsafe route", approvedSnippet: "Synthetic test", route: "//external.example", searchTokens: ["gis", "field"] });
  await techPath.doc("wrong-principal").set({ principalUid: "another-uid", authorityId: authorityId("GIS Technician"), approvedForSearch: true, resultType: "document", title: "Wrong principal", approvedSnippet: "Synthetic test", route: "/documents/wrong", searchTokens: ["gis", "field"] });
  await db.collection("employees").doc("revoked-uid").set({ status: "Revoked", role: "GIS Officer" });
  await db.collection("employees").doc("status-missing-uid").set({ role: "GIS Officer" });
  await db.collection("employees").doc("email-only-record").set({ status: "Active", role: "GIS Officer", email: "same@example.invalid" });
  await db.collection("employees").doc("switch-uid").set({
    status: "Active", roles: ["GIS Officer", "GIS Technician"]
  });
  await addProjection("switch-uid", "GIS Officer", "officer-only", "GIS Officer assignment", "Officer-only snippet", "/gis/assignments");
}

async function cleanup() {
  const roots = ["workspaceSearchIndex", "members", "employees", "adminProfiles"];
  for (const root of roots) await db.recursiveDelete(db.collection(root));
}

(async () => {
  try {
    await cleanup();
    await seedProfiles();

    for (const profile of profiles) {
      const authorities = await resolveActiveAuthorities(db, profile.uid);
      const active = authorities.find(item => item.role === profile.role);
      assert.ok(active, profile.role + " must resolve from its active institutional register");
      const response = await searchWorkspaceIndex({
        store: db, uid: profile.uid, authorityId: active.authorityId, query: "GIS field"
      });
      assert.equal(response.results.length, 1, profile.role + " sees only its own principal-scoped projection and approved safe routes");
      const rendered = JSON.stringify(response);
      assert.ok(rendered.includes("Allowed " + profile.role + " result"));
      assert.ok(!rendered.includes("GIS Technician secret title"));
      assert.ok(!rendered.includes("Restricted confidential snippet"));
      assert.ok(!rendered.includes("/finance/payroll/secret"));
    }

    await assert.rejects(
      searchWorkspaceIndex({ store: db, uid: "no-authority-uid", authorityId: authorityId("Employee"), query: "GIS field" }),
      error => error.code === "permission-denied"
    );
    await assert.rejects(
      searchWorkspaceIndex({ store: db, uid: "no-authority-uid", authorityId: authorityId("Employee"), query: "x" }),
      error => error.code === "permission-denied",
      "authority validation must run even when the query has no searchable tokens"
    );
    assert.deepEqual(await resolveActiveAuthorities(db, "revoked-uid"), [], "revoked register entries must not grant authority");
    assert.deepEqual(await resolveActiveAuthorities(db, "status-missing-uid"), [], "records without an explicit active status must be denied");
    assert.deepEqual(await resolveActiveAuthorities(db, "email-only-uid", { email: "same@example.invalid" }), [], "email-only matching must not attach another UID's register record");
    assert.deepEqual(
      await resolveActiveAuthorities(db, "no-authority-uid", { irpaRoles: ["GIS Officer"], admin: true }),
      [],
      "stale custom claims must not restore authority without an active UID-linked register"
    );

    const officerAuthorities = await resolveActiveAuthorities(db, "switch-uid");
    const technician = officerAuthorities.find(item => item.role === "GIS Technician");
    const switched = await searchWorkspaceIndex({
      store: db, uid: "switch-uid", authorityId: technician.authorityId, query: "GIS field"
    });
    assert.equal(switched.results.length, 0, "switching authority must not retain results from the previous authority");

    const edAuthority = (await resolveActiveAuthorities(db, "ed-uid")).find(item => item.role === "Executive Director");
    for (let index = 0; index < 26; index += 1) {
      await addProjection("ed-uid", "Executive Director", "page-" + String(index).padStart(2, "0"),
        "GIS page result " + index, "Page snippet " + index, "/gis/page/" + index);
    }
    const first = await searchWorkspaceIndex({ store: db, uid: "ed-uid", authorityId: edAuthority.authorityId, query: "GIS field", pageSize: 25 });
    assert.equal(first.results.length, 25);
    assert.equal(first.hasMore, true);
    assert.ok(first.nextCursor);
    const second = await searchWorkspaceIndex({ store: db, uid: "ed-uid", authorityId: edAuthority.authorityId, query: "GIS field", cursor: first.nextCursor, pageSize: 25 });
    assert.equal(second.results.length, 2);
    await assert.rejects(
      searchWorkspaceIndex({ store: db, uid: "secretary-uid", authorityId: authorityId("Board Secretary"), query: "GIS field", cursor: first.nextCursor }),
      error => error.code === "invalid-argument"
    );
    const tamperedCursor = first.nextCursor.slice(0, -1) + (first.nextCursor.endsWith("a") ? "b" : "a");
    await assert.rejects(
      searchWorkspaceIndex({ store: db, uid: "ed-uid", authorityId: edAuthority.authorityId, query: "GIS field", cursor: tamperedCursor }),
      error => error.code === "invalid-argument"
    );

    process.stdout.write("PASS: eight registered profiles are principal-scoped; revoked, status-missing and email-only identities are denied; unsafe routes and cross-principal projections are excluded; authority switching and cursor scope are enforced.\n");
  } finally {
    await cleanup();
    await deleteApp(app);
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
