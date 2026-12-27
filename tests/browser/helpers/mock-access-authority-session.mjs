// Test-only Gateway login-context and authority-session fixtures for Firebase emulator browser tests.
const FIXTURE_AUTHORITIES = {
  "irpa-browser-fixture-two-role@example.test": ["Board Secretary", "Executive Director"],
  "irpa-browser-fixture-multi-role@example.test": ["Board Secretary", "Executive Director", "Administrator"],
  "irpa-browser-fixture-one-role@example.test": ["Executive Director"],
  "irpa-browser-fixture-no-role@example.test": [],
  "irpa-browser-fixture-admin@example.test": ["Administrator"]
};

function authenticatedClaims(headers) {
  const token = String(headers.authorization || "").replace(/^Bearer\s+/i, "");
  const encoded = token.split(".")[1] || "";
  try { return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); }
  catch { return {}; }
}

export async function mockLoginContext(page) {
  // These endpoints are outside the scope of the browser UI fixture. Keep the
  // emulator identity isolated and prevent synthetic tokens from reaching a
  // remote Gateway when the shell initializes its initiator/request registers.
  await page.route("**/api/my/initiator-portals", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ok: true, portals: [], documentTypes: [] })
  }));
  await page.route("**/api/authorization/approver-options", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ok: true, approvers: [] })
  }));
  await page.route("**/api/auth/login-context", async route => {
    const claims = authenticatedClaims(route.request().headers());
    const uid = String(claims.user_id || claims.sub || "").trim();
    const email = String(claims.email || "").trim().toLowerCase();
    if (!uid || !email) return route.fulfill({
      status: 401, contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "Authentication is required to resolve the IRPA login context." })
    });
    const roles = FIXTURE_AUTHORITIES[email] || [];
    const authorities = roles.map(role => {
      const id = "IRPA-AUTH-" + role.toUpperCase().replace(/[^A-Z0-9]+/g, "-");
      return { id, authorityId: id, role, pathway: "Institutional Governance Workspace", source: "Isolated browser fixture", active: true };
    });
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        ok: true, uid, email, roles, authorities,
        administrator: roles.includes("Administrator") ? { uid, email, role: "Administrator", active: true, status: "active" } : null,
        member: roles.some(role => role.startsWith("Board ")) ? { uid, email, roles: roles.filter(role => role.startsWith("Board ")), status: "Active", registrationStatus: "Activated" } : null,
        employee: roles.some(role => role === "Executive Director") ? { uid, email, role: "Executive Director", roles: ["Executive Director"], status: "Active", employmentStatus: "Active" } : null,
        auditor: null, identityResolution: "ISOLATED_AUTH_FIXTURE"
      })
    });
  });
}

function authenticatedUid(headers) {
  const token = String(headers.authorization || "").replace(/^Bearer\s+/i, "");
  const encoded = token.split(".")[1] || "";
  try {
    const claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return String(claims.user_id || claims.sub || "").trim();
  } catch {
    return "";
  }
}

export async function mockAccessAuthoritySession(page) {
  await mockLoginContext(page);
  let session = null;
  await page.route("**/api/auth/access-authority-session", async route => {
    const request = route.request();
    const headers = request.headers();
    const uid = authenticatedUid(headers);
    if (!uid) {
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "Authentication is required.", reasonCode: "AUTHENTICATION_REQUIRED" })
      });
    }
    if (request.method() === "POST") {
      const body = request.postDataJSON() || {};
      const authorityRole = String(body.authorityRole || "").trim();
      if (!authorityRole) {
        return route.fulfill({
          status: 403,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "The selected access authority is not supported.", reasonCode: "AUTHORITY_NOT_HELD" })
        });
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
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, sessionId, session })
      });
    }
    if (request.method() === "GET") {
      if (session && headers["x-irpa-access-session"] === session.sessionId) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, session })
        });
      }
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "Select your access authority first.", reasonCode: "ACCESS_AUTHORITY_REQUIRED" })
      });
    }
    return route.fulfill({
      status: 405,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "Method not allowed." })
    });
  });
}
