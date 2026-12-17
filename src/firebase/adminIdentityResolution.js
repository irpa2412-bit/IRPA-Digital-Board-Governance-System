export function selectAdministratorProfile(clientProfile, gatewayProfile) {
  if (clientProfile?.active === true) return clientProfile;
  if (gatewayProfile?.active === true) return gatewayProfile;
  return null;
}
