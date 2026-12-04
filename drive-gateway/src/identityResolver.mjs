const active = value => ["active","activated"].includes(String(value || "").trim().toLowerCase());

export function isActivePersonalSignatureProfile(profile) {
  if (!profile) return false;
  const fields = profile.fields || profile;
  return (
    active(fields.status?.stringValue ?? fields.status) ||
    active(fields.registrationStatus?.stringValue ?? fields.registrationStatus) ||
    (fields.active?.booleanValue ?? fields.active) === true ||
    (fields.accountActivated?.booleanValue ?? fields.accountActivated) === true
  ) && (fields.accountActivated?.booleanValue ?? fields.accountActivated) !== false;
}

export async function resolveActivatedIdentity({
  env,
  claims,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getInstitutionalProfileForUser,
  getFirestoreDocumentsByEmail
}) {
  const uid = String(claims?.user_id || claims?.uid || "").trim();
  if (!uid) throw Object.assign(new Error("Authenticated user UID is required."), { status: 401, code: "TOKEN_INVALID" });
  const adminToken = await getFirestoreAdminAccessToken(env);
  const [adminRecord, institutional] = await Promise.all([
    getFirestoreDocument(env, "adminProfiles/" + uid, adminToken),
    getInstitutionalProfileForUser(env, claims, adminToken)
  ]);
  let personalProfile = await getFirestoreDocument(env, "signatureProfiles/" + uid, adminToken);
  if (!personalProfile && claims?.email) {
    const matches = await getFirestoreDocumentsByEmail(env, "signatureProfiles", claims.email, adminToken);
    personalProfile = matches[0] || null;
  }
  const adminActive = adminRecord?.fields?.active?.booleanValue === true;
  const member = institutional?.memberRecord || null;
  const employee = institutional?.employeeRecord || null;
  const memberActivated = Boolean(member && (
    [member.fields?.registrationStatus?.stringValue, member.fields?.status?.stringValue]
      .some(value => ["active", "activated"].includes(String(value || "").trim().toLowerCase())) ||
    member.fields?.accountActivated?.booleanValue === true
  ));
  const employeeActive = Boolean(employee && (
    [employee.fields?.registrationStatus?.stringValue, employee.fields?.status?.stringValue, employee.fields?.employmentStatus?.stringValue]
      .some(value => ["active", "activated"].includes(String(value || "").trim().toLowerCase()))
  ) && employee.fields?.accountActivated?.booleanValue !== false);
  const personalActive = isActivePersonalSignatureProfile(personalProfile);
  return {
    uid, adminRecord, memberRecord: member, employeeRecord: employee, personalProfile,
    adminActive, memberActivated, employeeActive, personalActive,
    activated: adminActive || memberActivated || employeeActive || personalActive
  };
}
