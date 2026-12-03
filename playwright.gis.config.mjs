import {defineConfig} from "playwright/test";
export default defineConfig({
 testDir:"./tests/browser",
 testMatch:["gis-mapping-portal-emulator.spec.mjs"],
 outputDir:"test-results/gis-e2e",
 timeout:120000,
 expect:{timeout:30000},
 reporter:"list",
 use:{baseURL:"http://127.0.0.1:4174",browserName:"chromium",serviceWorkers:"block",trace:"retain-on-failure",screenshot:"only-on-failure"},
 webServer:{command:"npm run dev -- --host 127.0.0.1 --port 4174 --strictPort",url:"http://127.0.0.1:4174/tests/fixtures/gis-e2e.html?identity=gis",env:{VITE_USE_FIREBASE_EMULATORS:"true"},reuseExistingServer:false,timeout:120000}
});
