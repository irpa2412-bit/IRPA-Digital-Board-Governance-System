const assert = require("node:assert/strict");
const { before, after, beforeEach, test } = require("node:test");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} = require("@firebase/rules-unit-testing");

let testEnv;
const projectId = process.env.GCLOUD_PROJECT || "irpa-digital-board-governance";

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: require("node:fs").readFileSync("firestore.rules", "utf8") }
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc("adminProfiles/admin-user").set({ active: true, email: "admin@example.test" });
    await db.doc("members/member-user").set({
      uid: "member-user",
      email: "member@example.test",
      status: "Active",
      role: "Board Member"
    });
    await db.doc("members/reviewer-user").set({
      uid: "reviewer-user",
      email: "reviewer@example.test",
      status: "Active",
      role: "Director Outreach"
    });
    await db.doc("members/finance-user").set({
      uid: "finance-user",
      email: "finance@example.test",
      status: "Active",
      role: "Finance Manager"
    });
    await db.doc("adminProfiles/other-user").set({ active: false });
    await db.doc("financeTransactions/tx-1").set({
      title: "Controlled transaction",
      status: "Approved",
      amount: 1000,
      currency: "TZS",
      referenceNumber: "IRPA-FIN-2026-00001"
    });
    await db.doc("audit/audit-1").set({
      action: "TEST",
      actorUid: "admin-user"
    });
    await db.doc("systemSettings/actualDataAccess").set({
      enabled: true,
      status: "OPEN",
      finalTestsAttested: true
    });
  });
});


test("member and employee records grant non-ongoing Meeting Portal access regardless of status; ongoing meetings remain participant-only", async () => {
  await testEnv.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await db.doc("members/inactive-member").set({uid:"inactive-member",status:"Suspended"});
    await db.doc("employees/former-employee").set({uid:"former-employee",status:"Former"});
    await db.doc("meetings/scheduled-meeting").set({meetingCategory:"GENERAL",status:"Scheduled",initiatorUid:"other-user"});
    await db.doc("meetings/ongoing-meeting").set({meetingCategory:"GENERAL",status:"In Progress",initiatorUid:"other-user",participantUids:["invited-user"]});
  });
  const member=testEnv.authenticatedContext("inactive-member",{email:"inactive@example.test"}).firestore();
  const employee=testEnv.authenticatedContext("former-employee",{email:"former@example.test"}).firestore();
  await assertSucceeds(member.doc("meetings/scheduled-meeting").get());
  await assertSucceeds(employee.doc("meetings/scheduled-meeting").get());
  await assertFails(member.doc("meetings/ongoing-meeting").get());
  const invited=testEnv.authenticatedContext("invited-user",{email:"invited@example.test"}).firestore();
  await assertSucceeds(invited.doc("meetings/ongoing-meeting").get());
});

test("members can maintain ordinary profile fields but cannot self-assign institutional authority", async () => {
  const uid = "profile-editor-with-invitation";
  const email = "profile-editor-with-invitation@example.test";
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("members/" + uid).set({
      uid, email, status: "Active", role: "Member", roles: ["Member"],
      assignedRoles: ["Member"], selectedRoles: ["Member"],
      roleAssignments: [], permissions: [], grantedClaims: [],
      memberType: "Governance Member", invitationId: "TEST-INVITATION-ID"
    });
  });

  const memberDb = testEnv.authenticatedContext(uid, { email }).firestore();
  const profile = memberDb.doc("members/" + uid);
  await assertSucceeds(profile.update({ name: "Updated member name" }));
  await assertSucceeds(profile.update({ phone: "+255700000000" }));
  await assertSucceeds(profile.update({ address: "Longido, Arusha" }));
  await assertSucceeds(profile.update({ biography: "Updated member biography" }));
  await assertFails(profile.update({ gender: "Other" }));
  await assertFails(profile.update({ nationality: "Other" }));

  for (const [field,value] of [
    ["role","Executive Director"],
    ["roles",["Executive Director"]],
    ["assignedRoles",["Executive Director"]],
    ["selectedRoles",["Executive Director"]],
    ["roleAssignments",[{ role:"Executive Director" }]],
    ["permissions",["admin"]],
    ["grantedClaims",["admin"]],
    ["status","Inactive"],
    ["memberType","Administrator"],
    ["invitationId","REPLACED-INVITATION-ID"],
    ["accountActivated",true],
    ["registrationStatus","Activated"],
    ["activatedAt",new Date("2026-11-27T07:00:00.000Z")]
  ]) {
    try { await assertFails(profile.update({ [field]: value })); }
    catch (error) { throw new Error(`Member self-update unexpectedly allowed protected field ${field}: ${error.message}`); }
  }

  const adminDb = testEnv.authenticatedContext("admin-user", {
    email: "admin@example.test"
  }).firestore();
  await assertSucceeds(adminDb.doc("members/" + uid).update({
    role: "Finance Manager",
    roles: ["Finance Manager"],
    assignedRoles: ["Finance Manager"],
    selectedRoles: ["Finance Manager"]
  }));
  const saved = await adminDb.doc("members/" + uid).get();
  assert.equal(saved.data().role, "Finance Manager");
  assert.deepEqual(saved.data().roles, ["Finance Manager"]);
  assert.deepEqual(saved.data().assignedRoles, ["Finance Manager"]);
  assert.deepEqual(saved.data().selectedRoles, ["Finance Manager"]);
});

test("employees can maintain name and phone but cannot self-change employment authority", async () => {
  const uid="employee-profile-editor",email="employee-profile-editor@example.test";
  await testEnv.withSecurityRulesDisabled(async context=>{
    await context.firestore().doc("employees/"+uid).set({
      uid,email,status:"Active",role:"Programme Officer",department:"Programmes",unit:"Rangeland",
      employmentType:"Full-time",startDate:"2025-01-01",invitationId:"EMP-INV-1"
    });
  });
  const db=testEnv.authenticatedContext(uid,{email}).firestore();
  const profile=db.doc("employees/"+uid);
  await assertSucceeds(profile.update({name:"Updated employee name"}));
  await assertSucceeds(profile.update({phone:"+255700000001"}));
  for(const [field,value] of [
    ["role","Executive Director"],["department","Finance"],["unit","Board Office"],
    ["employmentType","Contract"],["status","Inactive"],["startDate","2026-01-01"],
    ["invitationId","REPLACED"],["email","attacker@example.test"],["uid","attacker"]
  ]) await assertFails(profile.update({[field]:value}));
});

test("member invitation activation remains limited to activation fields", async () => {
  const uid = "member-activation";
  const email = "activation@example.test";
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc("invitations/INV-ACTIVATION").set({
      email, status: "Invitation Requested", role: "Member", memberType: "Governance Member"
    });
    await db.doc("members/" + uid).set({
      uid, email, status: "Pending", role: "Member", memberType: "Governance Member",
      invitationId: "INV-ACTIVATION", accountActivated: false, registrationStatus: "Pending"
    });
  });
  const memberDb = testEnv.authenticatedContext(uid, { email }).firestore();
  await assertSucceeds(memberDb.doc("members/" + uid).update({
    accountActivated: true, registrationStatus: "Activated",
    registrationEmailStatus: "Completed", activatedAt: new Date("2026-11-27T07:00:00.000Z")
  }));
  await assertFails(memberDb.doc("members/" + uid).update({
    role: "Executive Director", registrationStatus: "Activated"
  }));
});

test("member can create and update only the explicit Signature Profile fields", async () => {
  const uid = "member-user";
  const email = "member@example.test";
  const memberDb = testEnv.authenticatedContext(uid, { email }).firestore();
  const profileRef = memberDb.doc("signatureProfiles/" + uid);
  const profile = {
    uid,
    email,
    displayName: "IRPA Test Signer",
    initials: "ITS",
    method: "Upload",
    pathwayVersion: "IRPA-SIGNATURE-PATHWAY-V3",
    driveSignatureFolderId: "test-drive-folder",
    driveSignatureFolderName: "IRPA Signature Profile",
    driveSignatureFolderPath: "IRPA/Signature Profiles/member-user",
    driveSignatureFolderUid: uid,
    completedDocumentsFolderId: "test-completed-folder",
    completedDocumentsFolderLink: "https://drive.example.test/completed",
    completedDocumentsFolderPath: "IRPA/Completed Documents/member-user",
    signaturePath: "signatureProfiles/member-user/signature-test.png",
    signatureUrl: "data:image/png;base64,aGVsbG8=",
    signatureDriveUrl: "https://drive.example.test/signature-test",
    signatureSha256: "a".repeat(64),
    initialsPath: null,
    initialsUrl: null,
    initialsDriveUrl: null,
    initialsSha256: null,
    status: "Active",
    adoptionDate: new Date("2026-11-27T07:00:00.000Z"),
    updatedAt: new Date("2026-11-27T07:00:00.000Z")
  };

  // This mirrors saveMySignatureProfile(): setDoc(profileRef, payload, {merge:true}).
  await assertSucceeds(profileRef.set(profile, { merge: true }));

  // Existing legacy metadata must survive a merge-style specimen replacement.
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("signatureProfiles/" + uid).update({
      legacyMigrationMarker: "preserve-existing-record"
    });
  });
  await assertSucceeds(profileRef.set({
    ...profile,
    signatureUrl: "data:image/png;base64,dXBkYXRlZA==",
    signatureSha256: "b".repeat(64),
    updatedAt: new Date("2026-11-27T07:01:00.000Z")
  }, { merge: true }));
  const saved = await profileRef.get();
  assert.equal(saved.data().signatureSha256, "b".repeat(64));
  assert.equal(saved.data().legacyMigrationMarker, "preserve-existing-record");

  // The Signature Profile owner can still revoke their own signing profile.
  await assertSucceeds(profileRef.update({
    status: "Revoked",
    revokedAt: new Date("2026-11-27T07:02:00.000Z"),
    revokedByUid: uid,
    revokedByEmail: email,
    revocationReason: "User-initiated signature application revocation"
  }));

  for (const field of ["role","roles","assignedRoles","selectedRoles","permissions","grantedClaims"]) {
    await assertFails(profileRef.update({
      [field]: field === "role" ? "Executive Director" : ["Executive Director"]
    }));
  }
  await assertFails(profileRef.set({
    ...profile,
    roles: ["Executive Director"]
  }, { merge: true }));

  const adminDb = testEnv.authenticatedContext("admin-user", {
    email: "admin@example.test"
  }).firestore();
  await assertFails(adminDb.doc("signatureProfiles/" + uid).update({
    roles: ["Administrator"]
  }));
});


function lifecycleDocument(overrides = {}) {
  return {
    documentId: "LIFE-test-1",
    reference: "IRPA-DOC-2026-TEST0001",
    title: "Controlled test document",
    fileName: "test.pdf",
    fileId: "drive-file-1",
    storageProvider: "Google Drive",
    fileSize: 4,
    sha256: "a".repeat(64),
    ownerUid: "member-user",
    ownerType: "MEMBER",
    uploadedByUid: "member-user",
    department: "Governance",
    unit: "Governance Unit",
    documentType: "Other",
    archiveCategory: "Administrative Documents",
    classification: "Internal",
    accessPolicy: "IRPA_INTERNAL",
    authorizedUids: ["member-user"],
    authorizedRoles: [],
    authorizedDepartments: [],
    status: "WORKING",
    authorizationStatus: "AUTHORIZED",
    signatureStatus: "NOT_SENT",
    postSignatureStatus: "NOT_STARTED",
    finalArchiveStatus: "NOT_ARCHIVED",
    version: "1.0",
    archivePath: "IRPA Governance System/Document Lifecycle/01-Working Documents",
    uploadedAt: "2026-10-09T08:00:00.000Z",
    createdAt: "2026-10-09T08:00:00.000Z",
    updatedAt: "2026-10-09T08:00:00.000Z",
    recordOrigin: "PRODUCTION",
    ...overrides
  };
}

test("actual operational writes fail closed when the access setting is absent", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("systemSettings/actualDataAccess").delete();
  });
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertFails(db.doc("donorFunders/no-gate-setting").set({
    name: "Funder",
    recordType: "DONOR_FUNDER_REGISTRY",
    status: "Prospect"
  }));
});

test("signature portal trial envelopes and events remain writable while actual data access is closed", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("systemSettings/actualDataAccess").set({
      enabled: false,
      status: "CLOSED",
      finalTestsAttested: false
    });
  });
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  const trialEnvelope = {
    envelopeReference: "IRPA-ENV-TRIAL-001",
    title: "Trial signature envelope",
    documentId: "LIFE-trial-signature",
    senderUid: "member-user",
    ownerUid: "member-user",
    recordOrigin: "TRIAL",
    trialData: true,
    isTrial: true,
    status: "Draft",
    signingMode: "Sequential",
    participantUids: ["member-user"],
    actionUids: [],
    recipients: []
  };
  await assertSucceeds(db.doc("signatureEnvelopes/TRIAL-ENV-001").set(trialEnvelope));
  await assertSucceeds(db.doc("signatureEvents/TRIAL-EVENT-001").set({
    envelopeId: "TRIAL-ENV-001",
    event: "Trial envelope created",
    actorUid: "member-user",
    recordOrigin: "TRIAL",
    trialData: true,
    isTrial: true
  }));
  await assertFails(db.doc("signatureEnvelopes/ACTUAL-ENV-001").set({
    ...trialEnvelope,
    envelopeReference: "IRPA-ENV-ACTUAL-001",
    recordOrigin: "PRODUCTION",
    trialData: false,
    isTrial: false
  }));
});

test("actual operational writes stay closed without the final-test attestation", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("systemSettings/actualDataAccess").set({
      enabled: true,
      status: "OPEN",
      finalTestsAttested: false
    });
  });
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertFails(db.doc("donorFunders/unattested-actual").set({
    name: "Funder",
    recordType: "DONOR_FUNDER_REGISTRY",
    status: "Prospect"
  }));
});

test("actual operational writes are denied while the administrator gate is closed", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("systemSettings/actualDataAccess").set({enabled:false,status:"CLOSED"});
  });
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertFails(db.doc("donorFunders/actual-denied").set({
    name: "Actual Funder",
    recordType: "DONOR_FUNDER_REGISTRY",
    status: "Prospect"
  }));
});

test("trial-marked operational writes remain available while actual access is closed", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("systemSettings/actualDataAccess").set({enabled:false,status:"CLOSED"});
  });
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertSucceeds(db.doc("donorFunders/trial-funder").set({
    name: "Trial Funder",
    recordType: "DONOR_FUNDER_REGISTRY",
    status: "Prospect",
    workflowStage: "Draft",
    approvalStatus: "Draft",
    createdByUid: "finance-user",
    initiatorUid: "finance-user",
    recordOrigin: "TRIAL",
    trialData: true,
    isTrial: true
  }));
});

test("administrator cannot bypass the attested gate by directly editing its system setting", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("systemSettings/actualDataAccess").set({enabled:false,status:"CLOSED"});
  });
  const db = testEnv.authenticatedContext("admin-user", {
    email: "admin@example.test"
  }).firestore();
  await assertFails(db.doc("systemSettings/actualDataAccess").update({enabled:true,status:"OPEN"}));
});

test("active document owner can create a valid internal lifecycle record", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertSucceeds(db.doc("documents/LIFE-test-1").set(lifecycleDocument()));
});

test("document lifecycle creation denies restricted uploads without explicit role", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("documents/LIFE-restricted").set(lifecycleDocument({
    documentId: "LIFE-restricted",
    classification: "Restricted",
    accessPolicy: "CONTROLLED"
  })));
});

test("document lifecycle category permissions deny governance members finance records", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("documents/LIFE-finance-denied").set(lifecycleDocument({
    documentId: "LIFE-finance-denied",
    archiveCategory: "Finance Documents",
    department: "Governance"
  })));
});

test("finance role can create a finance lifecycle record", async () => {
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertSucceeds(db.doc("documents/LIFE-finance-approved").set(lifecycleDocument({
    documentId: "LIFE-finance-approved",
    reference: "IRPA-DOC-2026-FIN00001",
    ownerUid: "finance-user",
    uploadedByUid: "finance-user",
    authorizedUids: ["finance-user"],
    ownerType: "MEMBER",
    archiveCategory: "Finance Documents",
    department: "Finance & Administration"
  })));
});

test("document owner can advance working document to pending signature", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
  });
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertSucceeds(db.doc("documents/LIFE-test-1").update({
    status: "PENDING_SIGNATURE",
    signatureStatus: "PENDING",
    signatureRequestedAt: "2026-10-09T08:10:00.000Z",
    signatureRequestedByUid: "member-user",
    updatedAt: "2026-10-09T08:10:00.000Z"
  }));
});

test("document owner cannot mark a pending document signed without a completed linked envelope", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument({
      status: "PENDING_SIGNATURE",
      signatureStatus: "PENDING"
    }));
  });
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("documents/LIFE-test-1").update({
    status: "SIGNED",
    signatureStatus: "COMPLETED",
    signatureEnvelopeId: "missing-envelope",
    signedAt: "2026-10-09T08:10:00.000Z",
    signedByUid: "member-user",
    updatedAt: "2026-10-09T08:10:00.000Z"
  }));
});

test("document lifecycle sharing is additive and cannot rewrite integrity fields", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
  });
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertSucceeds(db.doc("documents/LIFE-test-1").update({
    authorizedUids: ["member-user", "finance-user"],
    updatedAt: "2026-10-09T08:10:00.000Z"
  }));
  await assertFails(db.doc("documents/LIFE-test-1").update({
    sha256: "b".repeat(64)
  }));
});

test("unauthenticated users cannot read finance transactions", async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(db.doc("financeTransactions/tx-1").get());
});

test("ordinary governance members cannot read finance transactions", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("financeTransactions/tx-1").get());
});

test("server-controlled finance role can read finance transactions", async () => {
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertSucceeds(db.doc("financeTransactions/tx-1").get());
});

test("finance role cannot overwrite a generated financial reference", async () => {
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertFails(db.doc("financeTransactions/tx-1").update({
    referenceNumber: "IRPA-FIN-2026-99999"
  }));
});

test("inactive administrator profile does not grant administrator access", async () => {
  const db = testEnv.authenticatedContext("other-user", {
    email: "other@example.test"
  }).firestore();
  await assertFails(db.doc("adminProfiles/admin-user").get());
});

test("authenticated users may append audit records but cannot modify them", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertSucceeds(db.doc("audit/audit-new").set({
    action: "TEST_APPEND",
    actorUid: "member-user"
  }));
  await assertFails(db.doc("audit/audit-1").update({ action: "TAMPERED" }));
});

test("active finance role can create a finance transaction without client-supplied reference", async () => {
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertSucceeds(db.doc("financeTransactions/tx-new").set({
    title: "New transaction",
    status: "Draft",
    amount: 500,
    currency: "TZS"
  }));
});


test("finance role can read and create donor registry records", async () => {
  const db = testEnv.authenticatedContext("finance-user", {
    email: "finance@example.test",
    irpaRoles: ["Finance Manager"]
  }).firestore();
  await assertSucceeds(db.doc("donorFunders/donor-1").set({
    name: "Example Funder",
    recordType: "DONOR_FUNDER_REGISTRY",
    status: "Prospect",
    workflowStage: "Draft",
    approvalStatus: "Draft",
    createdByUid: "finance-user",
    initiatorUid: "finance-user"
  }));
  await assertSucceeds(db.doc("donorFunders/donor-1").get());
});

test("ordinary governance members cannot write donor registry or reporting obligations", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("donorFunders/donor-2").set({
    name: "Blocked Funder",
    recordType: "DONOR_FUNDER_REGISTRY"
  }));
  await assertFails(db.doc("grantReportingObligations/obligation-1").set({
    donorId: "donor-1",
    dueDate: "2026-12-31",
    recordType: "GRANT_REPORTING_OBLIGATION"
  }));
});

test("document lifecycle records cannot be deleted by an ordinary owner", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
  });
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("documents/LIFE-test-1").delete());
});


test("working-to-signature transition cannot write later-stage archive fields", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
  });
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("documents/LIFE-test-1").update({
    status: "PENDING_SIGNATURE",
    signatureStatus: "PENDING",
    signatureRequestedAt: "2026-10-09T08:10:00.000Z",
    signatureRequestedByUid: "member-user",
    signedArchiveFileId: "forged-later-stage-file",
    updatedAt: "2026-10-09T08:10:00.000Z"
  }));
});


test("non-administrator cannot create a TRIAL lifecycle record in production Firestore", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  await assertFails(db.doc("documents/LIFE-trial-denied").set(lifecycleDocument({
    documentId: "LIFE-trial-denied",
    recordOrigin: "TRIAL"
  })));
});



test("controlled documents accept the supported MIME types", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();

  const types = [
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.oasis.opendocument.text",
    "application/vnd.oasis.opendocument.spreadsheet",
    "application/vnd.oasis.opendocument.presentation",
    "application/rtf", "text/plain", "text/csv",
    "text/tab-separated-values", "text/markdown", "text/html",
    "application/xhtml+xml", "application/epub+zip", "application/json",
    "application/xml", "text/xml", "image/png", "image/jpeg",
    "image/webp", "image/svg+xml"
  ];

  for (let i = 0; i < types.length; i++) {
    await assertSucceeds(db.doc(`documents/mime-allowed-${i}`).set({
      uploadedByUid: "member-user",
      status: "Draft",
      authorizationStatus: "Draft",
      authorizedUids: ["member-user"],
      recordOrigin: "PRODUCTION",
      fileName: `test-file-${i}`,
      contentType: types[i]
    }));
  }
});

test("controlled documents reject unsupported MIME types", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();

  await assertFails(db.doc("documents/mime-rejected").set({
    uploadedByUid: "member-user",
    status: "Draft",
    authorizationStatus: "Draft",
    authorizedUids: ["member-user"],
    recordOrigin: "PRODUCTION",
    fileName: "unsupported.bin",
    contentType: "application/octet-stream"
  }));
});

test("controlled documents retain uploader and authorization restrictions", async () => {
  const db = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();

  const valid = {
    status: "Draft",
    authorizationStatus: "Draft",
    authorizedUids: ["member-user"],
    recordOrigin: "PRODUCTION",
    fileName: "document.pdf",
    contentType: "application/pdf"
  };

  await assertFails(db.doc("documents/wrong-uploader").set({
    ...valid, uploadedByUid: "another-user"
  }));

  await assertFails(db.doc("documents/missing-authorization").set({
    ...valid, uploadedByUid: "member-user", authorizedUids: []
  }));
});


function translationRequest(overrides = {}) {
  return {
    requestType: "DOCUMENT_TRANSLATION",
    documentId: "LIFE-test-1",
    documentReference: "IRPA-DOC-2026-TEST0001",
    documentTitle: "Controlled test document",
    documentFileId: "drive-file-1",
    documentFileName: "test.txt",
    documentContentType: "text/plain",
    documentSha256: "a".repeat(64),
    documentOwnerUid: "member-user",
    requestedByUid: "member-user",
    sourceLanguage: "en",
    targetLanguage: "maa",
    targetLanguageLabel: "Maa (dictionary-assisted; human review)",
    requestNotes: "Non-confidential translation smoke test",
    documentClassification: "Internal",
    documentStage: "WORKING",
    status: "REQUESTED",
    dictionaryAssistRequested: true,
    humanReviewRequired: true,
    contentTransferAuthorized: false,
    restrictedTransferAuthorized: false,
    contentTransferred: false,
    requestOrigin: "Documents Portal",
    createdAt: "2026-10-10T06:00:00.000Z",
    updatedAt: "2026-10-10T06:00:00.000Z",
    ...overrides
  };
}

test("document owner can submit and retrieve their own translation request status", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
  });
  const ownerDb = testEnv.authenticatedContext("member-user", {email:"member@example.test"}).firestore();
  await assertSucceeds(ownerDb.doc("documentTranslationRequests/translation-test-1").set(translationRequest()));
  const snapshot = await assertSucceeds(ownerDb.doc("documentTranslationRequests/translation-test-1").get());
  assert.equal(snapshot.data().status, "REQUESTED");
  const unrelatedDb = testEnv.authenticatedContext("finance-user", {email:"finance@example.test"}).firestore();
  await assertFails(unrelatedDb.doc("documentTranslationRequests/translation-test-1").get());
});

test("document owner can request translation into every supported target language", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
  });
  const db=testEnv.authenticatedContext("member-user",{email:"member@example.test"}).firestore();
  const targets=["en","sw","maa","fr","es","pt","ar","hi","zh","de","it","ja"];
  for(const targetLanguage of targets){
    await assertSucceeds(db.doc("documentTranslationRequests/language-"+targetLanguage).set(translationRequest({
      targetLanguage,targetLanguageLabel:targetLanguage,requestNotes:"Cross-language coverage test"
    })));
  }
});

test("document owner can explicitly transfer content and save a translation draft but cannot approve it", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
    await context.firestore().doc("documentTranslationRequests/translation-test-2").set(translationRequest());
  });
  const ownerDb = testEnv.authenticatedContext("member-user", {email:"member@example.test"}).firestore();
  await assertSucceeds(ownerDb.doc("documentTranslationRequests/translation-test-2").update({
    status:"IN_REVIEW",contentTransferAuthorized:true,contentTransferred:true,translationStartedAt:"2026-10-10T06:05:00.000Z",
    sourceLanguageResolved:"en-TZ",translationDraftText:"Ashe. Enkare is sidai.",
    translationProvider:"IRPA Maa Dictionary · provisional glossary",sourceTextSha256:"b".repeat(64),
    extractedCharacterCount:35,translationChunks:1,translationCoverage:"partial",dictionaryMatchedTerms:3,
    updatedAt:"2026-10-10T06:05:00.000Z"
  }));
  await assertFails(ownerDb.doc("documentTranslationRequests/translation-test-2").update({
    status:"COMPLETED",translatedText:"Ashe. Enkare is sidai.",
    translationReviewedByUid:"member-user",reviewNotes:"Approved",completedAt:"2026-10-10T06:06:00.000Z",
    updatedAt:"2026-10-10T06:06:00.000Z"
  }));
});

test("Confidential document owner cannot transfer content directly without reviewer authority", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument({classification:"Confidential",accessPolicy:"CONTROLLED"}));
    await context.firestore().doc("documentTranslationRequests/translation-sensitive").set(translationRequest({documentClassification:"Confidential"}));
  });
  const ownerDb=testEnv.authenticatedContext("member-user",{email:"member@example.test"}).firestore();
  await assertFails(ownerDb.doc("documentTranslationRequests/translation-sensitive").update({
    status:"IN_REVIEW",contentTransferAuthorized:true,contentTransferred:false,
    translationStartedAt:"2026-10-10T06:08:00.000Z",updatedAt:"2026-10-10T06:08:00.000Z"
  }));
});

test("Maa translation cannot be completed without an identified speaker review", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await context.firestore().doc("documents/LIFE-test-1").set(lifecycleDocument());
    await context.firestore().doc("documentTranslationRequests/translation-test-3").set(translationRequest({
      status:"IN_REVIEW",contentTransferAuthorized:true,contentTransferred:true,translationDraftText:"Ashe. Enkare is sidai."
    }));
  });
  const reviewerDb = testEnv.authenticatedContext("reviewer-user", {email:"reviewer@example.test"}).firestore();
  await assertFails(reviewerDb.doc("documentTranslationRequests/translation-test-3").update({
    status:"COMPLETED",translatedText:"Ashe. Enkare is sidai.",translationDraftText:"",
    translationReviewedByUid:"reviewer-user",reviewNotes:"Reviewed",translationReviewedAt:"2026-10-10T06:10:00.000Z",
    completedAt:"2026-10-10T06:10:00.000Z",updatedAt:"2026-10-10T06:10:00.000Z"
  }));
  await assertSucceeds(reviewerDb.doc("documentTranslationRequests/translation-test-3").update({
    status:"COMPLETED",translatedText:"Ashe. Enkare is sidai.",translationDraftText:"",
    translationReviewedByUid:"reviewer-user",reviewNotes:"Reviewed with local speaker; corrected spelling and usage.",
    maaSpeakerReview:{speakerName:"Test Maa Speaker",dialect:"Kisonko / Ilkisonko",reviewNotes:"Checked spelling and usage.",verifiedByUid:"reviewer-user",verifiedAt:"2026-10-10T06:10:00.000Z"},
    translationReviewedAt:"2026-10-10T06:10:00.000Z",
    completedAt:"2026-10-10T06:10:00.000Z",updatedAt:"2026-10-10T06:10:00.000Z"
  }));
  await testEnv.withSecurityRulesDisabled(async context=>{
    await context.firestore().doc("documents/LIFE-translation-output").set(lifecycleDocument({documentId:"LIFE-translation-output",reference:"IRPA-DOC-2026-TRANSLATED",fileName:"IRPA-Translation-TEST-MAA.txt",fileId:"drive-translation-file",ownerUid:"member-user",uploadedByUid:"member-user",authorizedUids:["member-user"]}));
  });
  const ownerDb=testEnv.authenticatedContext("member-user",{email:"member@example.test"}).firestore();
  await assertSucceeds(ownerDb.doc("documentTranslationRequests/translation-test-3").update({translatedFileId:"drive-translation-file",translatedDocumentId:"LIFE-translation-output",translationOutputFileName:"IRPA-Translation-TEST-MAA.txt",updatedAt:"2026-10-10T06:11:00.000Z"}));
});


test("translation derivative can be created by source owner with exactly inherited access controls", async () => {
  const source=lifecycleDocument({
    classification:"Confidential",accessPolicy:"CONTROLLED",archiveCategory:"Governance Documents",
    documentType:"Governance",authorizedUids:["member-user","board-member-2"],
    authorizedRoles:["Board Member","Executive Director"],authorizedDepartments:["Governance","Board Secretariat"]
  });
  await testEnv.withSecurityRulesDisabled(async context=>{
    await context.firestore().doc("documents/LIFE-source-governance").set({...source,documentId:"LIFE-source-governance",ownerUid:"member-user",uploadedByUid:"member-user"});
  });
  const ownerDb=testEnv.authenticatedContext("member-user",{email:"member@example.test"}).firestore();
  const derivative=lifecycleDocument({
    documentId:"LIFE-translated-governance",reference:"IRPA-DOC-2026-TRANSLATED01",
    title:"Translated governance document",fileName:"translated.txt",fileId:"drive-translated-file",
    ownerUid:"member-user",uploadedByUid:"member-user",ownerType:"MEMBER",
    classification:"Confidential",accessPolicy:"CONTROLLED",archiveCategory:"Governance Documents",
    documentType:"Governance",authorizedUids:["member-user","board-member-2"],
    authorizedRoles:["Board Member","Executive Director"],authorizedDepartments:["Governance","Board Secretariat"],
    parentDocumentId:"LIFE-source-governance",translationDerivative:true,
    inheritedAccessFromDocumentId:"LIFE-source-governance"
  });
  await assertSucceeds(ownerDb.doc("documents/LIFE-translated-governance").set(derivative));
});

test("translation derivative creation is denied if access is broader than the source", async () => {
  const source=lifecycleDocument({
    classification:"Confidential",accessPolicy:"CONTROLLED",archiveCategory:"Governance Documents",
    documentType:"Governance",authorizedUids:["member-user"],
    authorizedRoles:["Board Secretary"],authorizedDepartments:["Governance"]
  });
  await testEnv.withSecurityRulesDisabled(async context=>{
    await context.firestore().doc("documents/LIFE-source-restricted").set({...source,documentId:"LIFE-source-restricted",ownerUid:"member-user",uploadedByUid:"member-user"});
  });
  const ownerDb=testEnv.authenticatedContext("member-user",{email:"member@example.test"}).firestore();
  const derivative=lifecycleDocument({
    documentId:"LIFE-translated-broader",reference:"IRPA-DOC-2026-TRANSLATED02",
    title:"Translated governance document",fileName:"translated.txt",fileId:"drive-translated-file-2",
    ownerUid:"member-user",uploadedByUid:"member-user",ownerType:"MEMBER",
    classification:"Internal",accessPolicy:"IRPA_INTERNAL",archiveCategory:"Administrative Documents",
    documentType:"Other",authorizedUids:["member-user","finance-user"],
    authorizedRoles:["Board Secretary","Finance Manager"],authorizedDepartments:["Governance","Finance"],
    parentDocumentId:"LIFE-source-restricted",translationDerivative:true,
    inheritedAccessFromDocumentId:"LIFE-source-restricted"
  });
  await assertFails(ownerDb.doc("documents/LIFE-translated-broader").set(derivative));
});


test("controlled-document register accepts explicitly trial-marked uploads without bypassing actual-data gate", () => {
  const rules = require("node:fs").readFileSync("firestore.rules", "utf8");
  const helperStart = rules.indexOf("function controlledDocumentCreateAllowed()");
  const helperEnd = rules.indexOf("function controlledDocumentReadAllowed()", helperStart);
  const helper = rules.slice(helperStart, helperEnd);
  assert.ok(helper.includes("trialDataRecord(request.resource.data)"));
  assert.ok(helper.includes("uploadedByUid"));
  assert.ok(helper.includes("authorizedUids"));
  assert.ok(rules.includes('match /documents/{id}{allow read:if admin()||controlledDocumentReadAllowed();allow create:if (admin()||controlledDocumentCreateAllowed()||documentLifecycleCreateAllowed(id)||documentLifecycleDerivativeCreateAllowed(id))&&actualCreateAllowed();'));
  assert.ok(rules.includes("function actualCreateAllowed(){return actualDataAccessOpen()||trialDataRecord(request.resource.data); }") || rules.includes("function actualCreateAllowed(){return actualDataAccessOpen()||trialDataRecord(request.resource.data);}"));
});


test("initial Signature Portal envelope association is owner-bound, draft-only, and preserves the actual-data gate", () => {
  const rules = require("node:fs").readFileSync("firestore.rules", "utf8");
  const start = rules.indexOf("function signatureDocumentInitialEnvelopeLink(documentId)");
  const end = rules.indexOf("function signatureDocumentWorkflowUpdate()", start);
  const helper = rules.slice(start, end);
  assert.ok(start >= 0, "initial envelope-link helper must exist");
  assert.ok(helper.includes('get("ownerUid","")==request.auth.uid'));
  assert.ok(helper.includes('get("senderUid","")==request.auth.uid'));
  assert.ok(helper.includes('get("documentId","")==documentId'));
  assert.ok(helper.includes('get("status","")=="Draft"'));
  assert.ok(helper.includes('request.resource.data.signatureOwnerUid==request.auth.uid'));
  assert.ok(helper.includes('affectedKeys().hasOnly(["signatureEnvelopeId","signatureReference","signatureStatus","signatureOwnerUid","workflowOwnerSectionSaved","authorizationRequestId","authorizationReference","updatedAt"])'));
  assert.ok(rules.includes("signatureDocumentInitialEnvelopeLink(id)||signatureDocumentWorkflowUpdate()"));
  assert.ok(rules.includes("&&actualUpdateAllowed()"), "actual-data access gate must remain mandatory");
});


test("controlled document reads remain limited to authorized users and named owners", () => {
  const rules = require("node:fs").readFileSync("firestore.rules", "utf8");
  const start = rules.indexOf("function controlledDocumentReadAllowed()");
  const end = rules.indexOf("function documentLifecycleIdentity()", start);
  const helper = rules.slice(start, end);
  assert.ok(helper.includes("authorizationUser()"));
  assert.ok(helper.includes('resource.data.get("authorizedUids",[])'));
  assert.ok(helper.includes('resource.data.get("uploadedByUid","")==request.auth.uid'));
  assert.ok(helper.includes('resource.data.get("ownerUid","")==request.auth.uid'));
  assert.ok(helper.includes('resource.data.get("signatureOwnerUid","")==request.auth.uid'));
  assert.ok(helper.includes("signedIn()"));
});

function grantAssistantDocument(overrides = {}) {
  return {
    title: "IRPA funding concept note",
    format: "Concept note",
    tone: "Professional and persuasive",
    length: "Detailed",
    instructions: "Prepare a concept note for rangeland restoration.",
    context: "Longido District, Tanzania.",
    draft: "Draft document content.",
    createdByUid: "member-user",
    createdByEmail: "member@example.test",
    createdAt: new Date("2026-10-16T10:00:00.000Z"),
    updatedAt: new Date("2026-10-16T10:00:00.000Z"),
    recordOrigin: "PRODUCTION",
    ...overrides
  };
}

test("Grant AI document history is private to the authenticated owner", async () => {
  const ownerDb = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();
  const otherDb = testEnv.authenticatedContext("reviewer-user", {
    email: "reviewer@example.test"
  }).firestore();

  await assertSucceeds(ownerDb.doc("grantAssistantDocuments/owned-draft").set(grantAssistantDocument()));
  await assertSucceeds(ownerDb.doc("grantAssistantDocuments/owned-draft").get());
  await assertFails(otherDb.doc("grantAssistantDocuments/owned-draft").get());
  await assertFails(otherDb.doc("grantAssistantDocuments/owned-draft").update({ draft: "Unauthorized edit" }));
});

test("Grant AI document owner can save edits but cannot transfer ownership or rewrite creation time", async () => {
  const ownerDb = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();

  await assertSucceeds(ownerDb.doc("grantAssistantDocuments/editable-draft").set(grantAssistantDocument()));
  await assertSucceeds(ownerDb.doc("grantAssistantDocuments/editable-draft").update({
    draft: "Revised draft content.",
    updatedAt: new Date("2026-10-16T11:00:00.000Z")
  }));
  await assertFails(ownerDb.doc("grantAssistantDocuments/editable-draft").update({
    createdByUid: "reviewer-user"
  }));
  await assertFails(ownerDb.doc("grantAssistantDocuments/editable-draft").update({
    createdAt: new Date("2026-10-16T12:00:00.000Z")
  }));
});

test("Grant AI document deletion is denied even to the record owner", async () => {
  const ownerDb = testEnv.authenticatedContext("member-user", {
    email: "member@example.test"
  }).firestore();

  await assertSucceeds(ownerDb.doc("grantAssistantDocuments/nondeletable-draft").set(grantAssistantDocument()));
  await assertFails(ownerDb.doc("grantAssistantDocuments/nondeletable-draft").delete());
});



test("DFA may create draft journals but all approval transitions require the audited ED Worker route", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    await db.doc("employees/dfa-user").set({
      uid:"dfa-user",status:"Active",employmentStatus:"Active",role:"Employee",
      currentAppointment:{title:"Director of Finance and Administration",current:true,effectiveFrom:"2025-01-01"}
    });
    await db.doc("employees/ed-user").set({
      uid:"ed-user",status:"Active",employmentStatus:"Active",role:"Employee",
      currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2025-01-01"}
    });
    await db.doc("employees/board-secretary-user").set({
      uid:"board-secretary-user",status:"Active",employmentStatus:"Active",role:"Employee",
      currentAppointment:{title:"Board Secretary",current:true,effectiveFrom:"2025-01-01"}
    });
    await db.doc("financeGrants/grant-1").set({title:"Controlled grant",status:"Active",amount:1000});
  });

  const dfa=testEnv.authenticatedContext("dfa-user",{email:"dfa@example.test"}).firestore();
  const ed=testEnv.authenticatedContext("ed-user",{email:"ed@example.test"}).firestore();
  const board=testEnv.authenticatedContext("board-secretary-user",{email:"board@example.test"}).firestore();
  const unauthorised=testEnv.authenticatedContext("ordinary-user",{email:"ordinary@example.test"}).firestore();

  await assertSucceeds(dfa.doc("financeGrants/grant-1").get());
  await assertSucceeds(dfa.doc("donorFunders/dfa-donor").set({name:"DFA Test Funder",recordType:"DONOR_FUNDER_REGISTRY",status:"Prospect",workflowStage:"Draft",approvalStatus:"Draft",createdByUid:"dfa-user",initiatorUid:"dfa-user"}));
  await assertSucceeds(dfa.doc("grantReportingObligations/dfa-obligation").set({donorId:"dfa-donor",dueDate:"2027-01-31",recordType:"GRANT_REPORTING_OBLIGATION",status:"Draft",workflowStage:"Draft",approvalStatus:"Draft",createdByUid:"dfa-user",initiatorUid:"dfa-user"}));
  await assertSucceeds(dfa.doc("financeChartOfAccounts/dfa-account").set({code:"5199",name:"DFA Test Expense",type:"Expense",normal:"Debit",status:"Draft",workflowStage:"Draft",approvalStatus:"Draft",createdByUid:"dfa-user",initiatorUid:"dfa-user"}));
  await assertSucceeds(dfa.doc("financeJournalBatches/dfa-journal").set({
    reference:"IRPA-JRN-TEST-001",createdByUid:"dfa-user",initiatorUid:"dfa-user",date:"2026-12-19",
    lines:[{accountCode:"5199",debit:100,credit:0},{accountCode:"4100",debit:0,credit:100}],
    totalDebit:100,totalCredit:100,status:"Draft",workflowStage:"Draft",postingStatus:"Unposted"
  }));
  await assertFails(dfa.doc("financeJournalBatches/dfa-journal").update({
    status:"Submitted for Approval",workflowStage:"Submitted for Approval",submittedByUid:"dfa-user"
  }));
  await assertFails(dfa.doc("financeJournalBatches/dfa-journal").update({
    status:"Approved",workflowStage:"Approved",approvedByUid:"dfa-user"
  }));
  await assertSucceeds(ed.doc("financeJournalBatches/dfa-journal").get());
  await assertFails(ed.doc("financeJournalBatches/dfa-journal").update({
    status:"Approved",workflowStage:"Approved",approvedByUid:"ed-user",approvedBy:"ed-user"
  }));
  await assertFails(board.doc("financeGrants/grant-1").get());
  await assertFails(board.doc("donorFunders/dfa-donor").get());
  await assertFails(unauthorised.doc("financeGrants/grant-1").get());
  await assertFails(unauthorised.doc("financeChartOfAccounts/dfa-account").get());
});

test("Finance funding, commitments and grants deny unauthorised and direct DFA approval updates while permitting ED Worker Admin SDK decisions", async () => {
  const cases = [
    { collection: "financeFunding", id: "funding-worker-gate" },
    { collection: "financeCommitments", id: "commitment-worker-gate" },
    { collection: "financeGrants", id: "grant-worker-gate" }
  ];
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc("members/dfa-finance-gate").set({
      uid: "dfa-finance-gate", status: "Active",
      department: "Finance & Administration", unit: "Finance Unit",
      role: "Director Finance and Administration"
    });
    for (const item of cases) {
      await db.doc(item.collection + "/" + item.id).set({
        recordOrigin: "PRODUCTION", status: "Draft", approvalStatus: "Draft",
        workflowStage: "Draft", createdByUid: "dfa-finance-gate", initiatorUid: "dfa-finance-gate"
      });
    }
  });
  const unauthorised = testEnv.authenticatedContext("unassigned-finance-user").firestore();
  const dfa = testEnv.authenticatedContext("dfa-finance-gate").firestore();
  for (const item of cases) {
    const path = item.collection + "/" + item.id;
    await assertFails(unauthorised.doc(path).update({ description: "Unauthorised change" }));
    await assertFails(dfa.doc(path).update({
      status: "Approved", approvalStatus: "Approved", workflowStage: "Approved",
      approvedByUid: "dfa-finance-gate"
    }));
    // The Finance Worker uses Admin SDK after ED/delegation and SoD checks.
    // Disabled rules model that privileged server write, not a client grant.
    await testEnv.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc(path).update({
        status: "Approved", approvalStatus: "Approved", workflowStage: "Approved",
        approvedByUid: "ed-worker", approvalRoute: "/api/finance/approval"
      });
      const saved = await db.doc(path).get();
      assert.equal(saved.data().status, "Approved", item.collection + " ED Worker status");
      assert.equal(saved.data().approvedByUid, "ed-worker", item.collection + " ED Worker identity");
      assert.equal(saved.data().approvalRoute, "/api/finance/approval", item.collection + " route marker");
    });
  }
});
test("Finance approvals across all registers are blocked for direct Firestore clients", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    const draft={recordOrigin:"PRODUCTION",status:"Draft",workflowStage:"Draft",approvalStatus:"Draft",createdByUid:"dfa-user",initiatorUid:"dfa-user"};
    for (const collection of ["financeTransactions","financeBudgets","financeFunding","financeGrants","financeCommitments","financePeriods","financeApprovals","financeReports","financeReconciliations","financeChartOfAccounts","donorFunders","grantReportingObligations"]) {
      await db.doc(collection+"/worker-only").set({...draft,reference:"TEST-"+collection});
    }
    await db.doc("documents/cash-receipt-worker-only").set({documentType:"CASH_RECEIPT",docType:"CASH_RECEIPT",status:"Draft",workflowStage:"Draft",createdByUid:"dfa-user",initiatorUid:"dfa-user"});
  });
  const dfa=testEnv.authenticatedContext("dfa-user",{email:"dfa@example.test"}).firestore();
  for (const collection of ["financeTransactions","financeBudgets","financeFunding","financeGrants","financeCommitments","financePeriods","financeApprovals","financeReports","financeReconciliations","financeChartOfAccounts","donorFunders","grantReportingObligations"]) {
    await assertFails(dfa.doc(collection+"/worker-only").update({status:"Approved",workflowStage:"Approved",approvalStatus:"Approved"}));
  }
  await assertFails(dfa.doc("documents/cash-receipt-worker-only").update({status:"Authorized",workflowStage:"Authorized"}));
});

test("legacy journal with only submittedByUid can be safely attributed to that same initiator",async()=>{
 await testEnv.withSecurityRulesDisabled(async context=>{
   const db=context.firestore();
  await db.doc("employees/dfa-user").set({uid:"dfa-user",status:"Active",employmentStatus:"Active",role:"Employee",currentAppointment:{title:"Director of Finance and Administration",current:true,effectiveFrom:"2025-01-01"}});
  await db.doc("financeJournalBatches/legacy-attribution").set({
   reference:"IRPA-JRN-LEGACY-001",submittedByUid:"dfa-user",date:"2025-10-01",description:"Legacy journal",
   lines:[{accountCode:"5199",debit:100,credit:0},{accountCode:"4100",debit:0,credit:100}],
   totalDebit:100,totalCredit:100,status:"Draft",workflowStage:"Draft",postingStatus:"Unposted"
  });
 });
 const dfa=testEnv.authenticatedContext("dfa-user",{email:"dfa@example.test"}).firestore();
 await assertSucceeds(dfa.doc("financeJournalBatches/legacy-attribution").update({createdByUid:"dfa-user",initiatorUid:"dfa-user"}));
 const unassigned=testEnv.authenticatedContext("unassigned-user",{email:"unassigned@example.test"}).firestore();
 await assertFails(unassigned.doc("financeJournalBatches/legacy-attribution").update({createdByUid:"unassigned-user",initiatorUid:"unassigned-user"}));
});


test("Authorization workflow denies unauthorized updates, direct approval-state changes, expired or revoked delegates, and self-approval", async () => {
  const now = Date.now();
  const grant = (employeeUid, status, effectiveToAt) => ({
    employeeUid,
    edUid: "ed-authority",
    grantType: "APPROVER",
    status,
    effectiveFromAt: new Date(now - 86_400_000),
    effectiveToAt,
    portal: "Documents",
    docTypes: ["INVOICE"],
    recordOrigin: "PRODUCTION"
  });
  const action = ({ id, requestedByUid = "initiator-user", approverUid, delegationId, authorityRole = "Delegated Approver", edUid = "ed-authority" }) => ({
    workflowType: "Authorization",
    module: "Authorization & Approvals",
    reference: "IRPA-AUTH-" + id,
    title: "Delegation boundary test",
    requestedByUid,
    requestedByEmail: requestedByUid + "@example.test",
    reviewerUid: "reviewer-user",
    approverUid,
    approverAuthorityRole: authorityRole,
    approverEdUid: edUid,
    approverDelegationId: delegationId,
    approverRuleVersion: 1,
    approverPortal: "Documents",
    approverDocType: "INVOICE",
    implementerUid: null,
    involvedUids: [requestedByUid, "reviewer-user", approverUid],
    workingRelationshipId: null,
    workingRelationshipReference: null,
    status: "Under Review",
    stageIndex: 2,
    recordOrigin: "PRODUCTION"
  });

  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const [uid, role] of [
      ["ed-authority", "Executive Director"],
      ["delegate-valid", "Finance Officer"],
      ["delegate-expired", "Finance Officer"],
      ["delegate-revoked", "Finance Officer"],
      ["initiator-user", "Employee"]
    ]) {
      await db.doc("employees/" + uid).set({
        uid, status: "Active", employmentStatus: "Active", role,
        recordOrigin: "PRODUCTION"
      });
    }
    await db.doc("approverDelegations/valid-grant").set(
      grant("delegate-valid", "ACTIVE", new Date(now + 86_400_000))
    );
    await db.doc("approverDelegations/expired-grant").set(
      grant("delegate-expired", "ACTIVE", new Date(now - 1_000))
    );
    await db.doc("approverDelegations/revoked-grant").set(
      grant("delegate-revoked", "REVOKED", new Date(now + 86_400_000))
    );
    await db.doc("workflowActions/valid-delegate").set(action({
      id: "valid-delegate", approverUid: "delegate-valid", delegationId: "valid-grant"
    }));
    await db.doc("workflowActions/expired-delegate").set(action({
      id: "expired-delegate", approverUid: "delegate-expired", delegationId: "expired-grant"
    }));
    await db.doc("workflowActions/revoked-delegate").set(action({
      id: "revoked-delegate", approverUid: "delegate-revoked", delegationId: "revoked-grant"
    }));
    await db.doc("workflowActions/self-approval").set(action({
      id: "self-approval",
      requestedByUid: "ed-authority",
      approverUid: "ed-authority",
      delegationId: "",
      authorityRole: "Executive Director",
      edUid: "ed-authority"
    }));
  });

  const unauthorised = testEnv.authenticatedContext("unassigned-user").firestore();
  const initiator = testEnv.authenticatedContext("initiator-user").firestore();
  const validDelegate = testEnv.authenticatedContext("delegate-valid").firestore();
  const expiredDelegate = testEnv.authenticatedContext("delegate-expired").firestore();
  const revokedDelegate = testEnv.authenticatedContext("delegate-revoked").firestore();
  const selfApprover = testEnv.authenticatedContext("ed-authority").firestore();
  const approve = { status: "Approved", stageIndex: 3 };

  await assertFails(unauthorised.doc("workflowActions/valid-delegate").update({ title: "Unauthorised edit" }));
  await assertFails(initiator.doc("workflowActions/valid-delegate").update(approve));
  await assertFails(expiredDelegate.doc("workflowActions/expired-delegate").update(approve));
  await assertFails(revokedDelegate.doc("workflowActions/revoked-delegate").update(approve));
  await assertFails(selfApprover.doc("workflowActions/self-approval").update(approve));
  await assertSucceeds(validDelegate.doc("workflowActions/valid-delegate").update(approve));
});


test("Firestore helper scoping preserves every rule function, allow statement and match path", () => {
  const rulesFs = require("node:fs");
  const baseline = require("./fixtures/firestore-rules-scope-baseline.json");
  const hash = value => {
    let state = 14695981039346656037n;
    for (let index = 0; index < value.length; index += 1) {
      state ^= BigInt(value.charCodeAt(index));
      state = (state * 1099511628211n) & ((1n << 64n) - 1n);
    }
    return state.toString(16).padStart(16, "0");
  };
  const extractFunctions = source => {
    const found = [];
    let cursor = 0;
    while ((cursor = source.indexOf("function ", cursor)) >= 0) {
      const match = source.slice(cursor).match(/^function\s+([A-Za-z0-9_]+)\s*\(/);
      if (!match) { cursor += 9; continue; }
      const open = source.indexOf("{", cursor);
      let depth = 0;
      let end = open;
      for (; end < source.length; end += 1) {
        if (source[end] === "{") depth += 1;
        else if (source[end] === "}" && --depth === 0) break;
      }
      found.push({ name: match[1], body: source.slice(open + 1, end) });
      cursor = end + 1;
    }
    return found;
  };
  const extractMatches = source => {
    const found = [];
    const pattern = /\bmatch\s+([^\n]+?)\s*\{(?=\s*(?:allow|match|function))/g;
    let match;
    while ((match = pattern.exec(source))) {
      const open = pattern.lastIndex - 1;
      let depth = 0;
      let end = open;
      for (; end < source.length; end += 1) {
        if (source[end] === "{") depth += 1;
        else if (source[end] === "}" && --depth === 0) break;
      }
      found.push(match[1].trim());
      pattern.lastIndex = open + 1;
    }
    return found;
  };

  for (const [path, expected] of Object.entries(baseline)) {
    const source = rulesFs.readFileSync(path, "utf8");
    const functions = extractFunctions(source);
    const functionInventory = functions
      .map(item => item.name + "\n" + item.body.split("\n").map(line => line.trimStart()).join("\n"))
      .sort()
      .join("\n---\n");
    const allowStatements = (source.match(/\ballow\s+[^;]+;/g) || [])
      .map(item => item.replace(/\s+/g, " "))
      .sort()
      .join("\n");
    const matchInventory = extractMatches(source).sort().join("\n");
    assert.equal(functions.length, expected.functions, path + " function count");
    assert.equal((source.match(/\ballow\s+[^;]+;/g) || []).length, expected.allowStatements, path + " allow statement count");
    assert.equal(extractMatches(source).length, expected.matches, path + " match count");
    assert.equal(hash(functionInventory), expected.functionInventory, path + " function bodies");
    assert.equal(hash(allowStatements), expected.allowInventory, path + " allow matrix");
    assert.equal(hash(matchInventory), expected.matchInventory, path + " match paths");
  }
});


test("active members can read only their own member record; trial profiles cannot read real members", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc("members/reader-user").set({
      uid: "reader-user", status: "Active", email: "reader@example.test",
      recordOrigin: "PRODUCTION", trialData: false, isTrial: false
    });
    await db.doc("members/other-user").set({
      uid: "other-user", status: "Active", email: "other@example.test",
      recordOrigin: "PRODUCTION", trialData: false, isTrial: false
    });
    await db.doc("members/trial-user").set({
      uid: "trial-user", status: "Active", email: "trial@example.test",
      recordOrigin: "TRIAL", trialData: true, isTrial: true
    });
    await db.doc("members/inactive-user").set({
      uid: "inactive-user", status: "Suspended", email: "inactive@example.test",
      recordOrigin: "PRODUCTION", trialData: false, isTrial: false
    });
  });

  const active = testEnv.authenticatedContext("reader-user", { email: "reader@example.test" }).firestore();
  const otherActive = testEnv.authenticatedContext("other-user", { email: "other@example.test" }).firestore();
  const trial = testEnv.authenticatedContext("trial-user", { email: "trial@example.test" }).firestore();
  const unauthorised = testEnv.authenticatedContext("unassigned-user", { email: "unassigned@example.test" }).firestore();
  const unauthenticated = testEnv.unauthenticatedContext().firestore();

  await assertSucceeds(active.doc("members/reader-user").get());
  await assertFails(active.doc("members/other-user").get());
  await assertFails(otherActive.doc("members/reader-user").get());
  await assertFails(trial.doc("members/reader-user").get());
  await assertSucceeds(trial.doc("members/trial-user").get());
  await assertFails(trial.collection("members").get());
  await assertFails(unauthorised.doc("members/reader-user").get());
  await assertFails(unauthorised.collection("members").get());
  await assertFails(unauthenticated.doc("members/reader-user").get());
  await assertFails(testEnv.authenticatedContext("inactive-user", { email: "inactive@example.test" }).firestore().doc("members/inactive-user").get());
});


test("staging_members permits the same authenticated active user's own record only", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc("staging_members/authorized-user").set({
      uid: "authorized-user", status: "Active", email: "authorized@example.test"
    });
    await db.doc("staging_members/other-user").set({
      uid: "other-user", status: "Active", email: "other@example.test"
    });
    await db.doc("members/real-member").set({
      uid: "real-member", status: "Active", email: "real@example.test",
      recordOrigin: "PRODUCTION", trialData: false, isTrial: false
    });
  });
  const claims = { email: "authorized@example.test", user_id: "authorized-user", email_verified: true };
  const authorised = testEnv.authenticatedContext("authorized-user", claims).firestore();
  const other = testEnv.authenticatedContext("other-user", {
    email: "other@example.test", user_id: "other-user", email_verified: true
  }).firestore();
  const trial = testEnv.authenticatedContext("trial-user", {
    email: "trial@example.test", user_id: "trial-user", email_verified: true
  }).firestore();
  const unauthorised = testEnv.authenticatedContext("unassigned-user", {
    email: "unassigned@example.test", user_id: "unassigned-user", email_verified: true
  }).firestore();
  const unauthenticated = testEnv.unauthenticatedContext().firestore();

  await assertSucceeds(authorised.doc("staging_members/authorized-user").get());
  await assertFails(unauthorised.doc("staging_members/authorized-user").get());
  await assertFails(other.doc("staging_members/authorized-user").get());
  await assertFails(trial.doc("members/real-member").get());
  await assertFails(trial.doc("staging_members/authorized-user").get());
  await assertFails(unauthenticated.doc("staging_members/authorized-user").get());
  await assertFails(authorised.doc("staging_members/authorized-user").update({ name: "changed" }));
  await assertFails(authorised.doc("staging_members/new-user").set({ uid: "new-user", status: "Active" }));
  await assertFails(authorised.doc("staging_members/authorized-user").delete());
});
