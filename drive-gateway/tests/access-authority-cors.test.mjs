import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

for (const method of ["GET", "POST"]) {
  test(`CORS permits the access-authority session header for ${method} requests`, async () => {
    const response = await worker.fetch(new Request(
      "https://gateway.example/api/auth/access-authority-session",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://irpa.or.tz",
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": "authorization,x-irpa-access-session"
        }
      }
    ), {});

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://irpa.or.tz");
    const allowed = String(response.headers.get("access-control-allow-headers") || "")
      .split(",")
      .map(value => value.trim().toLowerCase());
    assert.ok(allowed.includes("authorization"));
    assert.ok(allowed.includes("x-irpa-access-session"));
    const methods = String(response.headers.get("access-control-allow-methods") || "")
      .split(",")
      .map(value => value.trim().toUpperCase());
    assert.ok(methods.includes(method));
  });
}
