import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const workflow = read("../.github/workflows/pdf-esignature-tests.yml");
const browserConfig = read("../playwright.payment-sheet.config.mjs");
const gatewayFixture = read("./payment-sheet-fixtures/gateway-server.mjs");
const emulatorConfig = JSON.parse(read("./payment-sheet-fixtures/firebase-emulator.json"));
const browserSpec = read("./browser/payment-sheet-signing-mobile.spec.mjs");
const browserHarness = read("./browser/payment-sheet-signing-harness.jsx");
const gatewayUnitTests = read("../drive-gateway/tests/payment-sheet.test.mjs");
const gatewayRouteTests = read("../drive-gateway/tests/payment-sheet-structured-route.test.mjs");

test("payment signing browser tests use only local app, Auth emulator and isolated Gateway fixture", () => {
  assert.match(browserConfig, /baseURL:\s*"http:\/\/127\.0\.0\.1:4175"/);
  assert.match(browserConfig, /VITE_USE_FIREBASE_EMULATORS:\s*"true"/);
  assert.match(browserConfig, /VITE_GOOGLE_DRIVE_GATEWAY_URL:\s*"http:\/\/127\.0\.0\.1:4176"/);
  assert.match(browserConfig, /firebase emulators:exec[\s\S]*?--only auth[\s\S]*?--project demo-irpa-dgbs/);
  assert.match(browserConfig, /reuseExistingServer:\s*false/);
  assert.deepEqual(Object.keys(emulatorConfig.emulators).sort(), ["auth", "ui"]);
  assert.equal(emulatorConfig.emulators.auth.host, "127.0.0.1");
  assert.equal(emulatorConfig.emulators.auth.port, 9099);
});

test("Gateway browser fixture uses in-memory records, local Auth, and captured—not delivered—email", () => {
  assert.match(gatewayFixture, /memoryMeta\(\)/);
  assert.match(gatewayFixture, /memoryStorage\(\)/);
  assert.match(gatewayFixture, /http:\/\/127\.0\.0\.1:9099/);
  assert.match(gatewayFixture, /paymentSheetActualDataGate:\s*async\(\)\s*=>\s*false/);
  assert.match(gatewayFixture, /mailer:\s*\{sendPaymentSheetLink:\s*async message\s*=>\s*\{emails\.push/);
  assert.match(gatewayFixture, /server\.listen\(4176,\s*"127\.0\.0\.1"/);
  assert.doesNotMatch(gatewayFixture, /sendWithRetry|SMTP_HOST|nodemailer|mail\.irpa\.or\.tz/i);
});

test("Gateway and browser signing tests contain no production endpoint literals", () => {
  const sources = [browserConfig, gatewayFixture, browserSpec, browserHarness, gatewayUnitTests, gatewayRouteTests];
  const productionHosts = [
    /https?:\/\/irpa-google-drive-gateway\.irpa-governance\.workers\.dev/i,
    /https?:\/\/irpa-digital-board-governance\.(?:web\.app|firebaseapp\.com)/i,
    /https?:\/\/firestore\.googleapis\.com/i,
    /https?:\/\/identitytoolkit\.googleapis\.com/i,
    /https?:\/\/securetoken\.googleapis\.com/i,
    /https?:\/\/api\.cloudflare\.com/i,
    /https?:\/\/mail\.irpa\.or\.tz/i
  ];
  for (const source of sources) {
    for (const pattern of productionHosts) {
      assert.doesNotMatch(source, pattern, "signing test source must not contain a live production endpoint");
    }
  }
});

test("PDF/e-signature CI is read-only test execution and has no production credentials or deployment commands", () => {
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
  assert.match(workflow, /Fail closed if payment signing tests target production/);
  assert.match(workflow, /node --test tests\/payment-signing-production-isolation\.test\.mjs/);
  assert.match(workflow, /Run Gateway PDF and e-signature regression suite/);
  assert.match(workflow, /Run unauthenticated signer phone and desktop browser regression/);
  assert.doesNotMatch(workflow, /\$\{\{\s*secrets\./);
  assert.doesNotMatch(workflow, /wrangler deploy|firebase deploy|cloudflare\/client|workers\.dev|environment:\s*production/i);
});
