import test from "node:test";
import assert from "node:assert/strict";
import handler from "../src/index.js";

test("Gateway authority-session preflight permits x-irpa-access-session from the production app origin",async()=>{
 const response=await handler.fetch(new Request("https://gateway.test/api/auth/access-authority-session",{
  method:"OPTIONS",
  headers:{
   "Origin":"https://irpa-digital-board-governance.web.app",
   "Access-Control-Request-Method":"POST",
   "Access-Control-Request-Headers":"authorization,content-type,x-irpa-access-session"
  }
 }),{});
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://irpa-digital-board-governance.web.app");
 const allowed=String(response.headers.get("access-control-allow-headers")||"").split(",").map(value=>value.trim().toLowerCase());
 assert.ok(allowed.includes("x-irpa-access-session"),"preflight must allow the session header sent by the browser");
 assert.match(response.headers.get("access-control-allow-methods")||"",/OPTIONS/);
});
