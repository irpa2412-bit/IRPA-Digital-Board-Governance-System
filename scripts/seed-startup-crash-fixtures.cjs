const admin = require("../functions/node_modules/firebase-admin");

const fixtures = [
  {key:"board-member",email:"irpa-startup-board@example.test",password:"StartupFixture-Board-2026!",name:"Startup Fixture Board Member",collection:"members",record:{role:"Board Member",status:"active",registrationStatus:"activated",memberNumber:"IRPA-MEM-9001"}},
  {key:"director",email:"irpa-startup-director@example.test",password:"StartupFixture-Director-2026!",name:"Startup Fixture Executive Director",collection:"employees",record:{role:"Executive Director",status:"active",employmentStatus:"active",employeeNumber:"IRPA-EMP-9001"}},
  {key:"staff",email:"irpa-startup-staff@example.test",password:"StartupFixture-Staff-2026!",name:"Startup Fixture Programme Officer",collection:"employees",record:{role:"Programme Officer",status:"active",employmentStatus:"active",employeeNumber:"IRPA-EMP-9002"}},
  {key:"no-role",email:"irpa-startup-no-role@example.test",password:"StartupFixture-NoRole-2026!",name:"Startup Fixture No Role"}
];

async function main() {
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Refusing to seed startup fixtures unless both Firebase emulators are active.");
  }
  const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "demo-irpa-dgbs";
  admin.initializeApp({projectId});
  const auth = admin.auth();
  const db = admin.firestore();
  for (const fixture of fixtures) {
    const user = await auth.createUser({
      email: fixture.email,
      password: fixture.password,
      emailVerified: true,
      displayName: fixture.name
    });
    if (fixture.collection) {
      await db.collection(fixture.collection).doc(user.uid).set({
        uid:user.uid,
        email:fixture.email,
        name:fixture.name,
        ...fixture.record,
        fixtureOnly:true
      });
    }
    process.stdout.write(`Seeded isolated ${fixture.key} authentication fixture.\n`);
  }
  await db.terminate();
  await admin.app().delete();
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
