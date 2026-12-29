import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const config=readFileSync(new URL("../vite.config.js",import.meta.url),"utf8");
test("authenticated browser Gateway fixture is local-only and never proxies to production",()=>{
 assert.match(config,/irpa-isolated-gateway-fixture/);
 assert.match(config,/LOCAL_GATEWAY_FIXTURE_NOT_FOUND/);
 assert.ok(config.includes("/api/auth/password-attempt-state"));
 assert.ok(config.includes("/api/invitations/session-state"));
 assert.doesNotMatch(config,/target:\s*PRODUCTION_GATEWAY_URL/);
 assert.doesNotMatch(config,/target:\s*STAGING_GATEWAY_URL/);
});

const gatewayUrlSource=readFileSync(new URL("../src/firebase/gatewayUrl.js",import.meta.url),"utf8");
test("Trial/Test browser mode uses the same local Gateway fixture instead of staging",()=>{
 assert.match(gatewayUrlSource,/VITE_USE_FIREBASE_EMULATORS === "true"\) return getGoogleDriveGatewayUrl\(\)/);
});
