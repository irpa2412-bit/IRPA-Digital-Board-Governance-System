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
  assert.match(browserConfig, /baseURL:\\s*"http:\\/\\/127\\.0\\.0\\.1:4175"/);
  assert.match(browserConfig, /VITE_USE_FIREBASE_EMULATORS:\\s*"true"/);
  assert.match(browserConfig, /VITE_GOOGLE_DRIVE_GATEWAY_URL:\\s*"http:\\/\\/127\\.0\\.0\\.1:4176"/);
  assert.match(browserConfig, /firebase emulators:exec[\\s\\S]*?--only auth[\\s\\S]*?--project demo-irpa-dgbs/);
  assert.match(browserConfig, /reuseExistingServer:\\s*false/);
  assert.match(firebaseConfig, /projectId:useFirebaseEmulators\\?"demo-irpa-dgbs"/);
  assert.match(firebaseConfig, /connectAuthEmulator\\(auth,"http:\\/\\/127\\.0\\.0\\.1:9099"/);
  assert.equal(emulator.emulators.auth.host, "127.0.0.1");
  assert.equal(emulator.emulators.auth.port, 9099);
  assert.match(gatewayFixture, /memoryMeta\\(\\)/);
  assert.match(gatewayFixture, /memoryStorage\\(\\)/);
  assert.match(gatewayFixture, /paymentSheetActualDataGate:async\\(\\)=>false/);
  assert.match(gatewayFixture, /server\\.listen\\(4176,"127\\.0\\.0\\.1"/);
});

test("Gateway and browser regression tests have production network blocks", () => {
  assert.match(networkGuard, /IRPA_PAYMENT_SHEET_TEST_ISOLATION must be explicitly enabled/);
  assert.match(networkGuard, /IRPA_TEST_PRODUCTION_NETWORK_BLOCKED/);
  assert.match(networkGuard, /firestore\\.googleapis\\.com/);
  assert.match(networkGuard, /mail\\.irpa\\.or\\.tz/);
  assert.match(browserSpec, /page\\.route\\("\\*\\*\\/\\*"/);
  assert.match(browserSpec, /route\\.abort\\("blockedbyclient"\\)/);
  assert.match(browserSpec, /browser attempted to contact a production service/);
  assert.match(workflow, /IRPA_PAYMENT_SHEET_TEST_ISOLATION: "1"/);
  assert.match(workflow, /NODE_OPTIONS: --import=\\.\\.\\/tests\\/payment-sheet-fixtures\\/deny-production-network\\.mjs/);
  assert.match(workflow, /NODE_OPTIONS: --import=\\.\\/tests\\/payment-sheet-fixtures\\/deny-production-network\\.mjs/);
});

test("runtime guard blocks production Gateway fetch and SMTP before a socket is opened", () => {
  const script = 'try { fetch("https://irpa-google-drive-gateway.irpa-governance.workers.dev/health"); process.exit(2); } catch (e) { if (e.code !== "IRPA_TEST_PRODUCTION_NETWORK_BLOCKED") process.exit(3); }';
  const result = spawnSync(process.execPath, ["--import=./tests/payment-sheet-fixtures/deny-production-network.mjs", "--input-type=module", "-e", script], {
    cwd: process.cwd(),
    env: {...process.env, IRPA_PAYMENT_SHEET_TEST_ISOLATION:"1"},
    encoding:"utf8"
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
