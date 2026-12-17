export function selectAdministratorProfile(clientProfile, gatewayProfile) {
  if (clientProfile?.active === true) return clientProfile;
  if (gatewayProfile?.active === true) return gatewayProfile;
  return null;
}

export async function resolveAdministratorProfile(uid, getDirectProfile, resolveGatewayContext) {
  if (!uid) return null;
  try {
    // A missing direct profile is a normal non-Administrator result. Only an
    // actual lookup failure warrants the server-side fallback.
    return selectAdministratorProfile(await getDirectProfile(uid), null);
  } catch {
    try {
      const context = await resolveGatewayContext();
      if (String(context?.uid || "") !== String(uid)) return null;
      return selectAdministratorProfile(null, context?.administrator);
    } catch {
      return null;
    }
  }
}
