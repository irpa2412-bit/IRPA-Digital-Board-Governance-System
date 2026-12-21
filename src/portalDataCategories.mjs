export const PORTAL_DATA_TYPE_LABELS = {
  governance: "Governance and Board records",
  finance: "Finance, payments and accounting",
  procurement: "Procurement and supplier records",
  personnel: "Staff and membership records",
  invitations: "Invitation and onboarding records",
  signatures: "Signing and approval records",
  system: "System and security records",
  documents: "Documents, correspondence and files",
  operations: "Field operations and programme records",
  other: "Other portal records"
};

const PORTAL_DATA_TYPE_RULES = [
  [/\b(auditors?|security|system settings|administrator|administrative profiles|settings portal|settings|it operations|department portal builder)\b/i, "system"],
  [/\b(procurement|supplier|vendor)\b/i, "procurement"],
  [/\b(finance|accounting|employee payments)\b/i, "finance"],
  [/\b(documents?|archive registry|downloads|communication|media|policies|policy|strategic plans?)\b/i, "documents"],
  [/\b(signatures?|signing|authorizations?|authorisations?|approvals?)\b/i, "signatures"],
  [/\b(invitations?|induction)\b/i, "invitations"],
  [/\b(members?|personnel|employees?|human resources|hr)\b/i, "personnel"],
  [/\b(meetings?|resolutions?|voting|decisions?|actions?|boards?|governance|oversight|reports?|audit trail|risk register|role descriptions|job descriptions?)\b/i, "governance"],
  [/\b(grants?|funding opportunities|programmes?|projects?|gis|rangeland|livestock|field operations|operations|environment|outreach|community|research)\b/i, "operations"]
];

export function portalDataCategoryFor(portal) {
  const name = String(portal || "").trim();
  return PORTAL_DATA_TYPE_RULES.find(([pattern]) => pattern.test(name))?.[1] || "other";
}
