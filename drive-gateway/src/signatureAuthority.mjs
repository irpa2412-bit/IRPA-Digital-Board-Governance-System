const SCALAR_FIELDS = [
  "role", "boardPosition", "designation", "jobTitle", "position", "title",
  "authorityRole"
];
const ARRAY_FIELDS = ["roles", "assignedRoles", "selectedRoles", "roleAssignments"];

export function normalizeGatewayAuthority(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^(the|irpa)\s+/, "")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized === "board members" ? "board member" : normalized;
}

export function gatewayAuthorityValues(record = {}) {
  const scalar = SCALAR_FIELDS.map(field => record?.[field]);
  const arrays = ARRAY_FIELDS.flatMap(field => {
    const raw = record?.[field];
    const values = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
    return values.flatMap(value => {
      if (typeof value === "string" || typeof value === "number") return [value];
      if (value && typeof value === "object") {
        return [value.role, value.title, value.designation, value.position].filter(Boolean);
      }
      return [];
    });
  });
  return [...scalar, ...arrays]
    .filter(value => typeof value === "string" || typeof value === "number")
    .flatMap(value => String(value).split(",").map(item => item.trim()).filter(Boolean));
}

export function gatewayAuthorityCandidates(record = {}) {
  const values = gatewayAuthorityValues(record).map(normalizeGatewayAuthority).filter(Boolean);
  // IRPA's constitutional office combines Executive Director and permanent Board Secretary.
  // The equivalence applies only to an active register record already verified as Executive Director.
  if (values.includes("executive director") && !values.includes("board secretary")) values.push("board secretary");
  return values;
}

export function resolveGatewayAuthorityLabel(record = {}, requestedAuthority = "") {
  const input = normalizeGatewayAuthority(requestedAuthority);
  const direct = gatewayAuthorityValues(record).find(value => normalizeGatewayAuthority(value) === input);
  if (direct) return direct;
  if (input === "board secretary" && gatewayAuthorityCandidates(record).includes("board secretary")) return "Board Secretary";
  return null;
}
