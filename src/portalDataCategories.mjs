export const PORTAL_DATA_TYPE_LABELS = {
  governance: "Governance and Board records",
  finance: "Finance and accounting records",
  procurement: "Procurement and supplier records",
  personnel: "Staff and membership records",
  invitations: "Invitation and onboarding records",
  signatures: "Signing and approval records",
  system: "System and security records",
  documents: "Documents and correspondence",
  operations: "Field operations and programme records",
  other: "Other portal records"
};

const PORTAL_DATA_TYPE_RULES = [
  [/auditor|security|system settings|administrator|administrative profiles|settings portal|it operations|department portal builder/i, "system"],
  [/procurement|supplier|vendor/i, "procurement"],
  [/finance|accounting|employee payments/i, "finance"],
  [/document|archive registry|downloads|communication|media/i, "documents"],
  [/signature|signing|authori[sz]ation|approvals/i, "signatures"],
  [/invitation|induction/i, "invitations"],
  [/member|personnel|employee|human resources|\bhr\b/i, "personnel"],
  [/grant|funding opportunities|programme|project|gis|rangeland|livestock|field operations|operations|environment|outreach|community|research/i, "operations"],
  [/meeting|resolution|voting|decision|action|board|governance|oversight|report|audit trail|risk register|policy|strategic plan|role descriptions|job description/i, "governance"]
];

export function portalDataCategoryFor(portal) {
  const name = String(portal || "").trim();
  return PORTAL_DATA_TYPE_RULES.find(([pattern]) => pattern.test(name))?.[1] || "other";
}
