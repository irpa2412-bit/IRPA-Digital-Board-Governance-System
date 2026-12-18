export function selectAdministratorProfile(clientProfile, gatewayProfile) {
  if (clientProfile?.active === true) return clientProfile;
  if (gatewayProfile?.active === true) return gatewayProfile;
  return null;
}

export async function resolveAdministratorProfile(uid, getDirectProfile, resolveGatewayContext) {
  if (!uid) return null;
  let directProfile = null;
  try {
    directProfile = await getDirectProfile(uid);
  } catch {
    // A direct Firestore read can fail because of transient availability,
    // quota, or client-rule differences. The Gateway remains authoritative.
  }
  if (directProfile?.active === true) return directProfile;

  // A missing/inactive direct document must not short-circuit an active
  // UID-verified Administrator profile held by the server-side registry.
  // Non-administrators remain denied because the Gateway returns no active
  // administrator profile for their authenticated UID.
  try {
    const context = await resolveGatewayContext();
    if (String(context?.uid || "") !== String(uid)) return null;
    return selectAdministratorProfile(null, context?.administrator);
  } catch {
    return null;
  }
}
