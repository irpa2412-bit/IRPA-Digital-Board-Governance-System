// Single registry for authenticated access authorities and their session capabilities.
// Descriptions are sourced from approved organisational role purposes; the two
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
    "capabilities": [
      "board-governance-portals"
    ]
  },
  {
    "id": "board-vice-chairperson",
    "title": "Board Vice Chairperson",
    "description": "Support the Chairperson and act only under documented delegation.",
    "capabilities": [
      "board-governance-portals"
    ]
  },
  {
    "id": "board-secretary",
    "title": "Board Secretary",
    "description": "Operational officer reporting to and receiving instructions from the Board",
    "capabilities": [
      "bs-governance-portals",
      "administrative-profiles-archives",
      "board-records-admin",
      "governance-archive-read"
    ]
  },
  {
    "id": "board-treasurer",
    "title": "Board Treasurer",
    "description": "Provide Board-level financial oversight and scrutiny; not operational payment processing.",
    "capabilities": [
      "board-governance-portals"
    ]
  },
  {
    "id": "board-member",
    "title": "Board Member",
    "description": "Participate in collective Board oversight and decisions.",
    "capabilities": [
      "board-governance-portals"
    ]
  },
  {
    "id": "executive-director",
    "title": "Executive Director",
    "description": "Day-to-day supervisor and accounting officer of IRPA",
    "capabilities": [
      "institutional-stamp",
      "ed-management-portals",
      "administrative-profiles-archives",
      "employee-records-admin",
      "board-records-admin",
      "governance-archive-read",
      "finance-archive-read",
      "procurement-archive-read",
      "job-description-amendment",
      "finance-executive-approval",
      "finance-portal",
      "procurement-approval",
      "hr-portal",
      "gis-mapping",
      "communications-portal"
    ]
  },
  {
    "id": "director-internal-oversight",
    "title": "Director Internal Oversight",
    "description": "Lead independent assurance, risk oversight and audit follow-up.",
    "capabilities": [
      "procurement-approval"
    ]
  },
  {
    "id": "director-livestock",
    "title": "Director Livestock",
    "description": "Lead livestock development strategy, animal health and production.",
    "capabilities": [
      "procurement-approval"
    ]
  },
  {
    "id": "director-environment",
    "title": "Director Environment",
    "description": "Lead environmental stewardship, rangeland restoration and climate resilience.",
    "capabilities": [
      "procurement-approval",
      "gis-mapping"
    ]
  },
  {
    "id": "director-finance-administration",
    "title": "Director Finance & Administration",
    "description": "Lead financial stewardship, administration and internal financial controls.",
    "capabilities": [
      "finance-portal",
      "procurement-approval",
      "administrative-profiles-archives",
      "employee-records-admin"
    ]
  },
  {
    "id": "director-human-resources",
    "title": "Director Human Resources",
    "description": "Lead workforce planning, HR controls and personnel administration.",
    "capabilities": [
      "hr-portal",
      "administrative-profiles-archives",
      "employee-records-admin",
      "procurement-approval"
    ]
  },
  {
    "id": "director-outreach",
    "title": "Director Outreach",
    "description": "Lead external engagement, communications and outreach strategy.",
    "capabilities": [
      "procurement-approval",
      "communications-portal"
    ]
  },
  {
    "id": "director-community-development",
    "title": "Director Community Development",
    "description": "Lead community mobilisation, inclusion and local institutional development.",
    "capabilities": [
      "procurement-approval",
      "communications-portal"
    ]
  },
  {
    "id": "director-field-operations",
    "title": "Director Field Operations",
    "description": "Coordinate field delivery, operational plans and field safety.",
    "capabilities": [
      "gis-mapping"
    ]
  },
  {
    "id": "hr-manager",
    "title": "HR Manager",
    "description": "Manage recruitment administration, personnel records and HR processes.",
    "capabilities": [
      "hr-portal",
      "administrative-profiles-archives",
      "employee-records-admin"
    ]
  },
  {
    "id": "hr-officer",
    "title": "HR Officer",
    "description": "Maintain personnel records and support HR administration.",
    "capabilities": [
      "hr-portal",
      "administrative-profiles-archives",
      "employee-records-admin"
    ]
  },
  {
    "id": "finance-manager",
    "title": "Finance Manager",
    "description": "Manage accounting operations, budgets and financial reporting.",
    "capabilities": [
      "finance-portal"
    ]
  },
  {
    "id": "finance-officer",
    "title": "Finance Officer",
    "description": "Prepare finance records, reconciliations and supporting schedules.",
    "capabilities": [
      "finance-portal"
    ]
  },
  {
    "id": "accountant",
    "title": "Accountant",
    "description": "Maintain accounting ledgers, reconciliations and supporting evidence.",
    "capabilities": [
      "finance-portal"
    ]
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
    "capabilities": [
      "gis-mapping"
    ]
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
    "capabilities": [
      "gis-mapping"
    ]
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
    "capabilities": [
      "it-operations"
    ]
  },
  {
    "id": "information-technology-officer",
    "title": "Information Technology Officer",
    "description": "Provide technical support and maintain assigned IT operational records.",
    "capabilities": [
      "it-operations"
    ]
  },
  {
    "id": "director-research",
    "title": "Director Research",
    "description": "Lead independent research governance, statistics, knowledge and research data stewardship.",
    "capabilities": [
      "research-portal",
      "gis-mapping"
    ]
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
    "capabilities": [
      "research-portal",
      "gis-mapping"
    ]
  },
  {
    "id": "research-officer",
    "title": "Research Officer",
    "description": "Conduct approved research tasks; restricted-by-default access only when individually authorised.",
    "capabilities": [
      "research-portal",
      "gis-mapping"
    ]
  },
  {
    "id": "research-statistics-knowledge-officer",
    "title": "Research, Statistics & Knowledge Officer",
    "description": "Support research, statistics and knowledge tasks under documented access.",
    "capabilities": [
      "research-portal"
    ]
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
    "capabilities": [
      "gis-mapping"
    ]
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
    "capabilities": [
      "communications-portal"
    ]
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
    "capabilities": [
      "communications-portal"
    ]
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
    "capabilities": [
      "communications-portal"
    ]
  },
  {
    "id": "media-manager",
    "title": "Media Manager",
    "description": "Coordinate media planning and media workflow; no independent release.",
    "capabilities": [
      "communications-portal"
    ]
  },
  {
    "id": "public-relations-officer",
    "title": "Public Relations Officer",
    "description": "Support public relations, stakeholder messaging and approved publications.",
    "capabilities": [
      "communications-portal"
    ]
  },
  {
    "id": "communications-media-officer",
    "title": "Communications & Media Officer",
    "description": "Prepare communication and media materials; no independent release.",
    "capabilities": [
      "communications-portal"
    ]
  },
  {
    "id": "communications-and-media-officer",
    "title": "Communications and Media Officer",
    "description": "Prepare communication and media materials; candidate alias.",
    "capabilities": [
      "communications-portal"
    ]
  },
  {
    "id": "media-and-communications-officer",
    "title": "Media and Communications Officer",
    "description": "Prepare media and communication materials; candidate alias.",
    "capabilities": [
      "communications-portal"
    ]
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
    "capabilities": [
      "gis-mapping"
    ]
  },
  {
    "id": "project-officer",
    "title": "Project Officer",
    "description": "Coordinate assigned project activities, deliverables and evidence.",
    "capabilities": [
      "gis-mapping"
    ]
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
    "capabilities": []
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
    "description": "Support Board financial oversight within the Treasurer's recorded delegation.",
    "capabilities": []
  },
  {
    "id": "finance-personnel",
    "title": "Finance Personnel",
    "description": "Provide finance and accounting services within assigned financial controls.",
    "capabilities": [
      "finance-portal"
    ]
  },
  {
    "id": "procurement-manager",
    "title": "Procurement Manager",
    "description": "Manage procurement planning, sourcing workflows and procurement records within approved controls.",
    "capabilities": [
      "procurement-portal"
    ]
  },
  {
    "id": "procurement-team-member",
    "title": "Procurement Team Member",
    "description": "Support procurement planning, sourcing documentation and procurement file administration within assigned responsibilities.",
    "capabilities": [
      "procurement-portal"
    ]
  },
  {
    "id": "director-operations",
    "title": "Director Operations",
    "description": "Lead operational planning, logistics and cross-directorate delivery within approved delegations.",
    "capabilities": [
      "procurement-approval"
    ]
  },
  {
    "id": "gis-officer",
    "title": "GIS Officer",
    "description": "Maintain geographic information records and support approved spatial analysis and mapping.",
    "capabilities": [
      "gis-mapping"
    ]
  },
  {
    "id": "gis-specialist",
    "title": "GIS Specialist",
    "description": "Provide specialist spatial data management, analysis and mapping support.",
    "capabilities": [
      "gis-mapping"
    ]
  },
  {
    "id": "gis-technician",
    "title": "GIS Technician",
    "description": "Collect, process and maintain geospatial field data under approved workflows.",
    "capabilities": [
      "gis-mapping"
    ]
  }
].map(entry => Object.freeze({
  ...entry,
  capabilities: Object.freeze([...entry.capabilities])
})));

const byTitle = new Map(authorityRegistry.map(entry => [entry.title.toLowerCase(), entry]));
const byId = new Map(authorityRegistry.map(entry => [entry.id.toLowerCase(), entry]));
const aliases = new Map([["owner","administrator"],["admin","administrator"],["system administrator","administrator"],["director of finance and administration","director-finance-administration"],["director finance and administration","director-finance-administration"],["dfa","director-finance-administration"],["livestock director","director-livestock"],["internal oversight director","director-internal-oversight"],["outreach director","director-outreach"],["community development director","director-community-development"],["environment director","director-environment"],["secretary to the board","board-secretary"],["director, research, statistics and knowledge","director-research"],["research directorate director","director-research"],["research director","director-research"],["communication & media","communications-media-officer"],["communications & media","communications-media-officer"],["communication and media","communications-and-media-officer"],["communications and media","communications-and-media-officer"],["communication officer","communications-officer"],["communication manager","communications-manager"],["media and communications officer","media-and-communications-officer"],["media & communications officer","communications-media-officer"],["director field","director-field-operations"],["field director","director-field-operations"],["operations director","director-operations"]]);

export const authorityAliasTitles = Object.freeze([...aliases.keys()]);

export function resolveAuthorityRegistryEntry(value) {
  const key = String(value || "").trim().toLowerCase();
  const alias = aliases.get(key);
  return byId.get(key) || byTitle.get(key) || byId.get(alias || "") || null;
}

export function describeAuthority(value) {
  const entry = resolveAuthorityRegistryEntry(value);
  if (!entry || typeof entry.description !== "string" || !entry.description.trim()) {
    throw new Error("AUTHORITY_DESCRIPTION_MISSING: " + String(value || "(empty)"));
  }
  return entry.description;
}

export function authorityHasCapability(value, capability) {
  const entry = resolveAuthorityRegistryEntry(value);
  return Boolean(entry && (entry.capabilities.includes(String(capability || "")) || entry.capabilities.includes("administrator")));
}

export function validateAuthorityRegistry(entries = authorityRegistry) {
  const ids = new Set();
  const titles = new Set();
  for (const entry of entries) {
    if (!entry.id || !entry.title || typeof entry.description !== "string" || !entry.description.trim() || !Array.isArray(entry.capabilities)) {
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
