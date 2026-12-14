// Single registry for authenticated access authorities and their session capabilities.
// Descriptions are sourced from the approved organisational role purposes; the two
// dual-capacity office descriptions retain their exact owner-approved wording.
export const authorityRegistry = Object.freeze([
  {
    "id": "administrator",
    "title": "Administrator",
    "description": "Owner-controlled administrator governance; no job appointment implied.",
    "capabilities": [
      "administrator"
    ]
  },
  {
    "id": "board-chairperson",
    "title": "Board Chairperson",
    "description": "Lead Board governance and chair Board proceedings.",
    "capabilities": []
  },
  {
    "id": "board-vice-chairperson",
    "title": "Board Vice Chairperson",
    "description": "Support the Chairperson and act only under documented delegation.",
    "capabilities": []
  },
  {
    "id": "board-secretary",
    "title": "Board Secretary",
    "description": "Operational officer reporting to and receiving instructions from the Board",
    "capabilities": []
  },
  {
    "id": "board-treasurer",
    "title": "Board Treasurer",
    "description": "Provide Board-level financial oversight and scrutiny; not operational payment processing.",
    "capabilities": []
  },
  {
    "id": "board-member",
    "title": "Board Member",
    "description": "Participate in collective Board oversight and decisions.",
    "capabilities": []
  },
  {
    "id": "executive-director",
    "title": "Executive Director",
    "description": "Day-to-day supervisor and accounting officer of IRPA",
    "capabilities": [
      "institutional-stamp"
    ]
  },
  {
    "id": "director-internal-oversight",
    "title": "Director Internal Oversight",
    "description": "Lead independent assurance, risk oversight and audit follow-up.",
    "capabilities": []
  },
  {
    "id": "director-livestock",
    "title": "Director Livestock",
    "description": "Lead livestock development strategy, animal health and production.",
    "capabilities": []
  },
  {
    "id": "director-environment",
    "title": "Director Environment",
    "description": "Lead environmental stewardship, rangeland restoration and climate resilience.",
    "capabilities": []
  },
  {
    "id": "director-finance-administration",
    "title": "Director Finance & Administration",
    "description": "Lead financial stewardship, administration and internal financial controls.",
    "capabilities": []
  },
  {
    "id": "director-human-resources",
    "title": "Director Human Resources",
    "description": "Lead workforce planning, HR controls and personnel administration.",
    "capabilities": []
  },
  {
    "id": "director-outreach",
    "title": "Director Outreach",
    "description": "Lead external engagement, communications and outreach strategy.",
    "capabilities": []
  },
  {
    "id": "director-community-development",
    "title": "Director Community Development",
    "description": "Lead community mobilisation, inclusion and local institutional development.",
    "capabilities": []
  },
  {
    "id": "director-field-operations",
    "title": "Director Field Operations",
    "description": "Coordinate field delivery, operational plans and field safety.",
    "capabilities": []
  },
  {
    "id": "hr-manager",
    "title": "HR Manager",
    "description": "Manage recruitment administration, personnel records and HR processes.",
    "capabilities": []
  },
  {
    "id": "hr-officer",
    "title": "HR Officer",
    "description": "Maintain personnel records and support HR administration.",
    "capabilities": []
  },
  {
    "id": "finance-manager",
    "title": "Finance Manager",
    "description": "Manage accounting operations, budgets and financial reporting.",
    "capabilities": []
  },
  {
    "id": "finance-officer",
    "title": "Finance Officer",
    "description": "Prepare finance records, reconciliations and supporting schedules.",
    "capabilities": []
  },
  {
    "id": "accountant",
    "title": "Accountant",
    "description": "Maintain accounting ledgers, reconciliations and supporting evidence.",
    "capabilities": []
  },
  {
    "id": "internal-oversight-officer",
    "title": "Internal Oversight Officer",
    "description": "Conduct assigned assurance reviews and document findings.",
    "capabilities": []
  },
  {
    "id": "rangeland-officer",
    "title": "Rangeland Officer",
    "description": "Support rangeland assessment, restoration monitoring and community practice.",
    "capabilities": []
  },
  {
    "id": "livestock-officer",
    "title": "Livestock Officer",
    "description": "Support livestock services, husbandry, veterinary coordination and production.",
    "capabilities": []
  },
  {
    "id": "environment-officer",
    "title": "Environment Officer",
    "description": "Support environmental monitoring, restoration and climate adaptation.",
    "capabilities": []
  },
  {
    "id": "outreach-officer",
    "title": "Outreach Officer",
    "description": "Support outreach planning, stakeholder communication and reporting.",
    "capabilities": []
  },
  {
    "id": "community-development-officer",
    "title": "Community Development Officer",
    "description": "Support community groups, participation and local development activities.",
    "capabilities": []
  },
  {
    "id": "programme-technical-officer",
    "title": "Programme/Technical Officer",
    "description": "Deliver assigned programme and technical activities under approved workplans.",
    "capabilities": []
  },
  {
    "id": "procurement-officer",
    "title": "Procurement Officer",
    "description": "Prepare procurement requests, sourcing records and procurement files; no self-review or approval.",
    "capabilities": []
  },
  {
    "id": "operations-manager",
    "title": "Operations Manager",
    "description": "Coordinate administration, logistics, facilities and operational support.",
    "capabilities": []
  },
  {
    "id": "it-specialist",
    "title": "IT Specialist",
    "description": "Maintain approved IT services, access controls and technical support.",
    "capabilities": []
  },
  {
    "id": "information-technology-officer",
    "title": "Information Technology Officer",
    "description": "Provide technical support and maintain assigned IT operational records.",
    "capabilities": []
  },
  {
    "id": "director-research",
    "title": "Director Research",
    "description": "Lead independent research governance, statistics, knowledge and research data stewardship.",
    "capabilities": []
  },
  {
    "id": "research-director",
    "title": "Research Director",
    "description": "Candidate title for Research directorate leadership; alias status requires confirmation.",
    "capabilities": []
  },
  {
    "id": "research-manager",
    "title": "Research Manager",
    "description": "Manage approved research programmes and restricted research records within explicit clearance.",
    "capabilities": []
  },
  {
    "id": "research-officer",
    "title": "Research Officer",
    "description": "Conduct approved research tasks; restricted-by-default access only when individually authorised.",
    "capabilities": []
  },
  {
    "id": "research-statistics-knowledge-officer",
    "title": "Research, Statistics & Knowledge Officer",
    "description": "Support research, statistics and knowledge tasks under documented access.",
    "capabilities": []
  },
  {
    "id": "driver",
    "title": "Driver",
    "description": "Provide authorised transport and vehicle-log services.",
    "capabilities": []
  },
  {
    "id": "field-assistant",
    "title": "Field Assistant",
    "description": "Support field logistics and approved field activities.",
    "capabilities": []
  },
  {
    "id": "administrative-assistant",
    "title": "Administrative Assistant",
    "description": "Provide administrative, filing and logistical support.",
    "capabilities": []
  },
  {
    "id": "communications-officer",
    "title": "Communications Officer",
    "description": "Prepare communication materials and publication drafts; no independent release.",
    "capabilities": []
  },
  {
    "id": "communication-officer",
    "title": "Communication Officer",
    "description": "Prepare communication materials and publication drafts; title equivalence requires confirmation.",
    "capabilities": []
  },
  {
    "id": "communications-manager",
    "title": "Communications Manager",
    "description": "Manage communication planning and editorial workflow; no independent release.",
    "capabilities": []
  },
  {
    "id": "communication-manager",
    "title": "Communication Manager",
    "description": "Manage communication planning and editorial workflow; title equivalence requires confirmation.",
    "capabilities": []
  },
  {
    "id": "media-officer",
    "title": "Media Officer",
    "description": "Prepare media materials, media logs and publication drafts.",
    "capabilities": []
  },
  {
    "id": "media-manager",
    "title": "Media Manager",
    "description": "Coordinate media planning and media workflow; no independent release.",
    "capabilities": []
  },
  {
    "id": "public-relations-officer",
    "title": "Public Relations Officer",
    "description": "Support public relations, stakeholder messaging and approved publications.",
    "capabilities": []
  },
  {
    "id": "communications-media-officer",
    "title": "Communications & Media Officer",
    "description": "Prepare communication and media materials; no independent release.",
    "capabilities": []
  },
  {
    "id": "communications-and-media-officer",
    "title": "Communications and Media Officer",
    "description": "Prepare communication and media materials; candidate alias.",
    "capabilities": []
  },
  {
    "id": "media-and-communications-officer",
    "title": "Media and Communications Officer",
    "description": "Prepare media and communication materials; candidate alias.",
    "capabilities": []
  },
  {
    "id": "media-communications-officer",
    "title": "Media & Communications Officer",
    "description": "Prepare media and communication materials; candidate alias.",
    "capabilities": []
  },
  {
    "id": "monitoring-evaluation-officer",
    "title": "Monitoring & Evaluation Officer",
    "description": "Maintain monitoring frameworks, indicators, data quality and reporting.",
    "capabilities": []
  },
  {
    "id": "project-officer",
    "title": "Project Officer",
    "description": "Coordinate assigned project activities, deliverables and evidence.",
    "capabilities": []
  },
  {
    "id": "management",
    "title": "Management",
    "description": "Generic application category only; not an organisational appointment.",
    "capabilities": []
  },
  {
    "id": "employee",
    "title": "Employee",
    "description": "Generic application category only; not an organisational appointment.",
    "capabilities": []
  },
  {
    "id": "interim-sole-approver",
    "title": "interim sole-approver",
    "description": "Narrow temporary exception for website publication author/approver separation and second document signer only.",
    "capabilities": [
      "interim-sole-approver"
    ]
  },
  {
    "id": "director-international-oversight",
    "title": "Director of International Oversight",
    "description": "Support international partner engagement and relationship development within specifically assigned responsibilities.",
    "capabilities": []
  },
  {
    "id": "programme-officer",
    "title": "Programme Officer",
    "description": "Support programme design, coordination and partner-facing programme preparation within assigned responsibilities.",
    "capabilities": []
  },
  {
    "id": "assistant-board-secretary",
    "title": "Assistant Board Secretary",
    "description": "Support Board secretariat work within a recorded delegation.",
    "capabilities": []
  },
  {
    "id": "assistant-board-treasurer",
    "title": "Assistant Board Treasurer",
    "description": "Support Board financial oversight within a recorded delegation.",
    "capabilities": []
  }
].map(entry => Object.freeze({
  ...entry,
  capabilities: Object.freeze([...entry.capabilities])
})));

const byTitle = new Map(authorityRegistry.map(entry => [entry.title.toLowerCase(), entry]));
const byId = new Map(authorityRegistry.map(entry => [entry.id.toLowerCase(), entry]));
const aliases = new Map([["owner", "administrator"], ["admin", "administrator"], ["system administrator", "administrator"]]);

export function resolveAuthorityRegistryEntry(value) {
  const key = String(value || "").trim().toLowerCase();
  return byId.get(key) || byTitle.get(key) || byId.get(aliases.get(key) || "") || null;
}

export function describeAuthority(value) {
  const entry = resolveAuthorityRegistryEntry(value);
  if (!entry || !entry.description.trim()) {
    throw new Error("AUTHORITY_DESCRIPTION_MISSING: " + String(value || "(empty)"));
  }
  return entry.description;
}

export function authorityHasCapability(value, capability) {
  const entry = resolveAuthorityRegistryEntry(value);
  return Boolean(entry && entry.capabilities.includes(String(capability || "")));
}

export function validateAuthorityRegistry(entries = authorityRegistry) {
  const ids = new Set();
  const titles = new Set();
  for (const entry of entries) {
    if (!entry.id || !entry.title || !entry.description.trim() || !Array.isArray(entry.capabilities)) {
      throw new Error("AUTHORITY_DESCRIPTION_MISSING: " + String(entry.id || entry.title || "unknown"));
    }
    if (ids.has(entry.id) || titles.has(entry.title.toLowerCase())) {
      throw new Error("AUTHORITY_REGISTRY_DUPLICATE: " + entry.id);
    }
    ids.add(entry.id);
    titles.add(entry.title.toLowerCase());
  }
  return true;
}

export function authorityGateMode(authorities) {
  const count = Array.isArray(authorities) ? authorities.length : 0;
  return count === 0 ? "REFUSED" : count === 1 ? "AUTO" : "SELECT";
}
