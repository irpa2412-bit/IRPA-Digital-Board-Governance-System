import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const workflow = read("../.github/workflows/pdf-esignature-tests.yml");
const browserConfig = read("../playwright.payment-sheet.config.mjs");
const firebaseConfig = read("../src/firebase/config.js");
const gatewayFixture = read("./payment-sheet-fixtures/gateway-server.mjs");
const networkGuard = read("./payment-sheet-fixtures/deny-production-network.mjs");
const emulator = JSON.parse(read("./payment-sheet-fixtures/firebase-emulator.json"));
const browserSpec = read("./browser/payment-sheet-signing-mobile.spec.mjs");

test("payment signing tests use local application, Auth emulator and isolated Gateway fixture", () => {
  assert.ok(browserConfig.includes('baseURL: "http://127.0.0.1:4175"'));
  assert.ok(browserConfig.includes('VITE_USE_FIREBASE_EMULATORS: "true"'));
  assert.ok(browserConfig.includes('VITE_GOOGLE_DRIVE_GATEWAY_URL: "http://127.0.0.1:4176"'));
  assert.ok(browserConfig.includes("--only auth") && browserConfig.includes("--project demo-irpa-dgbs"));
  assert.ok(browserConfig.includes("reuseExistingServer: false"));
  assert.ok(firebaseConfig.includes('projectId:useFirebaseEmulators?"demo-irpa-dgbs"'));
  assert.ok(firebaseConfig.includes('connectAuthEmulator(auth,"http://127.0.0.1:9099"'));
  assert.equal(emulator.emulators.auth.host, "127.0.0.1");
  assert.equal(emulator.emulators.auth.port, 9099);
  assert.ok(gatewayFixture.includes("memoryMeta()"));
  assert.ok(gatewayFixture.includes("memoryStorage()"));
  assert.ok(gatewayFixture.includes("paymentSheetActualDataGate:async()=>false"));
  assert.ok(gatewayFixture.includes('server.listen(4176,"127.0.0.1"'));
});

test("Gateway and browser regression tests have production network blocks", () => {
  assert.ok(networkGuard.includes("IRPA_PAYMENT_SHEET_TEST_ISOLATION must be explicitly enabled"));
  assert.ok(networkGuard.includes("IRPA_TEST_PRODUCTION_NETWORK_BLOCKED"));
  assert.ok(networkGuard.includes("firestore.googleapis.com"));
  assert.ok(networkGuard.includes("mail.irpa.or.tz"));
  assert.ok(browserSpec.includes('page.route("**/*"'));
  assert.ok(browserSpec.includes('route.abort("blockedbyclient")'));
  assert.ok(browserSpec.includes("browser attempted to contact a production service"));
  assert.ok(workflow.includes('IRPA_PAYMENT_SHEET_TEST_ISOLATION: "1"'));
  assert.ok(workflow.includes("NODE_OPTIONS: --import=../tests/payment-sheet-fixtures/deny-production-network.mjs"));
  assert.ok(workflow.includes("NODE_OPTIONS: --import=./tests/payment-sheet-fixtures/deny-production-network.mjs"));
});

test("runtime guard blocks production Gateway fetch before a socket is opened", () => {
  const script = 'try { fetch("https://irpa-google-drive-gateway.irpa-governance.workers.dev/health"); process.exit(2); } catch (e) { if (e.code !== "IRPA_TEST_PRODUCTION_NETWORK_BLOCKED") process.exit(3); }';
  const result = spawnSync(process.execPath, ["--import=./tests/payment-sheet-fixtures/deny-production-network.mjs", "--input-type=module", "-e", script], {
    cwd: process.cwd(),
    env: {...process.env, IRPA_PAYMENT_SHEET_TEST_ISOLATION:"1"},
    encoding:"utf8"
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
