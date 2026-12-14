feat/gate-verified-authority-switch
// Test-only Gateway authority-session fixture for Firebase-emulator browser tests.
export async function mockAccessAuthoritySession(page) {
  let session = null;
  let nextFailure = null;
  const selections = [];

// Test-only Gateway authority-session fixture for browser tests that use Firebase emulators.
export async function mockAccessAuthoritySession(page) {
  let session = null;
main
  await page.route("**/api/auth/access-authority-session", async route => {
    const request = route.request();
    const headers = request.headers();
    if (!String(headers.authorization || "").startsWith("Bearer ")) {
feat/gate-verified-authority-switch
      return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Authentication is required.", reasonCode: "AUTHENTICATION_REQUIRED" }) });

      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "Authentication is required.", reasonCode: "AUTHENTICATION_REQUIRED" })
      });
main
    }
    if (request.method() === "POST") {
      const body = request.postDataJSON() || {};
      const authorityRole = String(body.authorityRole || "").trim();
feat/gate-verified-authority-switch
      selections.push(authorityRole);
      if (nextFailure) {
        const message = nextFailure;
        nextFailure = null;
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: message, reasonCode: "GATEWAY_UNAVAILABLE" }) });
      }
      if (!authorityRole) {
        return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ ok: false, error: "The selected access authority is not supported.", reasonCode: "AUTHORITY_NOT_HELD" }) });

      if (!authorityRole) {
        return route.fulfill({
          status: 403,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "The selected access authority is not supported.", reasonCode: "AUTHORITY_NOT_HELD" })
        });
main
      }
      const sessionId = "fixture-access-session-" + authorityRole.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      session = {
        uid: "authenticated-browser-fixture",
        sessionId,
        authorityRole,
        revision: "fixture-revision-" + authorityRole.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        selectedAt: "2026-12-14T00:00:00.000Z",
        expiresAt: "2026-12-14T23:59:59.000Z"
      };
feat/gate-verified-authority-switch
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, sessionId, session }) });
    }
    if (request.method() === "GET") {
      if (session && headers["x-irpa-access-session"] === session.sessionId) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, session }) });
      }
      return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Select your access authority first.", reasonCode: "ACCESS_AUTHORITY_REQUIRED" }) });
    }
    return route.fulfill({ status: 405, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Method not allowed." }) });
  });
  return {
    selections,
    failNextSelection(message = "Gateway temporarily unavailable") {
      nextFailure = message;
    }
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
main
}
