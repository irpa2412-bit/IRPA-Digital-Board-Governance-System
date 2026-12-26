const admin = require("../functions/node_modules/firebase-admin");

const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "demo-irpa-dgbs";
const email = "irpa-browser-fixture-admin@example.test";
const password = "FixtureOnly-Password-2026!";
const primaryAdminEmail = "irpa-primary-admin-fixture@example.test";
const primaryAdminPassword = "FixtureOnly-Primary-Admin-2026!";
const designatedPrimaryAdminEmail = "irpa2412@gmail.com";
const designatedPrimaryAdminPassword = "FixtureOnly-Designated-Primary-Admin-2026!";

async function main() {
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Refusing to seed the browser fixture unless both Firebase emulators are active.");
  }
  admin.initializeApp({ projectId });
  const auth = admin.auth();
  const db = admin.firestore();
  const user = await auth.createUser({ email, password, emailVerified: true, displayName: "IRPA Browser Fixture Administrator" });
  await db.collection("adminProfiles").doc(user.uid).set({
    uid: user.uid,
    email,
    name: "IRPA Browser Fixture Administrator",
    role: "Administrator",
    active: true,
    status: "active",
    createdAt: new Date().toISOString(),
    fixtureOnly: true
  });
  const primaryAdmin = await auth.createUser({ email: primaryAdminEmail, password: primaryAdminPassword, emailVerified: true, displayName: "IRPA Primary Administrator Claim Fixture" });
  await auth.setCustomUserClaims(primaryAdmin.uid, { admin: true });
  // Exact designated email is safe here because both Auth and Firestore emulators
  // are mandatory above. The stale non-authority claim reproduces the refresh
  // timeout condition without creating any production account or record.
  const designatedPrimaryAdmin = await auth.createUser({
    email: designatedPrimaryAdminEmail,
    password: designatedPrimaryAdminPassword,
    emailVerified: true,
    displayName: "IRPA Designated Primary Administrator Fixture"
  });
  await auth.setCustomUserClaims(designatedPrimaryAdmin.uid, {
    admin: true,
    irpaRoles: ["Authenticated User"]
  });
  const createMemberFixture = async ({ email: fixtureEmail, displayName, roles, employeeRoles = [], boardPosition, administrator = false }) => {
    const fixturePassword = "FixtureOnly-Authority-2026!";
    const fixtureUser = await auth.createUser({ email: fixtureEmail, password: fixturePassword, emailVerified: true, displayName });
    const member = {
      uid: fixtureUser.uid,
      email: fixtureEmail,
      name: displayName,
      status: "Active",
      registrationStatus: "Activated",
      fixtureOnly: true
    };
    if (Array.isArray(roles) && roles.length) {
      member.roles = roles;
      member.role = roles[0];
    }
    if (boardPosition) member.boardPosition = boardPosition;
    await db.collection("members").doc(fixtureUser.uid).set(member);
    if (Array.isArray(employeeRoles) && employeeRoles.length) {
      await db.collection("employees").doc(fixtureUser.uid).set({
        uid: fixtureUser.uid,
        email: fixtureEmail,
        name: displayName,
        status: "Active",
        employmentStatus: "Active",
        registrationStatus: "Activated",
        role: employeeRoles[0],
        roles: employeeRoles,
        department: "Executive Office",
        fixtureOnly: true
      });
    }
    if (administrator) {
      await db.collection("adminProfiles").doc(fixtureUser.uid).set({
        uid: fixtureUser.uid,
        email: fixtureEmail,
        name: displayName,
        role: "Administrator",
        active: true,
        status: "active",
        fixtureOnly: true
      });
    }
    return { email: fixtureEmail, password: fixturePassword, uid: fixtureUser.uid };
  };

  const boardFixture = await createMemberFixture({
    email: "irpa-startup-board@example.test",
    displayName: "IRPA Startup Board Member Fixture",
    roles: ["Board Member"],
    boardPosition: "Board Member"
  });
  await createMemberFixture({
    email: "irpa-startup-director@example.test",
    displayName: "IRPA Startup Director Fixture",
    roles: ["Executive Director"],
    employeeRoles: ["Executive Director"]
  });
  const staffFixture = await createMemberFixture({
    email: "irpa-startup-staff@example.test",
    displayName: "IRPA Startup Staff Fixture",
    roles: ["Programme Officer"],
    employeeRoles: ["Programme Officer"]
  });
  await createMemberFixture({
    email: "irpa-startup-finance-director@example.test",
    displayName: "IRPA Startup Finance Director Fixture",
    roles: ["Director Finance & Administration"],
    employeeRoles: ["Director Finance & Administration"]
  });
  await createMemberFixture({
    email: "irpa-startup-no-role@example.test",
    displayName: "IRPA Startup No-Role Fixture",
    roles: []
  });

  await createMemberFixture({
    email: "irpa-browser-fixture-two-role@example.test",
    displayName: "IRPA Two-Role Authority Fixture",
    roles: ["Board Secretary"],
    employeeRoles: ["Executive Director"],
    boardPosition: "Board Secretary"
  });
  await createMemberFixture({
    email: "irpa-browser-fixture-multi-role@example.test",
    displayName: "IRPA Multi-Role Administrator Fixture",
    roles: ["Board Secretary"],
    employeeRoles: ["Executive Director"],
    boardPosition: "Board Secretary",
    administrator: true
  });
  await createMemberFixture({
    email: "irpa-browser-fixture-one-role@example.test",
    displayName: "IRPA One-Role Authority Fixture",
    roles: ["Executive Director"]
  });
  await createMemberFixture({
    email: "irpa-browser-fixture-no-role@example.test",
    displayName: "IRPA No-Role Meeting Access Fixture",
    roles: []
  });


  // Exhaustive fixtures for every role literal declared in the application role matrices.
  const visualAuditRoles = ["Accountant","Board Secretary","Communication & Media","Communication and Media","Communications & Media","Communications & Media Officer","Communications Manager","Communications Officer","Communications and Media","Community Development Director","Director Community Development","Director Environment","Director Field Operations","Director Finance & Administration","Director Finance and Administration","Director Human Resources","Director Internal Oversight","Director Livestock","Director Operations","Director Outreach","Director Research","Director of Finance and Administration","Director, Research, Statistics and Knowledge","Environment Director","Environment Officer","Executive Director","Field Assistant","Finance Manager","Finance Officer","Finance Personnel","GIS Officer","GIS Specialist","GIS Technician","HR Manager","IT Specialist","Information Technology Officer","Internal Oversight Director","Livestock Director","Media Manager","Media Officer","Monitoring & Evaluation Officer","Outreach Director","Procurement Manager","Procurement Officer","Procurement Team Member","Project Officer","Public Relations Officer","Rangeland Officer","Research Directorate Director","Research Manager","Research Officer","Research, Statistics & Knowledge Officer","Secretary to the Board"];
  for (const role of visualAuditRoles) {
    const slug = role.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    await createMemberFixture({
      email: "irpa-visual-role-" + slug + "@example.test",
      displayName: "IRPA Visual Audit " + role + " Fixture",
      roles: [role],
      employeeRoles: [role],
      ...(role === "Board Secretary" ? { boardPosition: "Board Secretary" } : {})
    });
  }

  await db.collection("administrativeProfiles").doc("fixture-employee-" + staffFixture.uid).set({
    recordType: "EMPLOYEE",
    subjectRecordId: staffFixture.uid,
    subjectUid: staffFixture.uid,
    uid: staffFixture.uid,
    subjectEmail: staffFixture.email,
    particulars: "IRPA Startup Staff Fixture",
    fixtureOnly: true
  });
  await db.collection("administrativeProfiles").doc("fixture-board-" + boardFixture.uid).set({
    recordType: "BOARD_MEMBER",
    subjectRecordId: boardFixture.uid,
    subjectUid: boardFixture.uid,
    uid: boardFixture.uid,
    subjectEmail: boardFixture.email,
    particulars: "IRPA Startup Board Member Fixture",
    fixtureOnly: true
  });

  process.stdout.write("Seeded isolated Firebase Emulator two-role, multi-role administrator, one-role and no-role browser fixtures plus employee and board administrative-profile fixtures.\\n");
  await db.terminate();
  await admin.app().delete();
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
