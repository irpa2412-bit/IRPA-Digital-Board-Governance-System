import {defineConfig} from "playwright/test";
export default defineConfig({testDir:"./tests/browser",testMatch:"gis-unit-portal.spec.mjs",timeout:90000,expect:{timeout:15000},reporter:"list",outputDir:"test-results/playwright",use:{browserName:"chromium",headless:true,trace:"retain-on-failure"}});
