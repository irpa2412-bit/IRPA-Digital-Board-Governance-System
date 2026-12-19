// Test-only Gateway fixtures for authenticated browser tests using Firebase emulators.
// Emulator-issued Firebase tokens are intentionally not sent to the real Cloudflare
// Gateway. These mocks return the isolated seed script's registered identities only.
function authenticatedClaims(headers) {
  const token = String(headers.authorization || "").replace(/^Bearer\\s+/i, "");
  const encoded = token.split(".")[1] || "";
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function slug(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

function authority(role, source) {
  const authorityId = "IRPA-AUTH-" + slug(role);
  const pathway = role === "Board Secretary"
    ? "Board Secretariat Department"
    : role === "Administrator" || role === "Executive Director"
      ? "Executive Office Department"
      : "Institutional Governance Workspace";
  return { id: authorityId, authorityId, role, pathway, source, active: true };
}

function fixtureIdentity(email, uid) {
  const member = (role, roles = role ? [role] : []) => ({
    id: uid, uid, email, name: "IRPA Browser Fixture",
    ...(role ? { role, roles } : {}),
    ...(role === "Board Secretary" ? { boardPosition: "Board Secretary" } : {}),
    status: "Active", registrationStatus: "Activated"
  });
  const employee = (role, roles = [role]) => ({
    id: uid, uid, email, name: "IRPA Browser Fixture", role, roles,
    department: "Executive Office", status: "Active", employmentStatus: "Active", registrationStatus: "Activated"
  });
  const admin = () => ({
    id: uid, uid, email, name: "IRPA Browser Fixture Administrator", role: "Administrator",
    active: true, status: "active"
  });

  switch (String(email || "").trim().toLowerCase()) {
    case "irpa-browser-fixture-admin@example.test": {
      const roles = ["Administrator"];
      return { roles, authorities: [authority("Administrator", "Administrator Registry")], administrator: admin(), member: null, employee: null };
    }
    case "irpa-browser-fixture-multi-role@example.test": {
      const roles = ["Board Secretary", "Executive Director", "Administrator"];
      return {
        roles,
        authorities: [
          authority("Board Secretary", "Member Register"),
          authority("Executive Director", "Employee Register"),
          authority("Administrator", "Administrator Registry")
        ],
        administrator: admin(),
        member: member("Board Secretary"),
        employee: employee("Executive Director")
      };
    }
    case "irpa-browser-fixture-two-role@example.test": {
      const roles = ["Board Secretary", "Executive Director"];
      return {
        roles,
        authorities: [authority("Board Secretary", "Member Register"), authority("Executive Director", "Employee Register")],
        administrator: null,
        member: member("Board Secretary"),
        employee: employee("Executive Director")
      };
    }
    case "irpa-browser-fixture-one-role@example.test": {
      const roles = ["Executive Director"];
      return { roles, authorities: [authority("Executive Director", "Member Register")], administrator: null, member: member("Executive Director"), employee: null };
    }
    case "irpa-browser-fixture-no-role@example.test":
      return { roles: [], authorities: [], administrator: null, member: member(""), employee: null };
    case "irpa-primary-admin-fixture@example.test": {
      const roles = ["Administrator"];
      return { roles, authorities: [authority("Administrator", "Firebase Administrator Claim Fixture")], administrator: null, member: null, employee: null };
    }
    default:
      return null;
  }
}

function json(route, status, value) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
}

export async function mockEmulatorGatewayIdentity(page) {
  await page.route("**/api/auth/password-attempt-state", route => json(route, 200, { ok: true, allowed: true, status: "ALLOWED" }));
  await page.route("**/api/auth/password-attempt-clear", route => json(route, 200, { ok: true }));
  await page.route("**/api/auth/login-context", async route => {
    const claims = authenticatedClaims(route.request().headers());
    const uid = String(claims?.user_id || claims?.sub || "").trim();
    const email = String(claims?.email || "").trim().toLowerCase();
    const identity = uid && email ? fixtureIdentity(email, uid) : null;
    if (!identity) return json(route, 401, { ok: false, error: "Unknown isolated browser identity.", reasonCode: "AUTHENTICATION_REQUIRED" });
    return json(route, 200, {
      ok: true,
      uid,
      email,
      roles: identity.roles,
      authorities: identity.authorities,
      administrator: identity.administrator,
      member: identity.member,
      employee: identity.employee,
      auditor: null,
      identityResolution: "ISOLATED_AUTH_FIXTURE"
    });
  });

  await page.route("**/api/my/initiator-portals", async route => {
    const claims = authenticatedClaims(route.request().headers());
    const uid = String(claims?.user_id || claims?.sub || "").trim();
    const email = String(claims?.email || "").trim().toLowerCase();
    if (!uid || !fixtureIdentity(email, uid)) return json(route, 401, { ok: false, error: "Authentication is required." });
    return json(route, 200, { ok: true, portals: [], documentTypes: [] });
  });
}

export async function mockAccessAuthoritySession(page) {
  await mockEmulatorGatewayIdentity(page);
  let session = null;
  await page.route("**/api/auth/access-authority-session", async route => {
    const claims = authenticatedClaims(route.request().headers());
    const uid = String(claims?.user_id || claims?.sub || "").trim();
    const email = String(claims?.email || "").trim().toLowerCase();
    const identity = uid && email ? fixtureIdentity(email, uid) : null;
    if (!identity) return json(route, 401, { ok: false, error: "Authentication is required.", reasonCode: "AUTHENTICATION_REQUIRED" });

    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() || {};
      const authorityRole = String(body.authorityRole || "").trim();
      const heldRoles = new Set(identity.authorities.filter(item => item.active !== false).map(item => item.role));
      if (!authorityRole || !heldRoles.has(authorityRole)) {
        return json(route, 403, { ok: false, error: "The selected authority is not held by this fixture identity.", reasonCode: "AUTHORITY_NOT_HELD" });
      }
      const sessionId = "fixture-access-session-" + authorityRole.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const selectedAt = new Date();
      const expiresAt = new Date(selectedAt.getTime() + 8 * 60 * 60 * 1000);
      session = {
        uid,
        sessionId,
        authorityRole,
        revision: "fixture-revision-" + authorityRole.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        selectedAt: selectedAt.toISOString(),
        expiresAt: expiresAt.toISOString()
      };
      return json(route, 200, { ok: true, sessionId, session });
    }

    if (route.request().method() === "GET") {
      if (session && session.uid === uid && route.request().headers()["x-irpa-access-session"] === session.sessionId) {
        return json(route, 200, { ok: true, session });
      }
      return json(route, 409, { ok: false, error: "Select your access authority first.", reasonCode: "ACCESS_AUTHORITY_REQUIRED" });
    }

    return json(route, 405, { ok: false, error: "Method not allowed." });
  });
}
