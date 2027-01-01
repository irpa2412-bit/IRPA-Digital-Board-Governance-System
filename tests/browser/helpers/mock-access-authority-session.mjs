// Test-only Gateway login-context and authority-session fixtures for Firebase emulator browser tests.
const FIXTURE_AUTHORITIES = {
  "irpa-browser-fixture-two-role@example.test": ["Board Secretary", "Executive Director"],
  "irpa-browser-fixture-multi-role@example.test": ["Board Secretary", "Executive Director", "Administrator"],
  "irpa-browser-fixture-one-role@example.test": ["Executive Director"],
  "irpa-browser-fixture-no-role@example.test": [],
  "irpa-browser-fixture-admin@example.test": ["Administrator"],
  "irpa-startup-finance-director@example.test": ["Director Finance & Administration"],
  "payment-sheet-browser-authoriser@example.invalid": ["Board Secretary", "Finance Manager", "Executive Director"],
  "payment-sheet-browser-authoriser-forwarded@example.invalid": ["Board Secretary", "Executive Director"]
};

const VISUAL_AUDIT_AUTHORITIES = Object.fromEntries(["Accountant","Board Secretary","Communication & Media","Communication and Media","Communications & Media","Communications & Media Officer","Communications Manager","Communications Officer","Communications and Media","Community Development Director","Director Community Development","Director Environment","Director Field Operations","Director Finance & Administration","Director Finance and Administration","Director Human Resources","Director Internal Oversight","Director Livestock","Director Operations","Director Outreach","Director Research","Director of Finance and Administration","Director, Research, Statistics and Knowledge","Environment Director","Environment Officer","Executive Director","Field Assistant","Finance Manager","Finance Officer","Finance Personnel","GIS Officer","GIS Specialist","GIS Technician","HR Manager","IT Specialist","Information Technology Officer","Internal Oversight Director","Livestock Director","Media Manager","Media Officer","Monitoring & Evaluation Officer","Outreach Director","Procurement Manager","Procurement Officer","Procurement Team Member","Project Officer","Public Relations Officer","Rangeland Officer","Research Directorate Director","Research Manager","Research Officer","Research, Statistics & Knowledge Officer","Secretary to the Board"].map(role => {
  const slug = role.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return ["irpa-visual-role-" + slug + "@example.test", [role]];
}));

function authenticatedClaims(headers) {
  const token = String(headers.authorization || "").replace(/^Bearer\s+/i, "");
  const encoded = token.split(".")[1] || "";
  try { return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); }
  catch { return {}; }
}

export async function mockLoginContext(page) {
  await page.route("**/api/auth/login-context", async route => {
    const claims = authenticatedClaims(route.request().headers());
    const uid = String(claims.user_id || claims.sub || "").trim();
    const email = String(claims.email || "").trim().toLowerCase();
    if (!uid || !email) return route.fulfill({
      status: 401, contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "Authentication is required to resolve the IRPA login context." })
    });
    const roles = FIXTURE_AUTHORITIES[email] || VISUAL_AUDIT_AUTHORITIES[email] || [];
    const authorities = roles.map(role => {
      const id = "IRPA-AUTH-" + role.toUpperCase().replace(/[^A-Z0-9]+/g, "-");
      const source = role.startsWith("Board ") ? "Member Register" : role === "Administrator" ? "Administrator Registry" : "Employee Register";
      return { id, authorityId: id, role, pathway: "Institutional Governance Workspace", source, active: true };
    });
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        ok: true, uid, email, roles, authorities,
        administrator: roles.includes("Administrator") ? { uid, email, role: "Administrator", active: true, status: "active" } : null,
        member: roles.some(role => role.startsWith("Board ")) ? { uid, email, name: "Synthetic Board Secretary", roles: roles.filter(role => role.startsWith("Board ")), status: "Active", registrationStatus: "Activated" } : null,
        employee: roles.some(role => !role.startsWith("Board ") && role !== "Administrator") ? { uid, email, name: "Synthetic Payment Sheet Authoriser", role: roles.find(role => !role.startsWith("Board ") && role !== "Administrator"), roles: roles.filter(role => !role.startsWith("Board ") && role !== "Administrator"), status: "Active", employmentStatus: "Active" } : null,
        auditor: null, identityResolution: "ISOLATED_AUTH_FIXTURE"
      })
    });
  });
}

function authenticatedIdentity(headers) {
  const token = String(headers.authorization || "").replace(/^Bearer\s+/i, "");
  const encoded = token.split(".")[1] || "";
  try {
    const claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return { uid: String(claims.user_id || claims.sub || "").trim(), email: String(claims.email || "").trim().toLowerCase() };
  } catch {
    return { uid: "", email: "" };
  }
}

export async function mockAccessAuthoritySession(page, { initialAuthorityRole = "" } = {}) {
  await mockLoginContext(page);
  let session = null;
  await page.route("**/api/auth/access-authority-session", async route => {
    const request = route.request();
    const headers = request.headers();
    const identity = authenticatedIdentity(headers);
    const uid = identity.uid;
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
      const allowedRoles = FIXTURE_AUTHORITIES[identity.email] || VISUAL_AUDIT_AUTHORITIES[identity.email] || [];
      if (!authorityRole || !allowedRoles.includes(authorityRole)) {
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
      if (!session && initialAuthorityRole) {
        const allowedRoles = FIXTURE_AUTHORITIES[identity.email] || VISUAL_AUDIT_AUTHORITIES[identity.email] || [];
        if (allowedRoles.includes(initialAuthorityRole)) {
          session = {
            uid, sessionId: "fixture-access-session-" + initialAuthorityRole.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            authorityRole: initialAuthorityRole, revision: "fixture-initial-session",
            selectedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
          };
        }
      }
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
