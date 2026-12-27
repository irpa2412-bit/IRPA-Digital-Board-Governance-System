import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const workflow = read("../.github/workflows/pdf-esignature-tests.yml");
const gatewayDeployWorkflow = read("../.github/workflows/cloudflare-production-gateway-no-secret-sync.yml");
const browserConfig = read("../playwright.payment-sheet.config.mjs");
const firebaseConfigSource = read("../src/firebase/config.js");
const gatewayFixture = read("./payment-sheet-fixtures/gateway-server.mjs");
const networkGuard = read("./payment-sheet-fixtures/deny-production-network.mjs");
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
  assert.match(firebaseConfigSource, /projectId:useFirebaseEmulators\?"demo-irpa-dgbs"/);
  assert.match(firebaseConfigSource, /connectAuthEmulator\(auth,"http:\/\/127\.0\.0\.1:9099"/);
  assert.match(firebaseConfigSource, /connectFirestoreEmulator\(db,"127\.0\.0\.1",8080\)/);
  assert.match(firebaseConfigSource, /Firebase emulator mode is restricted to localhost test fixtures/);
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
  const sources = [browserConfig, firebaseConfigSource, gatewayFixture, browserSpec, browserHarness, gatewayUnitTests, gatewayRouteTests, networkGuard];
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
  assert.match(workflow, /cloudflare-production-gateway-no-secret-sync\\.yml/);
  assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
  assert.match(workflow, /Fail closed if payment signing tests target production/);
  assert.match(workflow, /node --test tests\/payment-signing-production-isolation\.test\.mjs/);
  assert.match(workflow, /Run Gateway PDF and e-signature regression suite/);
  const gatewayTestStep = gatewayDeployWorkflow.match(/- name: Run Gateway test gate on exact target commit[\\s\\S]*?(?=\\n      - name:|$)/)?.[0] || "";
  assert.ok(gatewayTestStep, "production Gateway workflow must expose a separate test gate");
  assert.match(gatewayTestStep, /IRPA_PAYMENT_SHEET_TEST_ISOLATION: "1"/);
  assert.match(gatewayTestStep, /NODE_OPTIONS: --import=\\.\\.\\/tests\\/payment-sheet-fixtures\\/deny-production-network\\.mjs/);
  assert.doesNotMatch(gatewayTestStep, /secrets\\./);
  assert.doesNotMatch(gatewayTestStep, /wrangler deploy|firebase deploy|curl .*workers\\.dev/i);
  assert.match(workflow, /IRPA_PAYMENT_SHEET_TEST_ISOLATION: "1"/);
  assert.match(workflow, /NODE_OPTIONS: --import=\.\.\/tests\/payment-sheet-fixtures\/deny-production-network\.mjs/);
  assert.match(workflow, /NODE_OPTIONS: --import=\.\/tests\/payment-sheet-fixtures\/deny-production-network\.mjs/);
  assert.match(browserSpec, /page\.route\("\*\*\/\*"/);
  assert.match(browserSpec, /route\.abort\("blockedbyclient"\)/);
  assert.match(browserSpec, /browser attempted to contact a production service/);
  assert.match(workflow, /Run unauthenticated signer phone and desktop browser regression/);
  assert.doesNotMatch(workflow, /\$\{\{\s*secrets\./);
  assert.doesNotMatch(workflow, /wrangler deploy|firebase deploy|cloudflare\/client|workers\.dev|environment:\s*production/i);
});

test("runtime network guard rejects live Gateway and SMTP attempts before opening a connection", async () => {
  process.env.IRPA_PAYMENT_SHEET_TEST_ISOLATION = "1";
  await import("./payment-sheet-fixtures/deny-production-network.mjs");
  assert.equal(process.env.IRPA_PAYMENT_SHEET_TEST_ISOLATION_ACTIVE, "1");
  assert.throws(
    () => fetch("https://irpa-google-drive-gateway.irpa-governance.workers.dev/health"),
    error => error.code === "IRPA_TEST_PRODUCTION_NETWORK_BLOCKED"
  );
  const net = await import("node:net");
  assert.throws(
    () => net.connect({host:"mail.irpa.or.tz",port:465}),
    error => error.code === "IRPA_TEST_PRODUCTION_NETWORK_BLOCKED"
  );
});
