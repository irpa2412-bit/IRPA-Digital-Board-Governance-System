import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

test("CORS permits the server-issued access-authority session header", async () => {
  const response = await worker.fetch(new Request(
    "https://gateway.example/api/auth/access-authority-session",
    {
      method: "OPTIONS",
      headers: {
        Origin: "https://irpa.or.tz",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization,x-irpa-access-session"
      }
    }
  ), {});

  assert.equal(response.status, 204);
  const allowed = String(response.headers.get("access-control-allow-headers") || "")
    .split(",")
    .map(value => value.trim().toLowerCase());
  assert.ok(allowed.includes("authorization"));
  assert.ok(allowed.includes("x-irpa-access-session"));
});
