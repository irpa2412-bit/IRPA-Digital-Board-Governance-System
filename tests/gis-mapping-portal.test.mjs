import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const page=readFileSync(new URL("../src/pages/GISMappingPortal.jsx",import.meta.url),"utf8");
test("GIS portal captures device GPS and accepts manual coordinates",()=>{
 assert.ok(page.includes("navigator.geolocation.getCurrentPosition"));
 assert.ok(page.includes('name="latitude"'));
 assert.ok(page.includes('name="longitude"'));
 assert.ok(page.includes("accuracyMeters"));
 assert.ok(page.includes("recordedAt"));
});
test("Google Maps location and directions are derived from recorded GPS entries",()=>{
 assert.ok(page.includes("https://www.google.com/maps?q="));
 assert.ok(page.includes("https://www.google.com/maps/dir/?api=1"));
 assert.ok(page.includes("Open location in Google Maps"));
});
test("GIS data records preserve provenance and use the shared actual-data verification gate",()=>{
 assert.ok(page.includes('collection(db,"gisFieldEntries")'));
 assert.ok(page.includes("function isTrialDataMode()"));
 assert.ok(page.includes("irpaActualDataAccessVerified"));
 assert.ok(page.includes("irpaPortalDataEntryVerifications"));
 assert.ok(page.includes('verification.portal==="GIS Mapping"'));
 assert.ok(page.includes('target==="GIS Mapping"'));
 assert.ok(page.includes('return !(portalVerified&&environment==="ACTUAL"&&actualAccessVerified)'));
 assert.ok(page.includes('recordOrigin:trial?"TRIAL":"PRODUCTION"'));
});
test("GIS field register is read-only and does not expose record update or delete controls",()=>{
 assert.ok(page.includes("GPS Field Register"));
 assert.ok(page.includes("setSelected(entry)"));
 assert.ok(!page.includes("updateDoc("));
 assert.ok(!page.includes("deleteDoc("));
});

test("GIS coordinates explicitly use WGS 84 EPSG:4326",()=>{
 assert.match(page,/GIS_COORDINATE_REFERENCE_SYSTEM[\s\S]*?code:\s*4326/);
 assert.match(page,/validateWgs84Coordinates\(latitude,longitude\)/);
});

test("GIS field records can be filtered by project and recorded date range",()=>{
 assert.match(page,/dateFrom,setDateFrom/);
 assert.match(page,/dateTo,setDateTo/);
 assert.match(page,/recorded>=dateFrom/);
 assert.match(page,/recorded<=dateTo/);
});

test("multi-marker preparation accepts only verified production WGS84 coordinates and explains every exclusion",()=>{
 assert.match(page,/export function partitionGisMapEntries/);
 assert.match(page,/origin!=="PRODUCTION"/);
 assert.match(page,/trialData===true\|\|entry\.isTrial===true/);
 assert.match(page,/Missing latitude or longitude/);
 assert.match(page,/Latitude or longitude is not numeric/);
 assert.match(page,/outside WGS 84 EPSG:4326 bounds/);
 assert.match(page,/Multi-marker source readiness/);
 assert.match(page,/Not plotted \(/);
 assert.match(page,/mapReadiness\.notPlotted\.map/);
});

test("GIS records without dates remain visible as not plotted when date filters are active",()=>{
 assert.match(page,/const projectEntries=useMemo/);
 assert.match(page,/missingDates=/);
 assert.match(page,/Missing recorded date; cannot evaluate the selected date filter/);
 assert.match(page,/notPlotted:\[\.\.\.readiness\.notPlotted,\.\.\.missingDates\]/);
});

test("selected-location maps and route preparation exclude trial and unclassified GPS records",()=>{
 assert.match(page,/selectedIsEligible=selectedIsVisible&&partitionGisMapEntries\(\[selected\]\)\.eligible\.length===1/);
 assert.match(page,/googleDirectionsUrl\(mapReadiness\.eligible\)/);
 assert.match(page,/eligible\.push\(\{recordOrigin:"PRODUCTION",trialData:false,isTrial:false/);
 assert.match(page,/recordOrigin\|\|\"UNCLASSIFIED\"/);
 assert.match(page,/x\.trialData!==true&&x\.isTrial!==true/);
});
