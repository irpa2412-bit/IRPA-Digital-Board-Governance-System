export function authorizeIdentityReconciliation({ authenticated, adminAllowed }) {
  if (!authenticated) return { allowed: false, status: 401, error: "Firebase authentication is required." };
  if (!adminAllowed) return { allowed: false, status: 403, error: "Only an active IRPA Administrator may reconcile registered identity UIDs." };
  return { allowed: true, status: 200 };
}

export function classifyRegisteredIdentityRecord({ email, existingUid, authUsers = [] }) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const uid = String(existingUid || "").trim();
  if (uid) {
    const byUid = authUsers.find(user => String(user?.uid || "") === uid);
    if (!byUid) return { status: "conflicting", reason: "Existing UID was not found in Firebase Authentication; UID preserved." };
    const authEmail = String(byUid.email || "").trim().toLowerCase();
    if (!normalizedEmail || authEmail !== normalizedEmail) {
      return { status: "conflicting", reason: "Existing UID email does not exactly match the register email; UID preserved." };
    }
    return { status: "already-assigned", uid, reason: "Existing UID matches the exact normalized email; no change made." };
  }
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    return { status: "unresolved", reason: "Missing or invalid register email; no UID assigned." };
  }
  const matches = authUsers.filter(user => String(user?.email || "").trim().toLowerCase() === normalizedEmail);
  if (matches.length !== 1) {
    return { status: matches.length > 1 ? "conflicting" : "unresolved", reason: matches.length > 1 ? "Multiple Firebase Authentication accounts match this email; no UID assigned." : "No existing Firebase Authentication account matches this exact email; no UID assigned." };
  }
  return { status: "assigned", uid: String(matches[0].uid), reason: "Assigned the unique existing Firebase Authentication UID for the exact normalized email." };
}

export function summarizeIdentityReconciliation(results = []) {
  return results.reduce((summary, item) => {
    summary.total++;
    if (item.status === "assigned") summary.assigned++;
    else if (item.status === "already-assigned") summary.alreadyAssigned++;
    else if (item.status === "unresolved") summary.unresolved++;
    else if (item.status === "conflicting") summary.conflicting++;
    else summary.errors++;
    return summary;
  }, { total: 0, assigned: 0, alreadyAssigned: 0, unresolved: 0, conflicting: 0, errors: 0 });
}


export function classifyStaffPaymentIdentity({ employeeUid, employeeEmail, employeeNumber, employees = [] }) {
  const existingUid = String(employeeUid || "").trim();
  const email = String(employeeEmail || "").trim().toLowerCase();
  const number = String(employeeNumber || "").trim().toLowerCase();
  let matches = [];
  if (email) matches = employees.filter(record => String(record?.email || "").trim().toLowerCase() === email);
  else if (number) matches = employees.filter(record => String(record?.employeeNumber || record?.employmentNumber || "").trim().toLowerCase() === number);
  else if (existingUid) {
    const uidMatches = employees.filter(record => String(record?.uid || "").trim() === existingUid);
    if (uidMatches.length === 1) return { status: "already-assigned", uid: existingUid, employee: uidMatches[0], reason: "Existing payment UID matches one authoritative employee register entry; no change made." };
    return { status: "conflicting", reason: uidMatches.length > 1 ? "Existing payment UID matches multiple employee register entries; UID preserved." : "Existing payment UID is not present in the authoritative employee register; UID preserved." };
  } else return { status: "unresolved", reason: "Staff payment has no employee email, employment number or UID; no UID assigned." };
  if (matches.length !== 1) return { status: matches.length > 1 ? "conflicting" : "unresolved", reason: matches.length > 1 ? "Multiple employee register entries match the payment identity; no UID assigned." : "No exact employee register match for the payment identity; no UID assigned." };
  const employee = matches[0];
  const registerNumber = String(employee?.employeeNumber || employee?.employmentNumber || "").trim();
  const registerEmail = String(employee?.email || "").trim().toLowerCase();
  if (number && registerNumber.toLowerCase() !== number) return { status: "conflicting", reason: "Payment employment number does not match the exact employee register entry; UID preserved." };
  if (email && registerEmail !== email) return { status: "conflicting", reason: "Payment email does not match the exact employee register entry; UID preserved." };
  const registerUid = String(employee?.uid || "").trim();
  if (!registerUid) return { status: "unresolved", reason: "The matching employee register entry has no verified Firebase Authentication UID; no UID assigned." };
  if (existingUid && existingUid !== registerUid) return { status: "conflicting", reason: "Existing payment UID differs from the authoritative employee register UID; existing UID preserved." };
  if (existingUid === registerUid) return { status: "already-assigned", uid: registerUid, employee, reason: "Payment UID matches the authoritative employee register UID; no change made." };
  return { status: "assigned", uid: registerUid, employee, reason: "Assigned the authoritative employee register UID using an exact email or employment-number match." };
}
