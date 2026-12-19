export async function mockAuthenticatedGateway(page, { email, administrator = true, roles = ["Administrator"] } = {}) {
  const authorities = roles.map(role => {
    const authorityId = "IRPA-AUTH-" + String(role).toUpperCase().replace(/[^A-Z0-9]+/g, "-");
    return {
      id: authorityId,
      authorityId,
      role,
      pathway: role === "Administrator" ? "Executive Office Department" : "Institutional Governance Workspace",
      source: "Isolated authenticated-browser fixture",
      active: true
    };
  });

  await page.route("**/api/auth/login-context", async route => {
    const authorization = route.request().headers()["authorization"] || "";
    const token = authorization.replace(/^Bearer\\s+/i, "");
    let uid = "";
    try {
      uid = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8")).sub || "";
    } catch {}
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        uid,
        email,
        administrator: administrator ? {
          active: true,
          email,
          name: "IRPA Browser Fixture Administrator",
          role: "Administrator",
          status: "active"
        } : null,
        member: null,
        employee: null,
        auditor: null,
        roles,
        authorities,
        identityResolution: "ISOLATED_AUTHENTICATED_BROWSER_FIXTURE"
      })
    });
  });

  await page.route("**/api/my/initiator-portals", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true, portals: [], documentTypes: [] })
  }));

  await page.route("**/api/auth/password-attempt-state", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true, allowed: true })
  }));

  await page.route("**/api/auth/password-attempt-clear", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true })
  }));
}
